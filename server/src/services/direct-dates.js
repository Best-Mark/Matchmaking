'use strict'
// 相亲者直接赠礼约见：三档门槛 → 预扣 → 同意锁约 → 约方确认或超时视为完成 → 赠礼入账被约方；争议可平台仲裁
const { get, all, run, tx } = require('../db')
const { now, uid } = require('../utils/helpers')
const credits = require('./credits')
const profile = require('./profile')
const settings = require('./settings')
const notifications = require('./notifications')
const riskLog = require('./risk-log')
const fees = require('./fees')

const STATUS_LABELS = {
  pending: '待对方回应', locked: '锁约中·待确认完成', completed: '已完成·赠礼已结算',
  declined: '已拒绝·赠礼已退还', expired: '已超时关闭·赠礼已退还',
  disputed: '纠纷处理中·平台介入', arbitrated: '平台已裁决', cancelled: '已取消'
}
const DECISION_LABELS = { uphold: '维持结算', refund_full: '全额退还约方', refund_partial: '部分退还约方' }

function decorate(r, viewerId) {
  if (!r) return null
  const peerId = viewerId === r.from_user ? r.to_user : r.from_user
  const peer = get('SELECT nickname,avatar FROM users WHERE id=?', [peerId])
  const openDispute = get("SELECT 1 FROM direct_date_disputes WHERE direct_date_id=? AND status='open'", [r.id])
  const windowOpen = r.status === 'completed' && r.dispute_until && r.dispute_until > now()
  return Object.assign({}, r, {
    status_label: STATUS_LABELS[r.status] || r.status,
    direction: viewerId === r.from_user ? 'outgoing' : 'incoming',
    peer: peer || null,
    has_open_dispute: !!openDispute,
    can_complete: r.status === 'locked' && viewerId === r.from_user,
    can_dispute: (r.status === 'locked' || windowOpen) && !openDispute && (viewerId === r.from_user || viewerId === r.to_user)
  })
}

function timeoutHours() { return settings.num('direct_date_timeout_hours', 48) }
function completeTimeoutHours() { return settings.num('direct_date_complete_timeout_hours', 72) }
function disputeWindowDays() { return settings.num('direct_date_dispute_window_days', 7) }

function isExpired(d, hours) {
  if (!d || d.status !== 'pending' || !(hours > 0)) return false
  const created = Date.parse(d.created_at)
  return Number.isFinite(created) && created <= Date.now() - hours * 3600 * 1000
}

function completeDueAt(meetingAt, baseAt, hours) {
  if (!(hours > 0)) return null
  const base = Date.parse(baseAt || now())
  if (!Number.isFinite(base)) return null
  // 有约定见面时间则自见面时间起算，否则自同意时间起算
  let anchor = base
  if (meetingAt) {
    const parsed = Date.parse(String(meetingAt).trim().replace(' ', 'T'))
    if (Number.isFinite(parsed)) anchor = parsed
  }
  return new Date(anchor + hours * 3600 * 1000).toISOString()
}

function isCompleteOverdue(d) {
  if (!d || d.status !== 'locked') return false
  const hours = completeTimeoutHours()
  if (!(hours > 0)) return false
  const due = d.complete_due_at || completeDueAt(d.meeting_at, d.locked_at || d.updated_at, hours)
  if (!due) return false
  const t = Date.parse(due)
  return Number.isFinite(t) && t <= Date.now()
}

// 超时未回应兜底：惰性读取 / 启动自愈 / 定时器三处调用，幂等关闭并退还赠礼
function expirePending() {
  const hours = timeoutHours()
  if (!(hours > 0)) return 0
  const rows = all("SELECT * FROM direct_dates WHERE status='pending'")
  let count = 0
  for (const d of rows) {
    if (!isExpired(d, hours)) continue
    let changed = false
    tx(() => {
      const cur = get('SELECT * FROM direct_dates WHERE id=? AND status=?', [d.id, 'pending'])
      if (!cur || cur.refunded || !isExpired(cur, hours)) return
      const ts = now()
      run('UPDATE direct_dates SET status=?, refunded=1, refunded_credits=?, responded_at=?, updated_at=? WHERE id=? AND status=?',
        ['expired', cur.gift_credits, ts, ts, d.id, 'pending'])
      credits.change(cur.from_user, cur.gift_credits, '约见超时·赠礼退还', cur.id)
      changed = true
    })
    if (changed) {
      count++
      riskLog.log(d.from_user, 'direct_date_expire_refund', '约见 ' + d.id + ' 超时自动退还 ' + d.gift_credits + ' 权益值')
      notifications.pushMany([d.from_user, d.to_user], {
        type: 'direct_date_expired', title: '赠礼约见超时关闭',
        body: '对方未在 ' + hours + ' 小时内回应，赠礼 ' + d.gift_credits + ' 权益值已原路退还',
        link: '/arrangements', ref_id: d.id
      })
    }
  }
  return count
}

// 锁约超时视为完成：自动结算赠礼给被约方，幂等
function completeOne(id, source = 'manual') {
  let changed = false
  tx(() => {
    const d = get("SELECT * FROM direct_dates WHERE id=? AND status='locked'", [id])
    if (!d) return
    const ts = now()
    const days = disputeWindowDays()
    const until = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null
    const fee = fees.calcGiftFee(d.gift_credits)
    const net = d.gift_credits - fee
    const r = run(`UPDATE direct_dates SET status='completed', completed_at=?, complete_source=?, dispute_until=?, settled_credits=?, platform_fee_credits=?, updated_at=? WHERE id=? AND status='locked'`,
      [ts, source, until, net, fee, ts, d.id])
    if (r.changes === 0) return
    if (net > 0) credits.change(d.to_user, net, '赠礼约见完成·赠礼结算', d.id)
    fees.ledger({ userId: d.to_user, kind: 'gift_settle', refId: d.id, amount: fee, unit: 'credit', rate: fees.giftSettleRate(), note: '赠礼约见结算抽佣' })
    changed = true
  })
  return changed
}

function expireLocked() {
  const rows = all("SELECT * FROM direct_dates WHERE status='locked'")
  let count = 0
  for (const d of rows) {
    if (!isCompleteOverdue(d)) continue
    if (completeOne(d.id, 'timeout')) {
      count++
      const net = d.gift_credits - fees.calcGiftFee(d.gift_credits)
      riskLog.log(d.from_user, 'direct_date_complete_timeout', '约见 ' + d.id + ' 超过确认时限视为完成，结算 ' + net + ' 权益值给 ' + d.to_user)
      notifications.pushMany([d.from_user, d.to_user], {
        type: 'direct_date_completed', title: '约见已完成·赠礼已结算',
        body: '超过默认确认时限未提出异议，视为约见完成，' + net + ' 权益值已结算给对方',
        link: '/arrangements', ref_id: d.id
      })
    }
  }
  return count
}

function settleAll() {
  let n = 0
  try { n += expirePending() } catch (e) { console.error('[direct-dates] expirePending failed:', e.message) }
  try { n += expireLocked() } catch (e) { console.error('[direct-dates] expireLocked failed:', e.message) }
  return n
}

// 发起赠礼约见：按被约方自定档位预扣权益值，拒绝或超时未回应时原路退还
function create(fromUser, { to_user, tier_index, note } = {}) {
  settleAll()
  if (!to_user || to_user === fromUser.id) throw Object.assign(new Error('约见对象无效'), { status: 400 })
  const target = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [to_user])
  if (!target) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const tiers = profile.getGiftTiers(to_user)
  if (!tiers.length) throw Object.assign(new Error('对方尚未设置约见赠礼门槛'), { status: 400 })
  const idx = Number(tier_index)
  if (!Number.isInteger(idx) || idx < 0 || idx >= tiers.length) throw Object.assign(new Error('赠礼档位无效'), { status: 400 })
  const dup = get("SELECT 1 FROM direct_dates WHERE from_user=? AND to_user=? AND status IN ('pending','locked','disputed')", [fromUser.id, to_user])
  if (dup) throw Object.assign(new Error('已有待回应或进行中的约见请求'), { status: 409 })
  const tier = tiers[idx]
  const id = uid('dd_'), ts = now()
  tx(() => {
    credits.change(fromUser.id, -tier.credits, '赠礼约见·' + tier.name, id)
    run(`INSERT INTO direct_dates(id,from_user,to_user,tier_index,gift_name,gift_credits,note,status,refunded,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [id, fromUser.id, to_user, idx, tier.name, tier.credits, String(note || '').slice(0, 300), 'pending', 0, ts, ts])
  })
  riskLog.log(fromUser.id, 'direct_date_create', '向 ' + to_user + ' 赠礼约见，预扣 ' + tier.credits + ' 权益值 (' + tier.name + ')')
  notifications.push(to_user, {
    type: 'direct_date_incoming', title: '收到赠礼约见',
    body: (fromUser.nickname || '一位相亲者') + ' 以「' + tier.name + '」邀约，可免费查看资料并决定是否同意',
    link: '/arrangements', ref_id: id
  })
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), fromUser.id)
}

function list(userId, { box } = {}) {
  settleAll()
  let sql, params
  if (box === 'incoming') { sql = 'to_user=?'; params = [userId] }
  else if (box === 'outgoing') { sql = 'from_user=?'; params = [userId] }
  else { sql = 'from_user=? OR to_user=?'; params = [userId, userId] }
  const rows = all('SELECT * FROM direct_dates WHERE ' + sql + ' ORDER BY created_at DESC LIMIT 100', params)
  return { items: rows.map(r => decorate(r, userId)), tiers: profile.getGiftTiers(userId) }
}

// 仅被约方可查看约方资料（不扣权益值，白名单不含联系信息）
function peerProfile(viewerId, id) {
  settleAll()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== viewerId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  return { profile: profile.publicProfile(d.from_user, viewerId), request: decorate(d, viewerId) }
}

// 被约方回应：同意→锁约（赠礼冻结待完成确认）；拒绝→事务内自动退还
function respond(toUserId, id, { decision, meeting_at, meeting_place } = {}) {
  if (!['accepted', 'declined'].includes(decision)) throw Object.assign(new Error('回应结论无效'), { status: 400 })
  settleAll()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== toUserId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'pending') throw Object.assign(new Error('该请求已回应或已超时关闭'), { status: 409 })
  const ts = now()
  const due = decision === 'accepted' ? completeDueAt(meeting_at, ts, completeTimeoutHours()) : null
  tx(() => {
    const changed = run(`UPDATE direct_dates SET status=?, meeting_at=?, meeting_place=?, responded_at=?, locked_at=?, complete_due_at=?, updated_at=? WHERE id=? AND status=?`,
      [decision === 'accepted' ? 'locked' : 'declined', String(meeting_at || '').slice(0, 60),
        String(meeting_place || '').slice(0, 120), ts, decision === 'accepted' ? ts : null, due, ts, id, 'pending'])
    if (changed.changes === 0) return
    if (decision === 'declined' && !d.refunded) {
      credits.change(d.from_user, d.gift_credits, '约见被拒·赠礼退还', id)
      run('UPDATE direct_dates SET refunded=1, refunded_credits=? WHERE id=?', [d.gift_credits, id])
      riskLog.log(d.from_user, 'direct_date_decline_refund', '约见 ' + id + ' 被拒，退还 ' + d.gift_credits + ' 权益值')
    }
  })
  if (decision === 'accepted') {
    notifications.push(d.from_user, {
      type: 'direct_date_locked', title: '赠礼约见已同意·赠礼锁约中',
      body: '对方已同意约见，赠礼 ' + d.gift_credits + ' 权益值已锁定；确认约见完成后结算给对方',
      link: '/arrangements', ref_id: id
    })
    notifications.push(d.to_user, {
      type: 'direct_date_locked', title: '赠礼约见已同意·赠礼锁约中',
      body: '赠礼 ' + d.gift_credits + ' 权益值已锁定，约见完成后自动结算给你',
      link: '/arrangements', ref_id: id
    })
  } else {
    notifications.push(d.from_user, {
      type: 'direct_date_declined', title: '赠礼约见被拒',
      body: '对方已拒绝约见，赠礼 ' + d.gift_credits + ' 权益值已原路退还',
      link: '/arrangements', ref_id: id
    })
  }
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), toUserId)
}

// 约方（发起方）确认约见完成：解锁结算赠礼给被约方
function complete(userId, id) {
  settleAll()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.from_user !== userId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'locked') throw Object.assign(new Error('仅锁约中的约见可确认完成'), { status: 409 })
  if (!completeOne(id, 'manual')) throw Object.assign(new Error('该约见已处理'), { status: 409 })
  const net = d.gift_credits - fees.calcGiftFee(d.gift_credits)
  riskLog.log(userId, 'direct_date_complete', '约见 ' + id + ' 由约方确认完成，结算 ' + net + ' 权益值给 ' + d.to_user)
  notifications.pushMany([d.from_user, d.to_user], {
    type: 'direct_date_completed', title: '约见已完成·赠礼已结算',
    body: '约方已确认约见完成，' + net + ' 权益值已结算给被约方',
    link: '/arrangements', ref_id: id
  })
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), userId)
}

// 锁约中双方可调整时间地点，并据此重算完成确认时限
function schedule(userId, id, { meeting_at, meeting_place } = {}) {
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || (d.from_user !== userId && d.to_user !== userId)) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'accepted' && d.status !== 'locked') throw Object.assign(new Error('仅进行中的约见可调整时间地点'), { status: 409 })
  const due = completeDueAt(meeting_at, d.locked_at || now(), completeTimeoutHours())
  run('UPDATE direct_dates SET meeting_at=?, meeting_place=?, complete_due_at=?, updated_at=? WHERE id=?',
    [String(meeting_at || '').slice(0, 60), String(meeting_place || '').slice(0, 120), due, now(), id])
  const peer = d.from_user === userId ? d.to_user : d.from_user
  notifications.push(peer, {
    type: 'direct_date_scheduled', title: '约见安排已更新',
    body: [meeting_at, meeting_place].filter(Boolean).join(' · ') || '双方已更新约见时间地点',
    link: '/arrangements', ref_id: id
  })
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), userId)
}

// 双方发起纠纷申诉：锁约中或完成后 7 天内可申请平台介入，期间冻结结算
function openDispute(userId, id, reason = '') {
  settleAll()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || (d.from_user !== userId && d.to_user !== userId)) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'locked' && d.status !== 'completed') throw Object.assign(new Error('该约见当前不可申请平台介入'), { status: 409 })
  if (d.status === 'completed' && (!(disputeWindowDays() > 0) || !d.dispute_until || d.dispute_until <= now())) {
    throw Object.assign(new Error('已超过完成后平台介入时限'), { status: 409 })
  }
  const did = uid('dp_'), ts = now()
  tx(() => {
    if (get("SELECT 1 FROM direct_date_disputes WHERE direct_date_id=? AND status='open'", [id])) {
      throw Object.assign(new Error('该约见已有平台介入中的纠纷'), { status: 409 })
    }
    const changed = run('UPDATE direct_dates SET status=?, pre_dispute_status=?, updated_at=? WHERE id=? AND status=?',
      ['disputed', d.status, ts, id, d.status])
    if (changed.changes === 0) throw Object.assign(new Error('约见状态已变化，请刷新后重试'), { status: 409 })
    run(`INSERT INTO direct_date_disputes(id,direct_date_id,from_user,reason,status,created_at) VALUES(?,?,?,?,?,?)`,
      [did, id, userId, String(reason || '').slice(0, 500), 'open', ts])
  })
  riskLog.log(userId, 'direct_date_dispute_open', '约见 ' + id + ' 发起平台介入，原因：' + String(reason || '').slice(0, 200))
  const admins = all('SELECT id FROM users WHERE is_admin=1').map(u => u.id)
  notifications.pushMany(admins, {
    type: 'direct_date_dispute_opened', title: '约见纠纷待平台介入',
    body: '约见 ' + id + ' 申诉：' + String(reason || '').slice(0, 120),
    link: '/admin', ref_id: did
  })
  return { dispute: get('SELECT * FROM direct_date_disputes WHERE id=?', [did]), request: decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), userId) }
}

function listDisputes({ status } = {}) {
  const sql = status ? 'SELECT * FROM direct_date_disputes WHERE status=? ORDER BY created_at DESC LIMIT 100' : 'SELECT * FROM direct_date_disputes ORDER BY created_at DESC LIMIT 100'
  const rows = status ? all(sql, [status]) : all(sql)
  return rows.map(r => {
    const d = get('SELECT * FROM direct_dates WHERE id=?', [r.direct_date_id])
    const u = get('SELECT nickname FROM users WHERE id=?', [r.from_user])
    return Object.assign({}, r, {
      decision_label: DECISION_LABELS[r.decision] || r.decision,
      applicant_nickname: (u && u.nickname) || r.from_user,
      gift_credits: d ? d.gift_credits : 0,
      pre_dispute_status: d ? d.pre_dispute_status : '',
      from_user: d ? d.from_user : '',
      to_user: d ? d.to_user : '',
      gift_name: d ? d.gift_name : ''
    })
  })
}

// 平台仲裁：维持结算 / 全额退还约方 / 部分退还约方；事务幂等，写风控日志并通知双方
function resolveDispute(disputeId, { decision, refund_credits, note } = {}, reviewerId) {
  if (!['uphold', 'refund_full', 'refund_partial'].includes(decision)) throw Object.assign(new Error('裁决结论无效'), { status: 400 })
  const dp = get('SELECT * FROM direct_date_disputes WHERE id=?', [disputeId])
  if (!dp) throw Object.assign(new Error('纠纷记录不存在'), { status: 404 })
  if (dp.status !== 'open') throw Object.assign(new Error('该纠纷已裁决'), { status: 409 })
  const d = get('SELECT * FROM direct_dates WHERE id=?', [dp.direct_date_id])
  if (!d || d.status !== 'disputed') throw Object.assign(new Error('约见状态异常，无法裁决'), { status: 409 })
  let refund = 0
  if (decision === 'refund_full') refund = d.gift_credits
  if (decision === 'refund_partial') {
    const v = Math.round(Number(refund_credits))
    if (!Number.isInteger(v) || v <= 0 || v >= d.gift_credits) {
      throw Object.assign(new Error('部分退还金额须大于 0 且小于赠礼总额'), { status: 400 })
    }
    refund = v
  }
  const ts = now()
  tx(() => {
    const changed = run(`UPDATE direct_date_disputes SET status='resolved', decision=?, refund_credits=?, resolver_id=?, resolve_note=?, resolved_at=? WHERE id=? AND status='open'`,
      [decision, refund, reviewerId, String(note || '').slice(0, 300), ts, disputeId])
    if (changed.changes === 0) return
    const pre = d.pre_dispute_status || 'locked'
    let settled = 0, feeFinal = 0
    if (pre === 'completed') {
      // 已结算：按退款比例同步冲正平台抽佣，其余从被约方追回（仲裁专用允许扣至负值，保证账目守恒）
      const fee0 = d.platform_fee_credits || 0
      const feeReturn = fee0 > 0 ? Math.min(fee0, Math.floor(fee0 * refund / d.gift_credits)) : 0
      const peerClawback = refund - feeReturn
      if (peerClawback > 0) credits.change(d.to_user, -peerClawback, '赠礼约见仲裁·追回', d.id, { allowNegative: true })
      if (refund > 0) credits.change(d.from_user, refund, '赠礼约见仲裁·退还', d.id)
      feeFinal = fee0 - feeReturn
      if (feeReturn > 0) fees.ledger({ userId: d.to_user, kind: 'gift_settle', refId: d.id, amount: -feeReturn, unit: 'credit', rate: fees.giftSettleRate(), note: '仲裁按比例冲正抽佣' })
      settled = d.gift_credits - refund - feeFinal
    } else {
      // 锁约中尚未结算：剩余部分先按可配比例抽佣，余下结算给被约方
      const gross = d.gift_credits - refund
      feeFinal = fees.calcGiftFee(gross)
      const net = gross - feeFinal
      if (net > 0) credits.change(d.to_user, net, '赠礼约见仲裁·结算', d.id)
      if (refund > 0) credits.change(d.from_user, refund, '赠礼约见仲裁·退还', d.id)
      fees.ledger({ userId: d.to_user, kind: 'gift_settle', refId: d.id, amount: feeFinal, unit: 'credit', rate: fees.giftSettleRate(), note: '仲裁结算抽佣' })
      settled = net
    }
    const finalStatus = refund === 0 ? 'completed' : 'arbitrated'
    run(`UPDATE direct_dates SET status=?, settled_credits=?, refunded_credits=?, platform_fee_credits=?, refunded=?, completed_at=COALESCE(completed_at,?), dispute_until=NULL, updated_at=? WHERE id=?`,
      [finalStatus, settled, refund, feeFinal, refund > 0 ? 1 : 0, ts, ts, d.id])
  })
  riskLog.log(reviewerId, 'direct_date_dispute_resolve', '纠纷 ' + disputeId + '（约见 ' + d.id + '）裁决 ' + DECISION_LABELS[decision] + '，退还 ' + refund + ' 权益值')
  notifications.pushMany([d.from_user, d.to_user], {
    type: 'direct_date_dispute_resolved', title: '约见纠纷已裁决',
    body: '平台裁决：' + DECISION_LABELS[decision] + (refund > 0 ? ('，退还 ' + refund + ' 权益值') : '') + (note ? ('；' + String(note).slice(0, 100)) : ''),
    link: '/arrangements', ref_id: d.id
  })
  return { dispute: get('SELECT * FROM direct_date_disputes WHERE id=?', [disputeId]), request: decorate(get('SELECT * FROM direct_dates WHERE id=?', [d.id]), reviewerId) }
}

module.exports = {
  create, list, peerProfile, respond, complete, schedule, openDispute, resolveDispute, listDisputes,
  expirePending, expireLocked, settleAll, timeoutHours, completeTimeoutHours, disputeWindowDays, STATUS_LABELS, DECISION_LABELS
}
