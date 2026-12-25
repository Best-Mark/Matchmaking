'use strict'
// 全局通知中心：事件触达、未读计数、已读标记；按 (user_id,type,ref_id) 幂等去重
const { get, all, run } = require('../db')
const { now, uid } = require('../utils/helpers')

const TYPES = {
  direct_date_incoming: '收到赠礼约见',
  direct_date_accepted: '赠礼约见已同意',
  direct_date_declined: '赠礼约见被拒·赠礼已退还',
  direct_date_expired: '赠礼约见超时关闭·赠礼已退还',
  direct_date_scheduled: '约见时间地点已更新',
  direct_date_locked: '赠礼约见已同意·赠礼锁约中',
  direct_date_completed: '约见已完成·赠礼已结算',
  direct_date_dispute_opened: '约见纠纷待平台介入',
  direct_date_dispute_resolved: '约见纠纷已裁决',
  interest_received: '收到中意',
  arrangement_confirmed: '红娘面约见已确认',
  arrangement_scheduled: '红娘面约见已排期',
  verification_reviewed: '认证审核结果',
  withdrawal_reviewed: '提现审核结果',
  withdrawal_paid: '提现已打款',
  order_activated: '订单已生效'
}

function push(userId, { type, title, body = '', link = '/arrangements', ref_id = '' } = {}) {
  if (!userId || !TYPES[type]) return false
  try {
    const r = run(`INSERT OR IGNORE INTO notifications(id,user_id,type,title,body,link,ref_id,created_at)
                   VALUES(?,?,?,?,?,?,?,?)`,
      [uid('nt_'), userId, type, String(title || TYPES[type]).slice(0, 80),
        String(body || '').slice(0, 300), String(link || '').slice(0, 200), String(ref_id || '').slice(0, 100), now()])
    return r.changes > 0
  } catch (e) {
    // 通知辅助链路失败不阻断主流程，但必须显式留痕，禁止静默吞错
    console.error('[notifications] push failed', type, userId, e.message)
    return false
  }
}

function pushMany(userIds, payload) {
  const ids = [...new Set((userIds || []).filter(Boolean))]
  let n = 0
  for (const id of ids) if (push(id, payload)) n++
  return n
}

function list(userId, { unread = false } = {}) {
  const sql = unread
    ? 'SELECT * FROM notifications WHERE user_id=? AND read_at IS NULL ORDER BY created_at DESC LIMIT 100'
    : 'SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100'
  const items = all(sql, [userId]).map(r => Object.assign({}, r, { type_label: TYPES[r.type] || r.type, read: !!r.read_at }))
  return { items, unread_count: unreadCount(userId) }
}

function unreadCount(userId) {
  return get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL', [userId]).n
}

function markRead(userId, id) {
  if (!id) return { ok: false }
  const r = run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL', [now(), id, userId])
  return { ok: r.changes > 0, unread_count: unreadCount(userId) }
}

function markAllRead(userId) {
  const r = run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', [now(), userId])
  return { ok: true, changed: r.changes, unread_count: 0 }
}

module.exports = { TYPES, push, pushMany, list, unreadCount, markRead, markAllRead }
