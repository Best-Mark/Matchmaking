'use strict'
// 红娘分销体系：归属红娘绑定（归因零丢失）、种子入驻费抵扣码、付费入驻、订单分佣
const { get, all, run, tx } = require('../db')
const { now, uid, clamp, jsonParse } = require('../utils/helpers')
const withdrawals = require('./withdrawals')
const settings = require('./settings')
const fees = require('./fees')
const riskLog = require('./risk-log')

// 三级分销唯一口径：按红娘邀请链逐级计提（L1 归属/直接上级、L2 上上级、L3 上上上级）
// 每级独立开关+比例；层级按「有效红娘祖先深度」固定，关闭某级不会改变其它级次的层级归属
const LEVEL_DEFAULTS = [0.2, 0.1, 0.05]
const KIND_LABELS = {
  seeker_pay: '一级·相亲者付费',
  subagent_pay: '下级红娘分销',
  subagent_join: '红娘入驻',
  seeker_distribution: '相亲者分销'
}
const LEVEL_LABELS = { 0: '相亲者分销', 1: '一级', 2: '二级', 3: '三级' }

function distributionConfig() {
  return {
    enabled: settings.flag('distribution_enabled'),
    seeker_enabled: settings.flag('seeker_distribution_enabled'),
    seeker_rate: clamp(settings.num('seeker_distribution_rate', 0.05), 0, 1, 0.05),
    levels: [1, 2, 3].map(level => ({
      level,
      label: LEVEL_LABELS[level],
      enabled: settings.flag('distribution_level' + level + '_enabled'),
      rate: clamp(settings.num('distribution_level' + level + '_rate', LEVEL_DEFAULTS[level - 1]), 0, 1, LEVEL_DEFAULTS[level - 1])
    }))
  }
}

// 向上追溯最多三级红娘；跳过非红娘/停用账号但不移动级次，环与超长链直接截断
function chainOf(startId, maxDepth = 3) {
  if (!settings.flag('distribution_enabled') || !startId) return []
  const cfg = distributionConfig()
  const out = []
  const visited = new Set()
  let cur = startId, depth = 0, hops = 0
  while (cur && depth < maxDepth && hops++ < 20) {
    if (visited.has(cur)) break
    visited.add(cur)
    const u = get('SELECT id,role,status,invited_by FROM users WHERE id=?', [cur])
    if (!u) break
    if (u.role === 'matchmaker' && u.status === 'active') {
      depth++
      const lv = cfg.levels[depth - 1]
      if (lv && lv.enabled && lv.rate > 0) out.push({ level: depth, id: u.id, rate: lv.rate })
    }
    cur = u.invited_by
  }
  return out
}

// 相亲者分销员归因：独立字段 distributor_id，绝不改写 invited_by / 归属红娘（三级层级零影响）
function resolveDistributor(selfId, inviterCode) {
  if (!settings.flag('seeker_distribution_enabled') || !inviterCode) return null
  const d = get("SELECT id FROM users WHERE invite_code=? AND role='seeker' AND status='active'", [String(inviterCode).trim()])
  if (!d || d.id === selfId) throw Object.assign(new Error('相亲者邀请码无效'), { status: 400 })
  return d.id
}

function bindDistributor(userId, inviterCode) {
  const id = resolveDistributor(userId, inviterCode)
  if (id) run('UPDATE users SET distributor_id=?, updated_at=? WHERE id=?', [id, now(), userId])
  return id
}

// 全国可用的红娘码：前缀(默认 M) + 6 位原子升序序号 + 1 位加权校验码（如 M0000024）
// 升序序号由事务内计数器统一分配，永不撞号、支持百万级红娘；超过 6 位自动扩位；校验位拦截手输错码
// 旧码（MM-AGENT-001 / MM+8 位随机）保持可查可绑定，存量归属不受影响
function inviteCheckDigit(digits) {
  let sum = 0
  for (let i = 0; i < digits.length; i++) sum += Number(digits[i]) * (digits.length - i + 1)
  return String(sum % 10)
}
function nextCodeSeq(key) {
  const row = get('SELECT value FROM config WHERE key=?', [key])
  const next = Math.max(Number(row && row.value) || 0, 0) + 1
  run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',
    [key, String(next), now()])
  return next
}
function genCode(prefix, seqKey, label) {
  return tx(() => {
    for (let i = 0; i < 10; i++) {
      const digits = String(nextCodeSeq(seqKey)).padStart(6, '0')
      const code = prefix + digits + inviteCheckDigit(digits)
      if (!get('SELECT id FROM users WHERE invite_code=?', [code])) return code
    }
    throw Object.assign(new Error(label + '分配失败，请重试'), { status: 500 })
  })
}
function genInviteCode() {
  const prefix = String(settings.cfg('matchmaker_code_prefix', 'M') || 'M').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2) || 'M'
  return genCode(prefix, 'matchmaker_code_seq', '红娘码')
}
// 相亲者分销员邀请码用独立序号，绝不消耗全国红娘码序号
function genSeekerCode() { return genCode('S', 'seeker_code_seq', '相亲者邀请码') }
function lookupMatchmakerByCode(code) {
  const clean = String(code || '').trim().toUpperCase().replace(/\s+/g, '')
  if (!clean) return null
  return get(`SELECT id,nickname,avatar,invite_code FROM users
    WHERE invite_code=? AND role='matchmaker' AND status='active' LIMIT 1`, [clean]) || null
}

function genCdkCode() {
  const prefix = String(settings.cfg('cdk_prefix', 'MM') || 'MM').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'MM'
  for (let i = 0; i < 10; i++) {
    const code = prefix + '-CDK-' + uid().slice(0, 4).toUpperCase() + uid().slice(0, 4).toUpperCase()
    if (!get('SELECT id FROM cdks WHERE code=?', [code])) return code
  }
  return prefix + '-CDK-' + Date.now().toString(36).toUpperCase()
}

// 相亲者注册必须归属红娘：通过红娘邀请码绑定，首次绑定后不可改（邀请归因零丢失）
function bindAgentByCode(seekerId, code) {
  if (!code) return null
  const clean = String(code || '').trim().toUpperCase().replace(/\s+/g, '')
  const agent = get("SELECT id FROM users WHERE invite_code=? AND role='matchmaker' AND status='active'", [clean])
  if (!agent) throw Object.assign(new Error('红娘邀请码无效'), { status: 400 })
  const u = get('SELECT agent_matchmaker_id FROM users WHERE id=?', [seekerId])
  if (u && u.agent_matchmaker_id) return u.agent_matchmaker_id // 已有归属，绝不覆盖
  tx(() => {
    run('UPDATE users SET agent_matchmaker_id=?, invited_by=?, updated_at=? WHERE id=?', [agent.id, agent.id, now(), seekerId])
    run('UPDATE crm_profiles SET matchmaker_id=?, updated_at=? WHERE user_id=?', [agent.id, now(), seekerId])
  })
  return agent.id
}

// 幂等升级为红娘角色（支付入驻费或使用种子入驻费抵扣码的共同落点；准入资格由机构结业编号核验授予）
function activateMatchmaker(userId, inviterId, inviterCode) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') return { user_id: userId, invite_code: u.invite_code, already: true }
  tx(() => {
    const code = genInviteCode()
    // 邀请归因零丢失：已有归属红娘时绝不覆盖（平台抵扣码的签发人可能是管理员，不能当分销上级）
    const parent = u.invited_by || inviterId || null
    run("UPDATE users SET role='matchmaker', invite_code=?, invited_by=?, updated_at=? WHERE id=?", [code, parent, now(), userId])
    run('UPDATE crm_profiles SET matchmaker_id=?, updated_at=? WHERE user_id=?', [userId, now(), userId])
    if (inviterCode) bindDistributor(userId, inviterCode)
    // 记录红娘入驻带来的三级层级关系（0 元留痕，用于分销明细展示，不产生提现余额）
    for (const node of chainOf(parent)) {
      run('INSERT INTO commissions(id,agent_id,from_user_id,order_id,amount_cents,rate,kind,level,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        [uid('cm_'), node.id, userId, '', 0, node.rate, 'subagent_join', node.level, now()])
    }
  })
  return { user_id: userId, invite_code: get('SELECT invite_code FROM users WHERE id=?', [userId]).invite_code }
}

// 种子入驻费抵扣码（CDK）生成：仅平台后台发放，用于前期种子红娘抵付入驻费，不授予准入资格
function issueCdk({ issuer_id, count = 1, batch = '', expires_at = '', max_uses = 1 } = {}) {
  const n = clamp(count, 1, 100, 1)
  const uses = clamp(max_uses, 1, 100, 1)
  const created = []
  tx(() => {
    for (let i = 0; i < n; i++) {
      const id = uid('cdk_'), code = genCdkCode()
      run('INSERT INTO cdks(id,code,batch,role_target,status,max_uses,used_count,expires_at,issuer_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
        [id, code, String(batch || '').slice(0, 50), 'matchmaker', 'unused', uses, 0, expires_at || null, issuer_id || null, now()])
      created.push(code)
    }
  })
  return { count: n, codes: created }
}

// 种子红娘入驻费抵扣：结业编号仍是唯一准入凭证，CDK 仅替代入驻费支付
function redeemCdk(userId, code, inviterCode) {
  if (!require('./settings').flag('seed_cdk_enabled')) {
    throw Object.assign(new Error('种子入驻费抵扣码已停用'), { status: 403, code: 'SEED_CDK_DISABLED' })
  }
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') throw Object.assign(new Error('已是红娘角色'), { status: 409 })
  if (!require('./credentials').approvedOf(userId)) {
    throw Object.assign(new Error('请先核验机构结业编号取得红娘准入资格，再使用入驻费抵扣码'), { status: 403 })
  }
  const c = get('SELECT * FROM cdks WHERE code=?', [String(code || '').trim()])
  if (!c) throw Object.assign(new Error('入驻费抵扣码不存在'), { status: 404 })
  if (c.expires_at && c.expires_at < now()) throw Object.assign(new Error('入驻费抵扣码已过期'), { status: 409 })
  tx(() => {
    // 事务内 CAS 扣减次数，杜绝 max_uses=1 并发双兑
    const cur = get('SELECT * FROM cdks WHERE id=?', [c.id])
    if (!cur || cur.status === 'used' || cur.used_count >= cur.max_uses) {
      throw Object.assign(new Error('入驻费抵扣码已使用'), { status: 409 })
    }
    const used = cur.used_count + 1
    const changed = run('UPDATE cdks SET used_count=?, used_by=?, used_at=? WHERE id=? AND used_count=? AND status<>?',
      [used, userId, now(), c.id, cur.used_count, 'used'])
    if (changed.changes === 0) throw Object.assign(new Error('入驻费抵扣码已使用'), { status: 409 })
    run('UPDATE cdks SET status=? WHERE id=? AND used_count >= max_uses', ['used', c.id])
    // 签发人是分销上级；若签发人未填则沿用注册归属红娘
    activateMatchmaker(userId, c.issuer_id || u.agent_matchmaker_id, inviterCode)
  })
  return { ok: true, role: 'matchmaker', invite_code: get('SELECT invite_code FROM users WHERE id=?', [userId]).invite_code }
}

// 每笔佣金结算按可配比例抽平台佣金，净额计入获利方可提现余额，写台账与风控日志（幂等）
function insertCommission({ agentId, fromUserId, orderId, amount, rate, kind, level = 1 }) {
  if (amount <= 0) return
  const fee = fees.calcCommissionFee(amount)
  const net = amount - fee
  const feeRate = fees.commissionSettleRate()
  tx(() => {
    // 同订单同获利人同类型只结算一次（事务内复查，支付回调重入安全）
    if (orderId && kind !== 'subagent_join' && get('SELECT id FROM commissions WHERE order_id=? AND agent_id=? AND kind=?', [orderId, agentId, kind])) return
    run(`INSERT INTO commissions(id,agent_id,from_user_id,order_id,amount_cents,platform_fee_cents,net_cents,rate,kind,level,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [uid('cm_'), agentId, fromUserId, orderId, amount, fee, net, rate, kind, level, now()])
    fees.ledger({ userId: agentId, kind: 'commission_settle', refId: orderId, amount: fee, unit: 'cent', rate: feeRate, note: kind })
  })
  if (fee > 0) riskLog.log(agentId, 'commission_settle_fee', '订单 ' + orderId + ' 佣金 ' + amount + ' 分，抽佣 ' + fee + ' 分，净额 ' + net + ' 分')
}

// 订单支付成功后结算分销佣金：红娘按邀请链三级逐级计提 + 相亲者分销员独立开关；累计比例封顶 100%
function settleForOrder(order) {
  const buyer = get('SELECT id, role, agent_matchmaker_id, invited_by, distributor_id FROM users WHERE id=?', [order.user_id])
  if (!buyer || !order.amount_cents) return
  const cfg = distributionConfig()
  if (!cfg.enabled && !cfg.seeker_enabled) return
  const isJoin = order.order_type === 'matchmaker'
  let budget = 1
  // 红娘三级层级：入驻付费从直接邀请人起算；相亲者订单从归属红娘起算
  if (cfg.enabled) {
    const startId = isJoin ? buyer.invited_by : (buyer.agent_matchmaker_id || buyer.invited_by)
    for (const node of chainOf(startId)) {
      const rate = Math.min(node.rate, Math.max(0, budget))
      budget -= rate
      const amount = Math.round(order.amount_cents * rate)
      if (amount <= 0) continue
      const kind = isJoin || node.level > 1 ? 'subagent_pay' : 'seeker_pay'
      insertCommission({ agentId: node.id, fromUserId: order.user_id, orderId: order.id, amount, rate, kind, level: node.level })
    }
  }
  // 相亲者分销员：开关关闭时仅停用此项，上面的红娘三级层级与提成完全不受影响
  if (cfg.seeker_enabled && buyer.distributor_id && buyer.distributor_id !== buyer.id) {
    const dist = get('SELECT id, role, status FROM users WHERE id=?', [buyer.distributor_id])
    if (dist && dist.status === 'active' && dist.role === 'seeker') {
      const rate = Math.min(cfg.seeker_rate, Math.max(0, budget))
      const amount = Math.round(order.amount_cents * rate)
      if (amount > 0) {
        insertCommission({ agentId: dist.id, fromUserId: order.user_id, orderId: order.id, amount, rate, kind: 'seeker_distribution', level: 0 })
      }
    }
  }
}

function myDistribution(agentId) {
  const u = get('SELECT invite_code, invited_by, distributor_id FROM users WHERE id=?', [agentId])
  const seekers = get("SELECT COUNT(*) AS n FROM users WHERE agent_matchmaker_id=? AND role='seeker'", [agentId]).n
  const subagents = get("SELECT COUNT(*) AS n FROM users WHERE invited_by=? AND role='matchmaker'", [agentId]).n
  const totalCents = get("SELECT COALESCE(SUM(net_cents),0) AS n FROM commissions WHERE agent_id=? AND status='settled'", [agentId]).n
  const orders = all('SELECT * FROM commissions WHERE agent_id=? ORDER BY created_at DESC LIMIT 50', [agentId])
  return Object.assign({
    invite_code: u ? u.invite_code : '',
    parent_id: u ? u.invited_by : null,
    distributor_id: u ? u.distributor_id : null,
    config: distributionConfig(),
    seekers, subagents, total_cents: totalCents,
    items: orders.map(c => Object.assign({}, c, {
      kind_label: KIND_LABELS[c.kind] || c.kind,
      level_label: LEVEL_LABELS[c.level] || '一级',
      from_user: (get('SELECT nickname FROM users WHERE id=?', [c.from_user_id]) || {}).nickname || c.from_user_id
    }))
  }, withdrawals.balanceOf(agentId))
}

// 邀请相亲者名单 + 注册/资料/认证/付费/中意/约见进度跟踪（按归属红娘）
const PROGRESS_STAGES = ['registered', 'profile', 'verified', 'paid', 'interested', 'arranged', 'met']
const PROGRESS_LABELS = {
  registered: '已注册', profile: '已填资料', verified: '已实名', paid: '已付费',
  interested: '已表达中意', arranged: '已安排约见', met: '已面约'
}

function progressOf(r, threshold) {
  if (r.met_cnt > 0) return 'met'
  if (r.arr_cnt > 0) return 'arranged'
  if (r.interest_cnt > 0) return 'interested'
  if (r.paid_cnt > 0) return 'paid'
  if (r.verified_cnt > 0) return 'verified'
  if ((r.completeness || 0) > 0) return 'profile'
  return 'registered'
}

function inviteesOf(agentId, { stage, keyword, page = 1, size = 30 } = {}) {
  const threshold = settings.num('point_complete_threshold', 80)
  let sql = `SELECT u.id AS user_id, u.nickname, u.phone, u.status, u.created_at AS reg_at, u.vip_level,
       p.completeness, p.city, p.gender, p.birth_year,
       c.stage AS crm_stage, c.internal_tags,
       (SELECT COUNT(*) FROM verifications v WHERE v.user_id=u.id AND v.status='approved') AS verified_cnt,
       (SELECT COUNT(*) FROM verifications v WHERE v.user_id=u.id AND v.status='pending') AS pending_verify_cnt,
       (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND o.status='paid') AS paid_cnt,
       (SELECT COALESCE(SUM(o.amount_cents),0) FROM orders o WHERE o.user_id=u.id AND o.status='paid') AS paid_cents,
       (SELECT COUNT(*) FROM interests i WHERE i.from_user=u.id OR i.to_user=u.id) AS interest_cnt,
       (SELECT COUNT(*) FROM date_arrangements da WHERE da.user_a=u.id OR da.user_b=u.id) AS arr_cnt,
       (SELECT COUNT(*) FROM date_arrangements da WHERE (da.user_a=u.id OR da.user_b=u.id) AND da.status='met') AS met_cnt,
       (SELECT da.status FROM date_arrangements da WHERE da.user_a=u.id OR da.user_b=u.id ORDER BY da.created_at DESC LIMIT 1) AS arr_status
       FROM users u
       LEFT JOIN profiles p ON p.user_id=u.id
       LEFT JOIN crm_profiles c ON c.user_id=u.id
       WHERE u.agent_matchmaker_id=? AND u.role='seeker'`
  const params = [agentId]
  if (keyword) {
    sql += ' AND (u.nickname LIKE ? OR u.phone LIKE ?)'
    const k = '%' + String(keyword).trim() + '%'
    params.push(k, k)
  }
  sql += ' ORDER BY u.created_at DESC'
  const rows = all(sql, params).map(r => {
    const progress = progressOf(r, threshold)
    return Object.assign({}, r, {
      age: r.birth_year ? new Date().getFullYear() - r.birth_year : null,
      internal_tags: jsonParse(r.internal_tags, []),
      progress,
      progress_label: PROGRESS_LABELS[progress],
      profile_complete: (r.completeness || 0) >= threshold,
      steps: {
        registered: true,
        profile: (r.completeness || 0) > 0,
        verified: r.verified_cnt > 0,
        paid: r.paid_cnt > 0,
        interested: r.interest_cnt > 0,
        arranged: r.arr_cnt > 0,
        met: r.met_cnt > 0
      }
    })
  })
  const stats = {}
  for (const s of PROGRESS_STAGES) stats[s] = rows.filter(r => r.progress === s).length
  const filtered = stage && PROGRESS_STAGES.includes(stage) ? rows.filter(r => r.progress === stage) : rows
  const n = Math.max(1, Number(page) || 1), sz = clamp(Number(size) || 30, 1, 100, 30)
  return {
    items: filtered.slice((n - 1) * sz, n * sz),
    total: filtered.length,
    stats: Object.assign({ total: rows.length }, stats),
    stages: PROGRESS_STAGES.map(s => ({ value: s, label: PROGRESS_LABELS[s] }))
  }
}

function myAgent(userId) {
  const u = get('SELECT agent_matchmaker_id FROM users WHERE id=?', [userId])
  if (!u || !u.agent_matchmaker_id) return null
  const a = get('SELECT id,nickname,avatar,invite_code FROM users WHERE id=?', [u.agent_matchmaker_id])
  return a || null
}

function listCdks({ issuer_id } = {}) {
  let sql = 'SELECT c.*, u.nickname AS used_by_nickname FROM cdks c LEFT JOIN users u ON u.id=c.used_by WHERE 1=1'
  const params = []
  if (issuer_id) { sql += ' AND c.issuer_id=?'; params.push(issuer_id) }
  sql += ' ORDER BY c.created_at DESC LIMIT 100'
  return all(sql, params)
}

module.exports = {
  genInviteCode, genSeekerCode, inviteCheckDigit, lookupMatchmakerByCode, bindAgentByCode, activateMatchmaker, issueCdk, redeemCdk,
  resolveDistributor, bindDistributor, distributionConfig, chainOf,
  settleForOrder, myDistribution, myAgent, listCdks, inviteesOf, PROGRESS_STAGES, PROGRESS_LABELS
}
