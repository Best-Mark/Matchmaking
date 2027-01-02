'use strict'
// 自愈数据库启动：CREATE TABLE IF NOT EXISTS + addColumnIfMissing + 幂等种子配置
const fs = require('fs')
const path = require('path')
const { DatabaseSync } = require('node:sqlite')
const config = require('./config')

fs.mkdirSync(config.DATA_DIR, { recursive: true })
const DB_PATH = process.env.DB_PATH || path.join(config.DATA_DIR, 'matchmaking.db')
const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')
db.exec('PRAGMA busy_timeout = 8000')

function get(sql, params = []) { return db.prepare(sql).get(...params) || null }
function all(sql, params = []) { return db.prepare(sql).all(...params) || [] }
function run(sql, params = []) { return db.prepare(sql).run(...params) }
function exec(sql) { return db.exec(sql) }
let txDepth = 0
function tx(fn) {
  if (txDepth > 0) return fn() // 可重入：嵌套事务复用外层事务
  db.exec('BEGIN IMMEDIATE')
  txDepth++
  try { const r = fn(); db.exec('COMMIT'); txDepth--; return r }
  catch (e) { txDepth--; try { db.exec('ROLLBACK') } catch (_) {} throw e }
}
function addColumnIfMissing(table, column, ddl) {
  const cols = all(`PRAGMA table_info(${table})`).map(c => c.name)
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`)
}
function hasTable(table) {
  return !!get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])
}

function migrate() {
  exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    phone TEXT UNIQUE,
    password_hash TEXT,
    wx_openid TEXT UNIQUE,
    wx_unionid TEXT,
    wx_nickname TEXT,
    wx_avatar TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active',
    nickname TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '',
    vip_level INTEGER NOT NULL DEFAULT 0,
    vip_expires_at TEXT,
    points INTEGER NOT NULL DEFAULT 0,
    invite_code TEXT UNIQUE,
    invited_by TEXT,
    last_login_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS profiles (
    user_id TEXT PRIMARY KEY,
    gender INTEGER NOT NULL DEFAULT 0,
    birth_year INTEGER,
    height INTEGER,
    weight INTEGER,
    city TEXT NOT NULL DEFAULT '',
    district TEXT NOT NULL DEFAULT '',
    lat REAL,
    lng REAL,
    education TEXT NOT NULL DEFAULT '',
    occupation TEXT NOT NULL DEFAULT '',
    occupation_type TEXT NOT NULL DEFAULT '',
    income TEXT NOT NULL DEFAULT '',
    marital TEXT NOT NULL DEFAULT '',
    house TEXT NOT NULL DEFAULT '',
    car TEXT NOT NULL DEFAULT '',
    about TEXT NOT NULL DEFAULT '',
    marriage_view TEXT NOT NULL DEFAULT '',
    family_bg TEXT NOT NULL DEFAULT '',
    future_plan TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    photos TEXT NOT NULL DEFAULT '[]',
    visible_nearby INTEGER NOT NULL DEFAULT 1,
    privacy_zones TEXT NOT NULL DEFAULT '[]',
    invisible INTEGER NOT NULL DEFAULT 0,
    completeness INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS verifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    real_name TEXT NOT NULL DEFAULT '',
    id_no_mask TEXT NOT NULL DEFAULT '',
    material_url TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT '',
    provider_result TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    reviewer_id TEXT,
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_verifications_user ON verifications(user_id, status);
  CREATE TABLE IF NOT EXISTS badges (
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, type)
  );
  CREATE TABLE IF NOT EXISTS greetings (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    content TEXT NOT NULL DEFAULT '',
    gift_code TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_greetings_from ON greetings(from_user, created_at);
  CREATE INDEX IF NOT EXISTS idx_greetings_to ON greetings(to_user, status);
  CREATE TABLE IF NOT EXISTS likes (
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (from_user, to_user)
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_a TEXT NOT NULL,
    user_b TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_a, user_b)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conv_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    created_at TEXT NOT NULL,
    read_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conv_id, created_at);
  CREATE TABLE IF NOT EXISTS moments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    content TEXT NOT NULL,
    images TEXT NOT NULL DEFAULT '[]',
    visibility TEXT NOT NULL DEFAULT 'public',
    status TEXT NOT NULL DEFAULT 'published',
    like_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_moments_time ON moments(created_at DESC);
  CREATE TABLE IF NOT EXISTS moment_likes (
    moment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (moment_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS crm_profiles (
    user_id TEXT PRIMARY KEY,
    stage TEXT NOT NULL DEFAULT 'registered',
    internal_tags TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    matchmaker_id TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS crm_followups (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    matchmaker_id TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    next_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_crm_followups_user ON crm_followups(user_id, created_at);
  CREATE TABLE IF NOT EXISTS matchmaker_intros (
    id TEXT PRIMARY KEY,
    matchmaker_id TEXT NOT NULL,
    user_a TEXT NOT NULL,
    user_b TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent',
    card_text TEXT NOT NULL DEFAULT '',
    group_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL DEFAULT 20,
    fee_cents INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_signups (
    activity_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'signed',
    checked_in INTEGER NOT NULL DEFAULT 0,
    checked_in_at TEXT NOT NULL DEFAULT '',
    heart_user_id TEXT NOT NULL DEFAULT '',
    heart_at TEXT NOT NULL DEFAULT '',
    followed_up INTEGER NOT NULL DEFAULT 0,
    followed_up_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    PRIMARY KEY (activity_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_code TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    days INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    pay_channel TEXT NOT NULL DEFAULT 'mock',
    trade_no TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    paid_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS point_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS visit_logs (
    id TEXT PRIMARY KEY,
    viewer_id TEXT NOT NULL,
    viewed_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_visits_viewed ON visit_logs(viewed_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS blocks (
    user_id TEXT NOT NULL,
    blocked_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, blocked_id)
  );
  CREATE TABLE IF NOT EXISTS tracks (
    user_id TEXT NOT NULL,
    day TEXT NOT NULL,
    geohash TEXT NOT NULL,
    lat REAL,
    lng REAL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day, geohash)
  );
  CREATE TABLE IF NOT EXISTS risk_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  -- 红娘榜单与等级快照：综合分=面约完成+互选+完成率按后台权重合成，等级由后台阈值自动评定（纯荣誉，不改佣金）
  CREATE TABLE IF NOT EXISTS matchmaker_rankings (
    user_id TEXT PRIMARY KEY,
    city TEXT NOT NULL DEFAULT '',
    met_count INTEGER NOT NULL DEFAULT 0,
    mutual_count INTEGER NOT NULL DEFAULT 0,
    arrangement_total INTEGER NOT NULL DEFAULT 0,
    completion_rate REAL NOT NULL DEFAULT 0,
    score REAL NOT NULL DEFAULT 0,
    level_index INTEGER NOT NULL DEFAULT 0,
    level_name TEXT NOT NULL DEFAULT '',
    circle_size INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mm_rank_score ON matchmaker_rankings(score DESC, updated_at ASC);
  CREATE INDEX IF NOT EXISTS idx_mm_rank_city ON matchmaker_rankings(city, score DESC);
  CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  -- 红娘分销 / CDK / 付费查看 / 中意约见 / 本地审核
  CREATE TABLE IF NOT EXISTS cdks (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    batch TEXT NOT NULL DEFAULT '',
    role_target TEXT NOT NULL DEFAULT 'matchmaker',
    status TEXT NOT NULL DEFAULT 'unused',
    max_uses INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    issuer_id TEXT,
    issued_to TEXT,
    used_by TEXT,
    created_at TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_cdks_code ON cdks(code, status);
  CREATE TABLE IF NOT EXISTS commissions (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    from_user_id TEXT NOT NULL,
    order_id TEXT NOT NULL DEFAULT '',
    amount_cents INTEGER NOT NULL DEFAULT 0,
    rate REAL NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'seeker_pay',
    level INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'settled',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_commissions_dedup ON commissions(order_id, agent_id, kind, level);
  CREATE INDEX IF NOT EXISTS idx_commissions_agent ON commissions(agent_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS view_unlocks (
    id TEXT PRIMARY KEY,
    viewer_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    order_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_unlocks_viewer ON view_unlocks(viewer_id, target_id);
  CREATE TABLE IF NOT EXISTS interests (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_interests_users ON interests(from_user, to_user);
  CREATE TABLE IF NOT EXISTS date_arrangements (
    id TEXT PRIMARY KEY,
    interest_id TEXT NOT NULL DEFAULT '',
    user_a TEXT NOT NULL,
    user_b TEXT NOT NULL,
    matchmaker_a TEXT NOT NULL,
    matchmaker_b TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    ma_status TEXT NOT NULL DEFAULT 'pending',
    mb_status TEXT NOT NULL DEFAULT 'pending',
    meeting_at TEXT NOT NULL DEFAULT '',
    meeting_place TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    feedback_a TEXT NOT NULL DEFAULT '',
    feedback_b TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_arrangements_mm ON date_arrangements(matchmaker_a, matchmaker_b, status);
  -- 红娘面约见全量节点流水：发起 / 双红娘确认 / 排期改期 / 完成 / 婉拒 / 超时兜底，全程可追溯
  CREATE TABLE IF NOT EXISTS date_arrangement_logs (
    id TEXT PRIMARY KEY,
    arrangement_id TEXT NOT NULL,
    node TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '',
    actor_id TEXT NOT NULL DEFAULT '',
    actor_name TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_arrangement_logs ON date_arrangement_logs(arrangement_id, created_at);
  CREATE TABLE IF NOT EXISTS local_audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL DEFAULT '',
    decision TEXT NOT NULL,
    reasons TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_user ON local_audit_logs(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    channel TEXT NOT NULL DEFAULT 'wechat',
    account TEXT NOT NULL DEFAULT '',
    real_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    trade_no TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    reviewer_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    paid_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_withdrawals_agent ON withdrawals(agent_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS credit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    delta INTEGER NOT NULL DEFAULT 0,
    balance_after INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    ref_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_credit_logs_user ON credit_logs(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS direct_dates (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    tier_index INTEGER NOT NULL DEFAULT 0,
    gift_name TEXT NOT NULL DEFAULT '',
    gift_credits INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    meeting_at TEXT NOT NULL DEFAULT '',
    meeting_place TEXT NOT NULL DEFAULT '',
    feedback TEXT NOT NULL DEFAULT '',
    refunded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    responded_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_direct_dates_users ON direct_dates(from_user, to_user, status);
  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    ref_id TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (user_id, type, ref_id)
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at, created_at DESC);
  CREATE TABLE IF NOT EXISTS direct_date_disputes (
    id TEXT PRIMARY KEY,
    direct_date_id TEXT NOT NULL,
    from_user TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    decision TEXT NOT NULL DEFAULT '',
    refund_credits INTEGER NOT NULL DEFAULT 0,
    resolver_id TEXT,
    resolve_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_dd_disputes ON direct_date_disputes(direct_date_id, status);
  CREATE TABLE IF NOT EXISTS platform_fees (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    kind TEXT NOT NULL,
    ref_id TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'cent',
    rate REAL NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_platform_fees ON platform_fees(kind, ref_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS gift_sends (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    gift_code TEXT NOT NULL DEFAULT '',
    gift_name TEXT NOT NULL DEFAULT '',
    credits INTEGER NOT NULL DEFAULT 0,
    platform_fee_credits INTEGER NOT NULL DEFAULT 0,
    net_credits INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    reached_level INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_gift_sends_pair ON gift_sends(from_user, to_user, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_gift_sends_to ON gift_sends(to_user, created_at DESC);
  CREATE TABLE IF NOT EXISTS geo_cities (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    province TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL DEFAULT 0,
    lng REAL NOT NULL DEFAULT 0,
    py TEXT NOT NULL DEFAULT '',
    level INTEGER NOT NULL DEFAULT 2,
    sort INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_geo_cities_enabled ON geo_cities(enabled, sort, name);
  -- 红娘结业资质：合作培训机构库 + 结业编号申请与人工复核
  CREATE TABLE IF NOT EXISTS matchmaker_institutions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mm_inst_enabled ON matchmaker_institutions(enabled, name);
  CREATE TABLE IF NOT EXISTS matchmaker_credentials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    institution_id TEXT NOT NULL,
    institution_name TEXT NOT NULL DEFAULT '',
    certificate_no TEXT NOT NULL,
    certificate_image TEXT NOT NULL DEFAULT '',
    graduated_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    review_note TEXT NOT NULL DEFAULT '',
    reviewer_id TEXT,
    reviewed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mm_cred_user ON matchmaker_credentials(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_mm_cred_no ON matchmaker_credentials(certificate_no, status);
  -- 培训机构独立管理员与结业编号发放（编号即凭证、唯一核销、按时段配额）
  CREATE TABLE IF NOT EXISTS institution_admins (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    last_login_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_org_admin_inst ON institution_admins(institution_id);
  CREATE TABLE IF NOT EXISTS certificate_numbers (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    code TEXT UNIQUE NOT NULL,
    student_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'unused',
    issued_by TEXT,
    issued_at TEXT NOT NULL,
    used_by TEXT,
    used_at TEXT,
    revoked_at TEXT,
    expires_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cert_inst_issued ON certificate_numbers(institution_id, issued_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_cert_used_by ON certificate_numbers(used_by) WHERE used_by IS NOT NULL;
  -- 第三方登录绑定：同一开放渠道的 openid 唯一绑定一个本站账号，绝不跨渠道串号
  CREATE TABLE IF NOT EXISTS oauth_accounts (
    provider TEXT NOT NULL,
    openid TEXT NOT NULL,
    unionid TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL,
    nickname TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider, openid)
  );
  CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts(user_id);
  -- 性格测试：多套主题题库轮换上线 + 用户结果留档（单题答案仅本人可见）
  CREATE TABLE IF NOT EXISTS personality_themes (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    axes TEXT NOT NULL DEFAULT '[]',
    questions TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 0,
    notified_at TEXT,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS personality_results (
    user_id TEXT NOT NULL,
    theme_id TEXT NOT NULL,
    answers TEXT NOT NULL DEFAULT '{}',
    profile TEXT NOT NULL DEFAULT '{}',
    summary TEXT NOT NULL DEFAULT '',
    completed_at TEXT NOT NULL,
    PRIMARY KEY (user_id, theme_id)
  );
  CREATE INDEX IF NOT EXISTS idx_personality_results_theme ON personality_results(theme_id);
  `)
  // 幂等补列（老库自愈，不改老表）
  addColumnIfMissing('users', 'wx_nickname', "TEXT")
  addColumnIfMissing('users', 'wx_avatar', "TEXT")
  addColumnIfMissing('users', 'invite_code', "TEXT UNIQUE")
  addColumnIfMissing('users', 'points', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('users', 'is_admin', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('users', 'agent_matchmaker_id', "TEXT")
  addColumnIfMissing('users', 'credit_balance', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('orders', 'order_type', "TEXT NOT NULL DEFAULT 'membership'")
  addColumnIfMissing('orders', 'target_id', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('orders', 'agent_id', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('orders', 'credit_amount', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('profiles', 'invisible', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('profiles', 'privacy_zones', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('profiles', 'completeness', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('profiles', 'gift_tiers', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('profiles', 'values_tags', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('profiles', 'lifestyle_tags', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('profiles', 'partner_expect', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('profiles', 'most_highlight', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('profiles', 'most_embarrassing', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('profiles', 'photo_types', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing('matchmaker_intros', 'a_yes', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('matchmaker_intros', 'b_yes', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('direct_dates', 'locked_at', "TEXT")
  addColumnIfMissing('direct_dates', 'completed_at', "TEXT")
  addColumnIfMissing('direct_dates', 'complete_source', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('direct_dates', 'complete_due_at', "TEXT")
  addColumnIfMissing('direct_dates', 'dispute_until', "TEXT")
  addColumnIfMissing('direct_dates', 'settled_credits', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('direct_dates', 'refunded_credits', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('direct_dates', 'pre_dispute_status', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('direct_dates', 'platform_fee_credits', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('commissions', 'platform_fee_cents', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('commissions', 'net_cents', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('commissions', 'level', "INTEGER NOT NULL DEFAULT 1")
  addColumnIfMissing('users', 'distributor_id', "TEXT")
  exec('CREATE INDEX IF NOT EXISTS idx_commissions_dedup ON commissions(order_id, agent_id, kind, level)')
  addColumnIfMissing('withdrawals', 'fee_cents', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('withdrawals', 'actual_cents', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('gift_sends', 'note', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('gift_sends', 'reached_level', "INTEGER NOT NULL DEFAULT 0")
  // 认证材料 OCR 识别留痕（明文身份证仍不落库，仅存解析后的结构化字段与脱敏文本）
  addColumnIfMissing('verifications', 'ocr_engine', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('verifications', 'ocr_status', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('verifications', 'ocr_text', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('verifications', 'ocr_fields', "TEXT NOT NULL DEFAULT '{}'")
  // 认证有效期与原地更新：expires_at 取「后台按类型有效期」与「身份证到期日」较早者；renewed_from 保留更新链
  addColumnIfMissing('verifications', 'expires_at', "TEXT")
  addColumnIfMissing('verifications', 'expires_source', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('moments', 'city', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('verifications', 'id_expiry', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('verifications', 'renewed_from', "TEXT NOT NULL DEFAULT ''")
  // 红娘面约见流程跟踪：节点时刻、当前卡点超时截止、取消与超时归因
  addColumnIfMissing('date_arrangements', 'cancel_reason', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'cancel_source', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'confirmed_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'scheduled_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'met_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'close_stage', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'close_due_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('date_arrangements', 'auto_closed', "INTEGER NOT NULL DEFAULT 0")
  exec('CREATE INDEX IF NOT EXISTS idx_arrangements_close ON date_arrangements(status, close_stage, close_due_at)')
  // 红娘跟进过程化：下次跟进时间与最近跟进时刻
  addColumnIfMissing('crm_profiles', 'next_followup_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('crm_profiles', 'last_followup_at', "TEXT NOT NULL DEFAULT ''")
  exec('CREATE INDEX IF NOT EXISTS idx_crm_next_followup ON crm_profiles(next_followup_at, last_followup_at)')
  addColumnIfMissing('activity_signups', 'checked_in', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('activity_signups', 'checked_in_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('activity_signups', 'heart_user_id', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('activity_signups', 'heart_at', "TEXT NOT NULL DEFAULT ''")
  addColumnIfMissing('activity_signups', 'followed_up', "INTEGER NOT NULL DEFAULT 0")
  addColumnIfMissing('activity_signups', 'followed_up_at', "TEXT NOT NULL DEFAULT ''")
  // 老库自愈：净额与实到金额回填（幂等，仅回填尚未写净额的存量行）
  exec("UPDATE commissions SET net_cents=amount_cents - COALESCE(platform_fee_cents,0) WHERE net_cents=0 AND amount_cents>0")
  exec("UPDATE withdrawals SET actual_cents=amount_cents - COALESCE(fee_cents,0) WHERE actual_cents=0 AND amount_cents>0")
  // 老库角色自愈：user->seeker，admin->matchmaker+is_admin=1
  exec("UPDATE users SET role='seeker' WHERE role='user'")
  exec("UPDATE users SET role='matchmaker', is_admin=1 WHERE role='admin'")

  // 幂等种子配置（INSERT OR IGNORE 绝不覆盖已存值；全部运营参数由 settings.js GROUPS 管理）
  const ts = new Date().toISOString()
  const seeds = [
    // 会员与定价
    ['plans', JSON.stringify([
      { code: 'trial3', name: '体验卡 3天', days: 3, amount_cents: 990 },
      { code: 'trial7', name: '体验卡 7天', days: 7, amount_cents: 1990 },
      { code: 'month', name: 'VIP 月卡', days: 30, amount_cents: 9900, level: 1 },
      { code: 'quarter', name: 'VIP 季卡', days: 90, amount_cents: 26900, level: 1 },
      { code: 'year', name: 'SVIP 年卡', days: 365, amount_cents: 89900, level: 2 },
      { code: 'svip_month', name: 'SVIP 月卡', days: 30, amount_cents: 29900, level: 2 }
    ])],
    ['point_redeem_cost', '500'],
    ['point_redeem_days', '1'],
    ['svip_weekly_recommend', '5'],
    // 打招呼与互动
    ['daily_greeting_free', '10'],
    ['greeting_dedup_hours', '1'],
    ['greet_templates', JSON.stringify([
      '你好，看了资料觉得挺契合的，方便认识一下吗？',
      '同城又是相近的圈层，想和你聊聊，不着急慢慢来～',
      '你好，认真看了你的介绍，感觉三观很合，冒昧打个招呼。'
    ])],
    // 礼物打赏目录与递进权益（项目设计，后台配置中心维护；即时结算不可退）
    ['gift_enabled', '1'],
    ['gift_tip_commission_rate', '0.1'],
    ['gift_catalog', JSON.stringify([
      { code: 'rose', name: '一束玫瑰', icon: '🌹', credits: 10, desc: '一份心意，开启了解', enabled: true },
      { code: 'coffee', name: '一杯咖啡', icon: '☕', credits: 20, desc: '邀一次轻松的下午茶', enabled: true },
      { code: 'book', name: '一本好书', icon: '📖', credits: 50, desc: '分享共同的精神世界', enabled: true },
      { code: 'bouquet', name: '定制花束', icon: '💐', credits: 100, desc: '认真表达一份好感', enabled: true },
      { code: 'ring', name: '心动信物', icon: '💍', credits: 300, desc: '郑重开启面约见邀请', enabled: true }
    ])],
    ['gift_unlock_levels', JSON.stringify([
      { level: 1, name: '心意相通', threshold_credits: 10, unlocks: ['deep_profile'], desc: '开放深度档案：趣味问答、价值观与婚恋家庭观' },
      { level: 2, name: '期待相见', threshold_credits: 50, unlocks: ['date_request'], desc: '获得直接约见申请资格，由双方归属红娘组织面约见' },
      { level: 3, name: '郑重相邀', threshold_credits: 150, unlocks: ['priority'], desc: '红娘优先协调面约见并点亮心动标识' }
    ])],
    ['message_max_len', '500'],
    // 积分与成长
    ['point_signin', '5'],
    ['point_complete_profile', '30'],
    ['point_complete_threshold', '80'],
    // LBS 与隐私
    ['nearby_default_km', '5'],
    ['nearby_max_km', '50'],
    ['nearby_radius_options', JSON.stringify([1, 3, 5, 10, 50])],
    ['encounter_days', '7'],
    // 定位与地图：高德 Web 服务 Key 可插拔，未配置自动降级免费 IP API + 城市中心坐标
    ['amap_key', ''],
    ['map_provider', 'amap'],
    ['map_default_city', '成都'],
    ['geo_enabled', '1'],
    // 内容与活动
    ['activity_default_capacity', '20'],
    ['activity_followup_hours', '48'],
    ['moment_max_images', '9'],
    ['profile_max_photos', '12'],
    // 资料结构化选项与照片质量校验
    ['profile_values_options', JSON.stringify([
      '家庭优先', '事业进取', '稳定踏实', '热爱自由', '注重仪式感', '终身学习', '理性消费', '乐于分享', '孝顺顾家', '共同成长'
    ])],
    ['profile_lifestyle_options', JSON.stringify([
      '规律作息', '健身运动', '旅行探索', '美食烹饪', '阅读观影', '宠物陪伴', '居家放松', '朋友聚会', '摄影记录', '公益志愿'
    ])],
    ['profile_partner_options', JSON.stringify([
      '情绪稳定', '有责任心', '沟通顺畅', '顾家', '积极上进', '三观契合', '独立空间', '幽默有趣', '生活自律', '善待家人'
    ])],
    // 表单减负字典：职业按类型推荐、兴趣常用标签点选、趣味问答灵感示例
    ['profile_occupation_options', JSON.stringify({
      '公务员': ['综合管理岗', '窗口服务岗', '执法岗', '党务行政', '税务/海关', '基层乡镇'],
      '事业单位': ['学校教职工', '医院行政', '文化馆/图书馆', '科研院所', '设计院', '公共服务岗'],
      '国企/央企': ['行政综合', '财务审计', '工程技术', '运营管理', '市场商务', '党务工会'],
      '教师': ['中小学教师', '高校教师', '幼教', '培训讲师', '教研员', '班主任'],
      '医生': ['临床医师', '护理', '医技', '口腔/中医', '公共卫生', '医药研发'],
      '金融': ['银行柜面/客户经理', '证券投研', '保险规划', '会计/审计', '风控合规', '金融科技'],
      '互联网/IT': ['软件工程师', '产品经理', '测试工程师', '运营/策划', '设计师', '数据/算法'],
      '其他': ['自由职业', '个体经营', '企业职员', '销售/商务', '物流/运输', '技术工人', '自媒体', '待补充']
    })],
    ['profile_tag_options', JSON.stringify([
      '健身', '跑步', '羽毛球', '游泳', '读书', '旅行', '摄影', '美食烹饪', '咖啡', '养宠',
      '电影', '音乐', '爬山', '骑行', '露营', '手工', '看展', '志愿服务', '定居本地', '作息规律'
    ])],
    ['profile_story_examples', JSON.stringify({
      most_highlight: ['独立完成了一次期待很久的旅行', '坚持运动并养成了稳定作息', '把一件看似棘手的事慢慢做成了'],
      most_embarrassing: ['认错人还热情打了招呼', '把菜盐放多了却硬着头皮端上桌', '导航带错路绕了整整一圈']
    })],
    ['profile_photo_check_enabled', '1'],
    ['profile_photo_min_side', '300'],
    ['profile_photo_max_mb', '8'],
    ['profile_photo_min_sharpness', '12'],
    // 匹配融合度（后台可配开关、权重与等级线）
    ['fusion_enabled', '1'],
    ['fusion_weight', '0.25'],
    ['fusion_level_high', '80'],
    ['fusion_level_mid', '60'],
    // 游客模式
    ['guest_mode_enabled', '1'],
    // 自动更新（config 表存 JSON/字符串，由 services/updater.js 唯一读写）
    ['update_repo', 'Best-Mark/Matchmaking'],
    ['update_branch', 'main'],
    ['update_auto_check', '1'],
    ['update_auto_apply', '0'],
    ['update_interval_hours', '6'],
    ['update_last_check', ''],
    ['update_last_result', ''],
    // 红娘入驻 / 分销 / CDK
    ['certificate_quota_period', 'month'],
    ['certificate_quota_limit', '100'],
    ['certificate_code_seq', '0'],
    ['matchmaker_code_prefix', 'M'],
    ['matchmaker_code_seq', '3'],
    ['seeker_code_seq', '0'],
    // 红娘榜单与等级（纯荣誉，不影响分销/佣金比例）
    ['rank_enabled', '1'],
    ['rank_weight_met', '0.5'],
    ['rank_weight_mutual', '0.3'],
    ['rank_weight_rate', '0.2'],
    ['rank_level1_min', '0'], ['rank_level1_name', '初级红娘'],
    ['rank_level2_min', '20'], ['rank_level2_name', '银牌红娘'],
    ['rank_level3_min', '45'], ['rank_level3_name', '金牌红娘'],
    ['rank_level4_min', '70'], ['rank_level4_name', '钻石红娘'],
    ['rank_sync_minutes', '30'],
    ['matchmaker_fee_cents', '19900'],
    ['view_unlock_cents', '1990'],
    // 历史两级键仅做旧库继承基准，三级分销唯一真相源见下方 distribution_* 键
    ['commission_rate_seeker', '0.20'],
    ['commission_rate_subagent', '0.10'],
    ['distribution_enabled', '1'],
    ['distribution_level1_enabled', '1'],
    ['distribution_level1_rate', cfg('commission_rate_seeker', '0.20')],
    ['distribution_level2_enabled', '1'],
    ['distribution_level2_rate', cfg('commission_rate_subagent', '0.10')],
    ['distribution_level3_enabled', '1'],
    ['distribution_level3_rate', '0.05'],
    ['seeker_distribution_enabled', '0'],
    ['seeker_distribution_rate', '0.05'],
    ['cdk_prefix', 'MM'],
    // 种子入驻费抵扣码总开关：仅平台后台发放、仅抵入驻费，不替代机构结业编号准入
    ['seed_cdk_enabled', '1'],
    ['matchmaker_min_age', '22'],
    ['matchmaker_max_age', '55'],
    ['withdraw_min_cents', '10000'],
    ['crm_followup_overdue_days', '3'],
    ['direct_date_timeout_hours', '48'],
    ['direct_date_complete_timeout_hours', '72'],
    ['direct_date_dispute_window_days', '7'],
    // 红娘面约见流程超时兜底（0=不自动处理，归位到后台「红娘面约见」页）
    ['arrangement_confirm_timeout_hours', '24'],
    ['arrangement_schedule_timeout_hours', '72'],
    ['arrangement_meet_timeout_hours', '72'],
    ['gift_settle_commission_rate', '0'],
    ['commission_settle_fee_rate', '0'],
    ['withdraw_fee_rate', '0.01'],
    ['withdraw_fee_fixed_cents', '0'],
    // 礼遇值与充值
    ['credit_view_cost', '20'],
    ['credit_vip_grant', '100'],
    ['credit_svip_grant', '300'],
    ['credit_recharge_packs', JSON.stringify([
      { code: 'c100', name: '100 礼遇值', credits: 100, amount_cents: 990 },
      { code: 'c500', name: '500 礼遇值', credits: 500, amount_cents: 3990 },
      { code: 'c1200', name: '1200 礼遇值', credits: 1200, amount_cents: 8900 }
    ])],
    // 本地审核规则
    ['local_audit_idcard', '1'],
    ['local_audit_profile_consistency', '1'],
    ['local_audit_contact_leak', '1'],
    ['local_audit_sensitive_words', '1'],
    ['local_audit_sensitive_dict', JSON.stringify(['婚托','诈骗','裸聊','色情','刷单','办证','加微信','加V','私下联系','站外交易','兼职日结'])],
    // 认证有效期与更新（默认实名 5 年、其余 3 年；身份证到期日取早；提前 30 天提醒、30 天宽限）
    ['verify_expiry_enabled', '1'], ['verify_idcard_expiry_enabled', '1'],
    ['verify_expiry_realname_days', '1825'], ['verify_expiry_education_days', '1095'],
    ['verify_expiry_occupation_days', '1095'], ['verify_expiry_house_days', '1095'],
    ['verify_expiry_car_days', '1095'], ['verify_expiry_asset_days', '1095'],
    ['verify_advance_days', '30'], ['verify_grace_days', '30'],
    // 对象存储 OSS（默认本地，配置后自动切换阿里云/腾讯云，密钥只写不回显）
    ['oss_provider', 'local'], ['oss_region', ''], ['oss_bucket', ''],
    ['oss_access_key', ''], ['oss_secret_key', ''], ['oss_custom_domain', ''],
    ['oss_path_prefix', 'matchmaking'], ['oss_max_mb', '8'], ['oss_sync_state', ''],
    // 地图服务商：高德 / 腾讯 / OSM，Key 仅服务端持有
    ['tencent_map_key', ''],
    // 第三方服务接入（默认全关，走内置实现/人工复核；服务商与密钥全部后台化管理）
    ['provider_realname_enabled', '0'], ['provider_realname_provider', 'custom'], ['provider_realname_url', ''], ['provider_realname_key', ''],
    // 认证材料 OCR：默认启用本地离线中文识别，配置外部端点后自动切换高精度服务商
    ['provider_ocr_enabled', '1'], ['provider_ocr_provider', 'local'], ['provider_ocr_url', ''], ['provider_ocr_key', ''],
    ['provider_education_enabled', '0'], ['provider_education_provider', 'custom'], ['provider_education_url', ''],
    ['provider_pay_enabled', '0'], ['provider_pay_provider', 'custom'], ['provider_pay_url', ''], ['provider_pay_key', ''],
    ['provider_pay_app_id', ''], ['provider_pay_mch_id', ''],
    // 支付参数（MShop 范式）与第三方登录：全部后台化，密钥只写不回显，回调地址按动态域名推导
    ['pay_wechat_enabled', '0'], ['pay_wechat_app_id', ''], ['pay_wechat_mch_id', ''],
    ['pay_wechat_api_v3_key', ''], ['pay_wechat_serial_no', ''],
    ['pay_wechat_private_key_path', ''], ['pay_wechat_public_key_id', ''], ['pay_wechat_public_key_path', ''],
    ['pay_alipay_enabled', '0'], ['pay_alipay_app_id', ''], ['pay_alipay_private_key', ''],
    ['pay_alipay_pub_key', ''], ['pay_alipay_gateway', ''], ['pay_notify_secret', ''],
    ['oauth_wechat_mp_enabled', '0'], ['oauth_wechat_mp_app_id', ''], ['oauth_wechat_mp_app_secret', ''], ['oauth_wechat_mp_scope', 'snsapi_base'],
    ['oauth_wechat_open_enabled', '0'], ['oauth_wechat_open_app_id', ''], ['oauth_wechat_open_app_secret', ''],
    ['oauth_qq_enabled', '0'], ['oauth_qq_app_id', ''], ['oauth_qq_app_key', ''],
    ['oauth_alipay_enabled', '0'], ['oauth_alipay_app_id', ''], ['oauth_alipay_private_key', ''],
    ['oauth_alipay_pub_key', ''], ['oauth_alipay_gateway', ''],
    // 性格测试：辅助融合度维度，权重可设 0 关闭，题库由后台轮换上线
    ['personality_enabled', '1'], ['personality_fusion_weight', '0.10'],
    ['provider_sms_enabled', '0'], ['provider_sms_provider', 'custom'], ['provider_sms_url', ''],
    ['provider_sms_access_key_id', ''], ['provider_sms_access_key_secret', ''], ['provider_sms_sign_name', ''],
    ['provider_sms_template_code', ''], ['provider_sms_sdk_app_id', ''], ['provider_sms_region', 'ap-guangzhou'],
    ['provider_virtual_phone_enabled', '0'], ['provider_virtual_phone_provider', 'custom'], ['provider_virtual_phone_url', ''], ['provider_virtual_phone_key', ''],
    ['provider_content_audit_enabled', '0'], ['provider_content_audit_provider', 'local'], ['provider_content_audit_url', ''], ['provider_content_audit_key', ''],
    ['provider_photo_ai_enabled', '0'], ['provider_photo_ai_provider', 'custom'], ['provider_photo_ai_url', ''], ['provider_photo_ai_key', '']
  ]
  for (const [k, v] of seeds) run('INSERT OR IGNORE INTO config(key,value,updated_at) VALUES(?,?,?)', [k, v, ts])
  // 一次性演示账号红娘码升级为简码；仅当仍是旧种子码且新码未被占用，已绑定归属（存用户 ID）不受影响
  if (!cfg('matchmaker_code_short_v1', '')) {
    const migrate = [['MM-ADMIN-001', 'M0000012'], ['MM-AGENT-001', 'M0000024'], ['MM-AGENT-002', 'M0000036']]
    tx(() => {
      for (const [oldCode, newCode] of migrate) {
        const row = get('SELECT id FROM users WHERE invite_code=?', [oldCode])
        if (row && !get('SELECT id FROM users WHERE invite_code=?', [newCode])) {
          run('UPDATE users SET invite_code=? WHERE id=?', [newCode, row.id])
        }
      }
      run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['matchmaker_code_short_v1', '1', ts])
    })
  }
  // 一次性存量约见流程自愈：按当前状态补卡点超时截止与发起节点流水，不覆盖已有值、不误关历史单
  if (!cfg('arrangement_flow_backfill_v1', '')) {
    const H = 3600 * 1000
    const n = (k, d) => Number(cfg(k, String(d))) * H
    const rows = all('SELECT * FROM date_arrangements WHERE close_stage IS NULL OR close_stage=?', [''])
    tx(() => {
      for (const a of rows) {
        const base = Date.parse(a.updated_at || a.created_at || '') || Date.now()
        let stage = '', due = ''
        if (a.status === 'pending') { stage = 'confirm'; due = new Date(base + n('arrangement_confirm_timeout_hours', 24)).toISOString() }
        else if (a.status === 'confirmed') { stage = 'schedule'; due = new Date(base + n('arrangement_schedule_timeout_hours', 72)).toISOString() }
        else if (a.status === 'scheduled') {
          const mt = Date.parse(String(a.meeting_at || '').replace(' ', 'T'))
          stage = 'meet'
          if (Number.isFinite(mt)) due = new Date(mt + n('arrangement_meet_timeout_hours', 72)).toISOString()
        }
        run('UPDATE date_arrangements SET close_stage=?, close_due_at=?, confirmed_at=CASE WHEN confirmed_at=? AND status IN (?,?,?) THEN updated_at ELSE confirmed_at END WHERE id=?',
          [stage, due, '', 'confirmed', 'scheduled', 'met', a.id])
        run(`INSERT OR IGNORE INTO date_arrangement_logs(id,arrangement_id,node,status,actor_id,actor_name,source,detail,created_at)
             VALUES(?,?,?,?,?,?,?,?,?)`,
          ['log_' + a.id + '_created', a.id, 'created', a.status, a.matchmaker_a || '', '', 'backfill',
            '存量约见单补录发起节点', a.created_at || ts])
      }
      run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['arrangement_flow_backfill_v1', '1', ts])
    })
  }
  // 一次性城市种子：按城市名作 code，WGS84 中心转 GCJ-02 落库；仅首次执行，后台删除的城市不会被 resurrect
  if (!cfg('geo_cities_seed_v1', '')) {
    const { CITIES } = require('./utils/city-data')
    const { wgs84ToGcj02 } = require('./utils/geoCoord')
    tx(() => {
      CITIES.forEach((c, i) => {
        const g = wgs84ToGcj02(c.lat, c.lng)
        run('INSERT OR IGNORE INTO geo_cities(code,name,province,lat,lng,py,level,sort,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          [c.name, c.name, '', Math.round(g.lat * 100000) / 100000, Math.round(g.lng * 100000) / 100000, c.py || '', 2, i, 1, ts, ts])
      })
      run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['geo_cities_seed_v1', '1', ts])
    })
  }
  // 一次性存量档位文案自愈：仅替换「权益值」为「礼遇值」，保留后台自定义档位与价格
  if (!cfg('credit_pack_renamed_v1', '')) {
    try {
      const packs = JSON.parse(cfg('credit_recharge_packs', '[]'))
      if (Array.isArray(packs) && packs.length) {
        const next = packs.map(p => Object.assign({}, p, { name: String(p.name || '').replace(/权益值/g, '礼遇值') }))
        run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
          ['credit_recharge_packs', JSON.stringify(next), ts])
      }
    } catch (e) {} // 脏 JSON 保留给后台修正，不阻断启动
    run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['credit_pack_renamed_v1', '1', ts])
  }
  // 一次性存量套餐文案自愈：「SVIP 红娘会员」实为 SVIP 月卡，按当前权益口径修正名称，不改 code 与订单归因
  if (!cfg('plan_svip_name_v1', '')) {
    try {
      const plans = JSON.parse(cfg('plans', '[]'))
      if (Array.isArray(plans) && plans.length) {
        const next = plans.map(p => (p && p.code === 'svip_month' && p.name === 'SVIP 红娘会员')
          ? Object.assign({}, p, { name: 'SVIP 月卡' }) : p)
        run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
          ['plans', JSON.stringify(next), ts])
      }
    } catch (e) {} // 脏 JSON 保留给后台修正，不阻断启动
    run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['plan_svip_name_v1', '1', ts])
  }
  // 一次性存量 OCR 明文身份证自愈脱敏；并补唯一索引兜底并发重复写入
  if (!cfg('ocr_text_redact_v1', '')) {
    try {
      const rows = all('SELECT id,ocr_text FROM verifications WHERE ocr_text IS NOT NULL AND ocr_text <> ?', [''])
      for (const r of rows) {
        const redacted = String(r.ocr_text)
          .replace(/\b\d{17}[\dXx]\b/g, m => m.slice(0, 4) + '**********' + m.slice(-4))
          .replace(/\b\d{15}\b/g, m => m.slice(0, 4) + '********' + m.slice(-3))
          .replace(/\b1[3-9]\d{9}\b/g, m => m.slice(0, 3) + '****' + m.slice(7))
          .slice(0, 2000)
        if (redacted !== r.ocr_text) run('UPDATE verifications SET ocr_text=? WHERE id=?', [redacted, r.id])
      }
    } catch (e) { console.warn('[db] ocr_text redaction skipped:', e.message) }
    run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['ocr_text_redact_v1', '1', ts])
  }
  try { exec('CREATE INDEX IF NOT EXISTS idx_moments_city_time ON moments(city, created_at DESC)') } catch (e) {}
  // 一次性性格测试主题种子：仅首次写入，后台启停/轮换与新增主题不被覆盖
  if (!cfg('personality_themes_seed_v1', '')) {
    const { THEMES } = require('./utils/personality-data')
    tx(() => {
      THEMES.forEach((t, i) => {
        run(`INSERT OR IGNORE INTO personality_themes(id,code,title,subtitle,description,axes,questions,active,sort,created_at,updated_at)
             VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [
          'pt_' + t.code, t.code, t.title, t.subtitle || '', t.description || '',
          JSON.stringify(t.axes || []), JSON.stringify(t.questions || []), t.active ? 1 : 0, i, ts, ts
        ])
      })
      run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['personality_themes_seed_v1', '1', ts])
    })
  }
  // 启动幂等自愈：广场动态缺城市时按作者资料城市回填，仅填空白、绝不覆盖已固化地区
  run(`UPDATE moments SET city=COALESCE(TRIM(REPLACE(REPLACE((SELECT p.city FROM profiles p WHERE p.user_id=moments.user_id),'市',''),' ','')),'')
       WHERE city='' OR city IS NULL`)
  // 一次性支付参数归位：把旧通用支付字段带入结构化微信 V3 参数，仅填空、绝不覆盖后台已存值
  if (!cfg('pay_oauth_config_v1', '')) {
    tx(() => {
      const map = [
        ['provider_pay_app_id', 'pay_wechat_app_id'],
        ['provider_pay_mch_id', 'pay_wechat_mch_id'],
        ['provider_pay_notify_secret', 'pay_notify_secret']
      ]
      for (const [from, to] of map) {
        const old = cfg(from, '')
        if (old && !cfg(to, '')) run('INSERT OR IGNORE INTO config(key,value,updated_at) VALUES(?,?,?)', [to, old, ts])
      }
      run('INSERT OR REPLACE INTO config(key,value,updated_at) VALUES(?,?,?)', ['pay_oauth_config_v1', '1', ts])
    })
  }
  try { exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_view_unlocks_unique ON view_unlocks(viewer_id,target_id)') } catch (e) {}
  try { exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_trade_no_unique ON orders(trade_no) WHERE trade_no <> ''") } catch (e) {}
}
migrate()

function cfg(key, fallback = '') {
  const row = get('SELECT value FROM config WHERE key=?', [key])
  return row ? row.value : fallback
}

module.exports = { db, get, all, run, exec, tx, cfg, migrate, hasTable, addColumnIfMissing, DB_PATH }
