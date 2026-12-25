'use strict'
// 相亲者直接赠礼约见：被约方自定最多三档赠礼门槛，被约方可看约方资料并同意/拒绝，拒绝或超时自动退还赠礼
const { get, all, run, tx } = require('../db')
const { now, uid } = require('../utils/helpers')
const credits = require('./credits')
const profile = require('./profile')
const settings = require('./settings')
const notifications = require('./notifications')
const riskLog = require('./risk-log')

const STATUS_LABELS = { pending: '待对方回应', accepted: '已同意', declined: '已拒绝', expired: '已超时关闭', cancelled: '已取消' }

function decorate(r, viewerId) {
  const peerId = viewerId === r.from_user ? r.to_user : r.from_user
  const peer = get('SELECT nickname,avatar FROM users WHERE id=?', [peerId])
  return Object.assign({}, r, {
    status_label: STATUS_LABELS[r.status] || r.status,
    direction: viewerId === r.from_user ? 'outgoing' : 'incoming',
    peer: peer || null
  })
}

function timeoutHours() {
  return settings.num('direct_date_timeout_hours', 48)
}

function isExpired(d, hours) {
  if (!d || d.status !== 'pending' || !(hours > 0)) return false
  const created = Date.parse(d.created_at)
  return Number.isFinite(created) && created <= Date.now() - hours * 3600 * 1000
}

// 超时兜底：惰性读取 / 启动自愈扫描 / 定时器三处调用，幂等关闭并退还赠礼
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
      run('UPDATE direct_dates SET status=?, refunded=1, responded_at=?, updated_at=? WHERE id=? AND status=?',
        ['expired', ts, ts, d.id, 'pending'])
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

// 发起赠礼约见：按被约方自定档位预扣权益值，拒绝或超时时原路退还
function create(fromUser, { to_user, tier_index, note } = {}) {
  expirePending()
  if (!to_user || to_user === fromUser.id) throw Object.assign(new Error('约见对象无效'), { status: 400 })
  const target = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [to_user])
  if (!target) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const tiers = profile.getGiftTiers(to_user)
  if (!tiers.length) throw Object.assign(new Error('对方尚未设置约见赠礼门槛'), { status: 400 })
  const idx = Number(tier_index)
  if (!Number.isInteger(idx) || idx < 0 || idx >= tiers.length) throw Object.assign(new Error('赠礼档位无效'), { status: 400 })
  const dup = get("SELECT 1 FROM direct_dates WHERE from_user=? AND to_user=? AND status='pending'", [fromUser.id, to_user])
  if (dup) throw Object.assign(new Error('已有待对方回应的约见请求'), { status: 409 })
  const tier = tiers[idx]
  const id = uid('dd_'), ts = now()
  tx(() => {
    const balance = credits.change(fromUser.id, -tier.credits, '赠礼约见·' + tier.name, id)
    run(`INSERT INTO direct_dates(id,from_user,to_user,tier_index,gift_name,gift_credits,note,status,refunded,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [id, fromUser.id, to_user, idx, tier.name, tier.credits, String(note || '').slice(0, 300), 'pending', 0, ts, ts])
    return balance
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
  expirePending()
  let sql, params
  if (box === 'incoming') { sql = 'to_user=?'; params = [userId] }
  else if (box === 'outgoing') { sql = 'from_user=?'; params = [userId] }
  else { sql = 'from_user=? OR to_user=?'; params = [userId, userId] }
  const rows = all('SELECT * FROM direct_dates WHERE ' + sql + ' ORDER BY created_at DESC LIMIT 100', params)
  return { items: rows.map(r => decorate(r, userId)), tiers: profile.getGiftTiers(userId) }
}

// 仅被约方可查看约方资料（不扣权益值，白名单不含联系信息）
function peerProfile(viewerId, id) {
  expirePending()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== viewerId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  return { profile: profile.publicProfile(d.from_user, viewerId), request: decorate(d, viewerId) }
}

// 被约方回应：同意则约见成立；拒绝则事务内自动退还约见赠礼（幂等防重复退）
function respond(toUserId, id, { decision, meeting_at, meeting_place } = {}) {
  if (!['accepted', 'declined'].includes(decision)) throw Object.assign(new Error('回应结论无效'), { status: 400 })
  expirePending()
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== toUserId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'pending') throw Object.assign(new Error('该请求已回应或已超时关闭'), { status: 409 })
  const ts = now()
  tx(() => {
    const changed = run('UPDATE direct_dates SET status=?, meeting_at=?, meeting_place=?, responded_at=?, updated_at=? WHERE id=? AND status=?',
      [decision, String(meeting_at || '').slice(0, 60), String(meeting_place || '').slice(0, 120), ts, ts, id, 'pending'])
    if (changed.changes === 0) return
    if (decision === 'declined' && !d.refunded) {
      credits.change(d.from_user, d.gift_credits, '约见被拒·赠礼退还', id)
      run('UPDATE direct_dates SET refunded=1 WHERE id=?', [id])
      riskLog.log(d.from_user, 'direct_date_decline_refund', '约见 ' + id + ' 被拒，退还 ' + d.gift_credits + ' 权益值')
    }
  })
  notifications.push(d.from_user, {
    type: decision === 'accepted' ? 'direct_date_accepted' : 'direct_date_declined',
    title: decision === 'accepted' ? '赠礼约见已同意' : '赠礼约见被拒',
    body: decision === 'accepted' ? '对方已同意约见，可排定时间地点' : ('对方已拒绝约见，赠礼 ' + d.gift_credits + ' 权益值已原路退还'),
    link: '/arrangements', ref_id: id
  })
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), toUserId)
}

// 同意后双方可调整时间地点
function schedule(userId, id, { meeting_at, meeting_place } = {}) {
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || (d.from_user !== userId && d.to_user !== userId)) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'accepted') throw Object.assign(new Error('仅已同意的约见可排定时间地点'), { status: 409 })
  run('UPDATE direct_dates SET meeting_at=?, meeting_place=?, updated_at=? WHERE id=?',
    [String(meeting_at || '').slice(0, 60), String(meeting_place || '').slice(0, 120), now(), id])
  const peer = d.from_user === userId ? d.to_user : d.from_user
  notifications.push(peer, {
    type: 'direct_date_scheduled', title: '约见安排已更新',
    body: [meeting_at, meeting_place].filter(Boolean).join(' · ') || '双方已更新约见时间地点',
    link: '/arrangements', ref_id: id
  })
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), userId)
}

module.exports = { create, list, peerProfile, respond, schedule, expirePending, timeoutHours, STATUS_LABELS }
