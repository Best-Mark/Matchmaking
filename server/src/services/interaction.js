'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, isVipActive } = require('../utils/helpers')
const { isBlockedEither, publicProfile } = require('./profile')
const settings = require('./settings')

const GREET_TEMPLATES = [
  '你好，看了资料觉得挺契合的，方便认识一下吗？',
  '同城又是相近的圈层，想和你聊聊，不着急慢慢来～',
  '你好，认真看了你的介绍，感觉三观很合，冒昧打个招呼。'
]
const GIFTS = [
  { code: 'flower', name: '一束鲜花', points: 10 },
  { code: 'coffee', name: '一杯咖啡', points: 20 }
]
const greetTemplates = () => settings.json('greet_templates', GREET_TEMPLATES)
const gifts = () => settings.json('gifts', GIFTS)

function todayCount(userId) {
  const day = now().slice(0, 10)
  return get('SELECT COUNT(*) AS n FROM greetings WHERE from_user=? AND created_at >= ?', [userId, day + 'T00:00:00']).n
}

function greet(from, { to_user, type = 'text', content, gift_code }) {
  if (!to_user || to_user === from) throw Object.assign(new Error('打招呼对象无效'), { status: 400 })
  if (isBlockedEither(from, to_user)) throw Object.assign(new Error('无法向该用户打招呼'), { status: 403 })
  const target = get('SELECT id FROM users WHERE id=? AND status=?', [to_user, 'active'])
  if (!target) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const vip = isVipActive(get('SELECT * FROM users WHERE id=?', [from]))
  const limit = settings.num('daily_greeting_free', 10)
  if (!vip && todayCount(from) >= limit) {
    throw Object.assign(new Error('今日打招呼次数已用完，开通 VIP 无限打招呼'), { status: 403, code: 'GREET_LIMIT' })
  }
  const dedupHours = settings.num('greeting_dedup_hours', 1)
  let text = String(content || '').slice(0, 200)
  if (type === 'gift') {
    const g = gifts().find(x => x.code === gift_code)
    if (!g) throw Object.assign(new Error('礼物不存在'), { status: 400 })
    text = text || ('赠送了 ' + g.name)
  } else {
    const tpl = greetTemplates()
    text = text || (tpl[0] || '')
  }
  const dup = get('SELECT id FROM greetings WHERE from_user=? AND to_user=? AND created_at >= ?',
    [from, to_user, new Date(Date.now() - dedupHours * 3600000).toISOString()])
  if (dup) throw Object.assign(new Error(dedupHours + ' 小时内已打过招呼，请耐心等待对方回复'), { status: 409 })
  const id = uid('g_')
  tx(() => {
    run('INSERT INTO greetings(id,from_user,to_user,type,content,gift_code,status,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [id, from, to_user, type, text, type === 'gift' ? gift_code : '', 'pending', now()])
    if (type === 'gift') {
      const g = gifts().find(x => x.code === gift_code)
      const u = get('SELECT points FROM users WHERE id=?', [from])
      if (u.points >= g.points) {
        run('UPDATE users SET points=points-? WHERE id=?', [g.points, from])
        run('INSERT INTO point_logs(id,user_id,delta,reason,created_at) VALUES(?,?,?,?,?)',
          [uid('p_'), from, -g.points, '赠送礼物 ' + g.name, now()])
      }
    }
  })
  return { id, status: 'pending', remaining: vip ? -1 : Math.max(0, limit - todayCount(from)) }
}

function myGreetings(userId, dir = 'in') {
  const col = dir === 'out' ? 'from_user' : 'to_user'
  const other = dir === 'out' ? 'to_user' : 'from_user'
  return all(`SELECT * FROM greetings WHERE ${col}=? ORDER BY created_at DESC LIMIT 50`, [userId])
    .map(g => Object.assign(g, { peer: publicProfile(g[other], userId) }))
}

function respondGreeting(userId, id, decision) {
  if (!['accepted', 'declined'].includes(decision)) throw Object.assign(new Error('操作无效'), { status: 400 })
  const g = get('SELECT * FROM greetings WHERE id=? AND to_user=?', [id, userId])
  if (!g) throw Object.assign(new Error('招呼不存在'), { status: 404 })
  tx(() => {
    run('UPDATE greetings SET status=? WHERE id=?', [decision, id])
    if (decision === 'accepted') {
      run('INSERT OR IGNORE INTO likes(from_user,to_user,created_at) VALUES(?,?,?)', [userId, g.from_user, now()])
      ensureConversation(userId, g.from_user)
    }
  })
  return get('SELECT * FROM greetings WHERE id=?', [id])
}

function toggleLike(userId, toUser) {
  if (userId === toUser) throw Object.assign(new Error('不能喜欢自己'), { status: 400 })
  const exists = get('SELECT 1 FROM likes WHERE from_user=? AND to_user=?', [userId, toUser])
  if (exists) {
    run('DELETE FROM likes WHERE from_user=? AND to_user=?', [userId, toUser])
    return { liked: false, mutual: false }
  }
  tx(() => {
    run('INSERT INTO likes(from_user,to_user,created_at) VALUES(?,?,?)', [userId, toUser, now()])
    if (get('SELECT 1 FROM likes WHERE from_user=? AND to_user=?', [toUser, userId])) {
      ensureConversation(userId, toUser)
    }
  })
  return { liked: true, mutual: !!get('SELECT 1 FROM likes WHERE from_user=? AND to_user=?', [toUser, userId]) }
}

function ensureConversation(a, b) {
  const [user_a, user_b] = [a, b].sort()
  let c = get('SELECT * FROM conversations WHERE user_a=? AND user_b=?', [user_a, user_b])
  if (!c) {
    const ts = now()
    run('INSERT INTO conversations(id,user_a,user_b,created_at,updated_at) VALUES(?,?,?,?,?)', [uid('c_'), user_a, user_b, ts, ts])
    c = get('SELECT * FROM conversations WHERE user_a=? AND user_b=?', [user_a, user_b])
  }
  return c
}

// 双向奔赴后方可无限畅聊；VIP 可直接发起对话
function canChat(a, b) {
  if (isVipActive(get('SELECT * FROM users WHERE id=?', [a]))) return true
  if (get('SELECT 1 FROM likes WHERE from_user=? AND to_user=?', [a, b]) &&
      get('SELECT 1 FROM likes WHERE from_user=? AND to_user=?', [b, a])) return true
  return !!get('SELECT 1 FROM greetings WHERE ((from_user=? AND to_user=?) OR (from_user=? AND to_user=?)) AND status=?',
    [a, b, b, a, 'accepted'])
}

function sendMessage(from, { conv_id, to_user, content }) {
  const text = String(content || '').trim().slice(0, settings.num('message_max_len', 500))
  if (!text) throw Object.assign(new Error('消息不能为空'), { status: 400 })
  let c = conv_id ? get('SELECT * FROM conversations WHERE id=?', [conv_id]) : null
  if (c) {
    if (c.user_a !== from && c.user_b !== from) throw Object.assign(new Error('无权访问该会话'), { status: 403 })
  } else {
    if (!to_user) throw Object.assign(new Error('缺少会话或收件人'), { status: 400 })
    if (!canChat(from, to_user)) throw Object.assign(new Error('需双向奔赴或开通 VIP 后畅聊'), { status: 403, code: 'CHAT_LOCKED' })
    if (isBlockedEither(from, to_user)) throw Object.assign(new Error('无法发送消息'), { status: 403 })
    c = ensureConversation(from, to_user)
  }
  const peer = c.user_a === from ? c.user_b : c.user_a
  if (isBlockedEither(from, peer)) throw Object.assign(new Error('无法发送消息'), { status: 403 })
  const id = uid('m_'), ts = now()
  tx(() => {
    run('INSERT INTO messages(id,conv_id,sender_id,content,type,created_at) VALUES(?,?,?,?,?,?)', [id, c.id, from, text, 'text', ts])
    run('UPDATE conversations SET updated_at=? WHERE id=?', [ts, c.id])
  })
  return { id, conv_id: c.id, created_at: ts }
}

function myConversations(userId) {
  const rows = all('SELECT * FROM conversations WHERE user_a=? OR user_b=? ORDER BY updated_at DESC LIMIT 50', [userId, userId])
  return rows.map(c => {
    const peerId = c.user_a === userId ? c.user_b : c.user_a
    const last = get('SELECT content, sender_id, created_at FROM messages WHERE conv_id=? ORDER BY created_at DESC LIMIT 1', [c.id])
    return { id: c.id, peer: publicProfile(peerId, userId), last, updated_at: c.updated_at }
  })
}

function messages(userId, convId, after = '') {
  const c = get('SELECT * FROM conversations WHERE id=?', [convId])
  if (!c || (c.user_a !== userId && c.user_b !== userId)) throw Object.assign(new Error('无权访问该会话'), { status: 403 })
  const rows = all('SELECT * FROM messages WHERE conv_id=? AND created_at > ? ORDER BY created_at ASC LIMIT 200', [convId, after || ''])
  for (const m of rows) {
    if (m.sender_id !== userId && !m.read_at) run('UPDATE messages SET read_at=? WHERE id=?', [now(), m.id])
  }
  return rows
}

module.exports = { greetTemplates, gifts, todayCount, greet, myGreetings, respondGreeting, toggleLike, ensureConversation, canChat, sendMessage, myConversations, messages }
