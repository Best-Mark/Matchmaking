'use strict'
// 礼物打赏与递进权益唯一口径：项目设计礼物目录 → 订阅且解锁查看后可赠送 → 即时扣费抽佣结算不可退 → 累计达门槛逐级开放权益
const { get, all, run, tx } = require('../db')
const { now, uid, isVipActive } = require('../utils/helpers')
const settings = require('./settings')
const credits = require('./credits')
const fees = require('./fees')
const notifications = require('./notifications')
const riskLog = require('./risk-log')

const PRIVILEGE_LABELS = {
  deep_profile: '开放深度档案（趣味问答、价值观与婚恋家庭观）',
  date_request: '获得直接约见申请资格（双方归属红娘组织面约见）',
  priority: '红娘优先协调面约见与心动标识'
}
const DEFAULT_CATALOG = [
  { code: 'rose', name: '一束玫瑰', icon: '🌹', credits: 10, desc: '一份心意，开启了解', enabled: true },
  { code: 'coffee', name: '一杯咖啡', icon: '☕', credits: 20, desc: '邀一次轻松的下午茶', enabled: true },
  { code: 'book', name: '一本好书', icon: '📖', credits: 50, desc: '分享共同的精神世界', enabled: true },
  { code: 'bouquet', name: '定制花束', icon: '💐', credits: 100, desc: '认真表达一份好感', enabled: true },
  { code: 'ring', name: '心动信物', icon: '💍', credits: 300, desc: '郑重开启面约见邀请', enabled: true }
]
const DEFAULT_LEVELS = [
  { level: 1, name: '心意相通', threshold_credits: 10, unlocks: ['deep_profile'], desc: '开放深度档案：趣味问答、价值观与婚恋家庭观' },
  { level: 2, name: '期待相见', threshold_credits: 50, unlocks: ['date_request'], desc: '获得直接约见申请资格，由双方归属红娘组织面约见' },
  { level: 3, name: '郑重相邀', threshold_credits: 150, unlocks: ['priority'], desc: '红娘优先协调面约见并点亮心动标识' }
]

function enabled() { return settings.giftEnabled() }
function commissionRate() { return fees.giftTipRate() }

// 后台 JSON 目录清洗：脏值回落默认目录，绝不把非法礼物暴露给前台或直接扣费
function catalog() {
  const raw = settings.json('gift_catalog', DEFAULT_CATALOG)
  if (!Array.isArray(raw) || !raw.length) return DEFAULT_CATALOG.slice()
  const seen = new Set()
  const items = []
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue
    const code = String(it.code || '').trim()
    const name = String(it.name || '').trim().slice(0, 30)
    const credits = Math.round(Number(it.credits))
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(code) || seen.has(code) || !name ||
        !Number.isInteger(credits) || credits <= 0 || credits > 100000) continue
    seen.add(code)
    items.push({
      code, name, credits,
      icon: String(it.icon || '').trim().slice(0, 8),
      desc: String(it.desc || '').trim().slice(0, 80),
      enabled: it.enabled === undefined ? true : (it.enabled === true || it.enabled === 1 || it.enabled === '1')
    })
  }
  if (!items.length) return DEFAULT_CATALOG.slice()
  return items.sort((a, b) => a.credits - b.credits)
}
// C 端只展示上架礼物，停用礼物不可见不可送
function activeCatalog() { return catalog().filter(g => g.enabled) }

// 递进权益档位清洗：unlocks 白名单收敛，阈值升序；空/脏值回落默认档位
function levels() {
  const raw = settings.json('gift_unlock_levels', DEFAULT_LEVELS)
  if (!Array.isArray(raw) || !raw.length) return DEFAULT_LEVELS.slice()
  const items = []
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue
    const level = Math.round(Number(it.level))
    const threshold = Math.round(Number(it.threshold_credits))
    if (!Number.isInteger(level) || level <= 0 || level > 20 ||
        !Number.isInteger(threshold) || threshold <= 0 || threshold > 1000000) continue
    const unlocks = [...new Set((Array.isArray(it.unlocks) ? it.unlocks : [])
      .filter(x => Object.prototype.hasOwnProperty.call(PRIVILEGE_LABELS, x)))]
    if (!unlocks.length) continue
    items.push({
      level, name: String(it.name || ('第 ' + level + ' 档')).trim().slice(0, 30),
      threshold_credits: threshold, unlocks,
      desc: String(it.desc || '').trim().slice(0, 120)
    })
  }
  if (!items.length) return DEFAULT_LEVELS.slice()
  return items.sort((a, b) => a.threshold_credits - b.threshold_credits)
}

function totalSent(fromUserId, toUserId) {
  const r = get('SELECT COALESCE(SUM(credits),0) AS n FROM gift_sends WHERE from_user=? AND to_user=?', [fromUserId, toUserId])
  return Number(r && r.n) || 0
}

// 累计赠送进度：高等级累积包含低等级权益；next 指向下一未达档位
function progressOf(fromUserId, toUserId, totalOverride) {
  const list = levels()
  const total = totalOverride === undefined ? totalSent(fromUserId, toUserId) : Math.max(0, Number(totalOverride) || 0)
  const reached = list.filter(l => total >= l.threshold_credits)
  const privileges = [...new Set(reached.reduce((acc, l) => acc.concat(l.unlocks), []))]
  const next = list.find(l => total < l.threshold_credits) || null
  const current = reached.length ? reached[reached.length - 1] : null
  return {
    total_credits: total,
    current_level: current ? current.level : 0,
    current_name: current ? current.name : '',
    privileges,
    privilege_labels: privileges.map(k => PRIVILEGE_LABELS[k]),
    next_level: next ? next.level : 0,
    next_name: next ? next.name : '',
    next_threshold: next ? next.threshold_credits : 0,
    next_credits: next ? Math.max(0, next.threshold_credits - total) : 0,
    levels: list.map(l => Object.assign({}, l, {
      reached: total >= l.threshold_credits,
      unlock_labels: l.unlocks.map(k => PRIVILEGE_LABELS[k])
    }))
  }
}

function hasPrivilege(fromUserId, toUserId, privilege) {
  if (!fromUserId || !toUserId) return false
  return progressOf(fromUserId, toUserId).privileges.includes(privilege)
}

// 赠送前置：开关开 + 有效订阅 + 已花礼遇值解锁查看对方资料（不含联系信息的白名单资料）
function checkEligibility(fromUser, toUserId) {
  if (!enabled()) return { ok: false, code: 'GIFT_DISABLED', message: '礼物打赏暂未开放' }
  if (!toUserId || toUserId === fromUser.id) return { ok: false, code: 'INVALID_TARGET', message: '赠送对象无效' }
  const target = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [toUserId])
  if (!target) return { ok: false, code: 'NOT_FOUND', message: '用户不存在' }
  const me = get('SELECT * FROM users WHERE id=?', [fromUser.id])
  if (!isVipActive(me)) {
    return { ok: false, code: 'MEMBERSHIP_REQUIRED', message: '请先开通会员，会员有效期内可为已解锁的相亲者赠送礼物' }
  }
  const unlocked = !!get('SELECT 1 FROM view_unlocks WHERE viewer_id=? AND target_id=?', [fromUser.id, toUserId])
  // 仅存量「预扣赠礼」约见可替代查看解锁；新约见凭礼物递进权益发起，必须先解锁查看
  const legacy = !!get("SELECT 1 FROM direct_dates WHERE from_user=? AND to_user=? AND gift_credits>0 AND status NOT IN ('declined','expired')",
    [fromUser.id, toUserId])
  if (!unlocked && !legacy) {
    return { ok: false, code: 'VIEW_LOCKED', message: '请先消耗礼遇值解锁查看对方资料，再赠送礼物' }
  }
  return { ok: true }
}

// 赠送礼物：即时扣费 → 按配置抽佣 → 净额入账被约方，赠送即结算不可退；累计达档自动解锁权益并通知双方
function send(fromUser, { to_user, gift_code, note } = {}) {
  const elig = checkEligibility(fromUser, to_user)
  if (!elig.ok) throw Object.assign(new Error(elig.message), { status: elig.code === 'NOT_FOUND' ? 404 : 403, code: elig.code })
  const item = catalog().find(g => g.code === String(gift_code || '') && g.enabled)
  if (!item) throw Object.assign(new Error('礼物不存在或已下架'), { status: 400 })
  const id = uid('gf_'), ts = now()
  let sendRow = null, progress = null, levelUp = null
  tx(() => {
    if (get('SELECT 1 FROM gift_sends WHERE id=?', [id])) return
    const before = progressOf(fromUser.id, to_user)
    const fee = fees.calcGiftTipFee(item.credits)
    const net = item.credits - fee
    credits.change(fromUser.id, -item.credits, '礼物打赏·' + item.name, id)
    if (net > 0) credits.change(to_user, net, '礼物打赏收入·' + item.name, id)
    fees.ledger({ userId: to_user, kind: 'gift_tip', refId: id, amount: fee, unit: 'credit', rate: fees.giftTipRate(), note: '礼物赠送平台抽佣' })
    const afterTotal = before.total_credits + item.credits
    const after = progressOf(fromUser.id, to_user, afterTotal)
    levelUp = after.current_level > before.current_level ? (after.levels.find(l => l.level === after.current_level) || null) : null
    run(`INSERT INTO gift_sends(id,from_user,to_user,gift_code,gift_name,credits,platform_fee_credits,net_credits,note,reached_level,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [id, fromUser.id, to_user, item.code, item.name, item.credits, fee, net,
        String(note || '').slice(0, 200), after.current_level, ts])
    sendRow = get('SELECT * FROM gift_sends WHERE id=?', [id])
    progress = after
  })
  if (!sendRow) throw Object.assign(new Error('礼物赠送未生效，请重试'), { status: 409 })
  const fromName = (fromUser.nickname || '一位相亲者')
  riskLog.log(fromUser.id, 'gift_send', '向 ' + to_user + ' 赠送「' + item.name + '」' + item.credits + ' 礼遇值（抽佣 ' + sendRow.platform_fee_credits + '，实入 ' + sendRow.net_credits + '）')
  notifications.push(to_user, {
    type: 'gift_received', title: '收到礼物',
    body: fromName + ' 赠送了「' + item.name + '」+' + sendRow.net_credits + ' 礼遇值',
    link: '/profile/' + fromUser.id, ref_id: id
  })
  if (levelUp) {
    notifications.pushMany([fromUser.id, to_user], {
      type: 'gift_level_reached', title: '礼物递进权益已解锁',
      body: '「' + levelUp.name + '」已解锁：' + levelUp.desc,
      link: '/profile/' + to_user, ref_id: id
    })
  }
  return { send: sendRow, progress, level_up: levelUp }
}

function decorate(r, viewerId) {
  if (!r) return null
  const peerId = viewerId === r.from_user ? r.to_user : r.from_user
  const peer = get('SELECT nickname,avatar FROM users WHERE id=?', [peerId])
  return Object.assign({}, r, {
    direction: viewerId === r.from_user ? 'outgoing' : 'incoming',
    peer: peer || null,
    progress: progressOf(r.from_user, r.to_user)
  })
}

function history(userId, { box } = {}) {
  let sql, params
  if (box === 'incoming') { sql = 'to_user=?'; params = [userId] }
  else if (box === 'outgoing') { sql = 'from_user=?'; params = [userId] }
  else { sql = 'from_user=? OR to_user=?'; params = [userId, userId] }
  const rows = all('SELECT * FROM gift_sends WHERE ' + sql + ' ORDER BY created_at DESC LIMIT 100', params)
  return { items: rows.map(r => decorate(r, userId)), catalog: catalog(), levels: levels() }
}

// 我收到的打赏汇总（个人中心/红娘可看收益概况）
function receivedSummary(userId) {
  const r = get('SELECT COALESCE(SUM(credits),0) AS gross, COALESCE(SUM(net_credits),0) AS net, COALESCE(SUM(platform_fee_credits),0) AS fee, COUNT(*) AS cnt FROM gift_sends WHERE to_user=?', [userId])
  const senders = all('SELECT from_user, COALESCE(SUM(credits),0) AS credits, COUNT(*) AS cnt FROM gift_sends WHERE to_user=? GROUP BY from_user ORDER BY credits DESC LIMIT 20', [userId])
    .map(s => Object.assign({}, s, { user: get('SELECT nickname,avatar FROM users WHERE id=?', [s.from_user]) || null }))
  return {
    gross_credits: Number(r.gross) || 0,
    net_credits: Number(r.net) || 0,
    platform_fee_credits: Number(r.fee) || 0,
    count: Number(r.cnt) || 0,
    senders
  }
}

module.exports = {
  PRIVILEGE_LABELS, enabled, commissionRate, catalog, activeCatalog, levels, totalSent, progressOf, hasPrivilege,
  checkEligibility, send, history, receivedSummary
}
