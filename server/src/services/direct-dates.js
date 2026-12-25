'use strict'
// 相亲者直接赠礼约见：被约方自定最多三档赠礼门槛，被约方可看约方资料并同意/拒绝，拒绝自动退还赠礼
const { get, all, run, tx } = require('../db')
const { now, uid } = require('../utils/helpers')
const credits = require('./credits')
const profile = require('./profile')

const STATUS_LABELS = { pending: '待对方回应', accepted: '已同意', declined: '已拒绝', cancelled: '已取消' }

function decorate(r, viewerId) {
  const peerId = viewerId === r.from_user ? r.to_user : r.from_user
  const peer = get('SELECT nickname,avatar FROM users WHERE id=?', [peerId])
  return Object.assign({}, r, {
    status_label: STATUS_LABELS[r.status] || r.status,
    direction: viewerId === r.from_user ? 'outgoing' : 'incoming',
    peer: peer || null
  })
}

// 发起赠礼约见：按被约方自定档位预扣权益值，拒绝时原路退还
function create(fromUser, { to_user, tier_index, note } = {}) {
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
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), fromUser.id)
}

function list(userId, { box } = {}) {
  let sql, params
  if (box === 'incoming') { sql = 'to_user=?'; params = [userId] }
  else if (box === 'outgoing') { sql = 'from_user=?'; params = [userId] }
  else { sql = 'from_user=? OR to_user=?'; params = [userId, userId] }
  const rows = all('SELECT * FROM direct_dates WHERE ' + sql + ' ORDER BY created_at DESC LIMIT 100', params)
  return { items: rows.map(r => decorate(r, userId)), tiers: profile.getGiftTiers(userId) }
}

// 仅被约方可查看约方资料（不扣权益值，白名单不含联系信息）
function peerProfile(viewerId, id) {
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== viewerId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  return { profile: profile.publicProfile(d.from_user, viewerId), request: decorate(d, viewerId) }
}

// 被约方回应：同意则约见成立；拒绝则事务内自动退还约见赠礼（幂等防重复退）
function respond(toUserId, id, { decision, meeting_at, meeting_place } = {}) {
  if (!['accepted', 'declined'].includes(decision)) throw Object.assign(new Error('回应结论无效'), { status: 400 })
  const d = get('SELECT * FROM direct_dates WHERE id=?', [id])
  if (!d || d.to_user !== toUserId) throw Object.assign(new Error('约见请求不存在'), { status: 404 })
  if (d.status !== 'pending') throw Object.assign(new Error('该请求已回应'), { status: 409 })
  const ts = now()
  tx(() => {
    const changed = run('UPDATE direct_dates SET status=?, meeting_at=?, meeting_place=?, responded_at=?, updated_at=? WHERE id=? AND status=?',
      [decision, String(meeting_at || '').slice(0, 60), String(meeting_place || '').slice(0, 120), ts, ts, id, 'pending'])
    if (changed.changes === 0) return
    if (decision === 'declined' && !d.refunded) {
      credits.change(d.from_user, d.gift_credits, '约见被拒·赠礼退还', id)
      run('UPDATE direct_dates SET refunded=1 WHERE id=?', [id])
    }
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
  return decorate(get('SELECT * FROM direct_dates WHERE id=?', [id]), userId)
}

module.exports = { create, list, peerProfile, respond, schedule, STATUS_LABELS }
