'use strict'
// 全局通知中心：事件触达、未读计数、分类筛选与重要互动优先排序；按 (user_id,type,ref_id) 幂等去重
const { get, all, run } = require('../db')
const { now, uid } = require('../utils/helpers')

// 四类通知唯一真相源：新增类型必须归入其中一类，缺省回落 system，老消息零迁移自动归类
const CATEGORIES = {
  interaction: '互动消息',
  arrangement: '约见服务',
  finance: '账务与订单',
  system: '系统通知'
}
const CATEGORY_ORDER = ['interaction', 'arrangement', 'finance', 'system']

const TYPES = {
  gift_received: '收到礼物打赏',
  gift_level_reached: '礼物递进权益已解锁',
  interest_received: '收到中意',
  activity_mutual: '线下活动心动互选成功',
  direct_date_incoming: '收到直接约见申请',
  direct_date_matchmaker_tip: '会员预约面约见',
  direct_date_accepted: '直接约见已同意',
  direct_date_declined: '直接约见申请被拒',
  direct_date_expired: '直接约见申请超时关闭',
  direct_date_scheduled: '约见时间地点已更新',
  direct_date_locked: '约见已同意·锁约中',
  direct_date_completed: '约见已完成',
  direct_date_dispute_opened: '约见纠纷待平台介入',
  direct_date_dispute_resolved: '约见纠纷已裁决',
  arrangement_created: '红娘面约见已发起',
  arrangement_progress: '红娘面约见进度更新',
  arrangement_confirmed: '红娘面约见已确认',
  arrangement_scheduled: '红娘面约见已排期',
  arrangement_declined: '红娘面约见已婉拒或取消',
  arrangement_met: '红娘面约见已完成',
  arrangement_auto_closed: '红娘面约见超时关闭',
  arrangement_auto_met: '红娘面约见已自动结单',
  withdrawal_reviewed: '提现审核结果',
  withdrawal_paid: '提现已打款',
  order_activated: '订单已生效',
  verification_reviewed: '认证审核结果',
  credential_verified: '结业编号核验结果',
  verify_expiring: '认证即将到期',
  verify_expired: '认证已到期·请更新材料',
  verify_blocked: '认证过期·相关能力已暂停',
  personality_new_theme: '新性格测试主题上线'
}

const TYPE_CATEGORY = {
  gift_received: 'interaction', gift_level_reached: 'interaction',
  interest_received: 'interaction', activity_mutual: 'interaction',
  direct_date_incoming: 'arrangement', direct_date_matchmaker_tip: 'arrangement',
  direct_date_accepted: 'arrangement', direct_date_declined: 'arrangement',
  direct_date_expired: 'arrangement', direct_date_scheduled: 'arrangement',
  direct_date_locked: 'arrangement', direct_date_completed: 'arrangement',
  direct_date_dispute_opened: 'arrangement', direct_date_dispute_resolved: 'arrangement',
  arrangement_created: 'arrangement', arrangement_progress: 'arrangement',
  arrangement_confirmed: 'arrangement', arrangement_scheduled: 'arrangement',
  arrangement_declined: 'arrangement', arrangement_met: 'arrangement',
  arrangement_auto_closed: 'arrangement', arrangement_auto_met: 'arrangement',
  withdrawal_reviewed: 'finance', withdrawal_paid: 'finance', order_activated: 'finance',
  verification_reviewed: 'system', credential_verified: 'system',
  verify_expiring: 'system', verify_expired: 'system', verify_blocked: 'system',
  personality_new_theme: 'system'
}

// 需要用户处理或最关心的互动优先露出；其余未读次之，已读沉底
const IMPORTANT_TYPES = [
  'interest_received', 'direct_date_incoming', 'activity_mutual',
  'gift_received', 'direct_date_dispute_opened', 'arrangement_declined',
  'verify_expired', 'verify_blocked'
]

function categoryOf(type) { return TYPE_CATEGORY[type] || 'system' }
function priorityOf(r) {
  if (r.read_at) return 3
  return IMPORTANT_TYPES.includes(r.type) ? 0 : 1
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

// 分类未读分布：所有分类恒定返回，便于前端直接渲染角标（0 不显示）
function breakdown(userId) {
  const rows = all('SELECT type, COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL GROUP BY type', [userId])
  const by_category = {}
  for (const k of CATEGORY_ORDER) by_category[k] = 0
  let total = 0
  for (const r of rows) {
    const c = categoryOf(r.type)
    by_category[c] = (by_category[c] || 0) + Number(r.n || 0)
    total += Number(r.n || 0)
  }
  return { unread_count: total, by_category }
}

function list(userId, { unread = false, category = '' } = {}) {
  const cat = CATEGORIES[category] ? category : ''
  const types = cat ? Object.keys(TYPES).filter(t => categoryOf(t) === cat) : Object.keys(TYPES)
  const inClause = types.map(() => '?').join(',')
  const sql = `SELECT * FROM notifications WHERE user_id=? AND type IN (${inClause})`
    + (unread ? ' AND read_at IS NULL' : '')
    + ' ORDER BY created_at DESC LIMIT 100'
  const items = all(sql, [userId, ...types]).map(r => Object.assign({}, r, {
    type_label: TYPES[r.type] || r.type,
    category: categoryOf(r.type),
    category_label: CATEGORIES[categoryOf(r.type)],
    important: !r.read_at && IMPORTANT_TYPES.includes(r.type),
    read: !!r.read_at
  })).sort((a, b) => (priorityOf(a) - priorityOf(b)) || String(b.created_at || '').localeCompare(String(a.created_at || '')))
  return Object.assign({ items }, breakdown(userId))
}

function unreadCount(userId) {
  return get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL', [userId]).n
}

function markRead(userId, id) {
  if (!id) return Object.assign({ ok: false }, breakdown(userId))
  const r = run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL', [now(), id, userId])
  return Object.assign({ ok: r.changes > 0 }, breakdown(userId))
}

function markAllRead(userId) {
  const r = run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', [now(), userId])
  return Object.assign({ ok: true, changed: r.changes }, breakdown(userId))
}

module.exports = { CATEGORIES, CATEGORY_ORDER, TYPES, TYPE_CATEGORY, categoryOf, push, pushMany, list, breakdown, unreadCount, markRead, markAllRead }
