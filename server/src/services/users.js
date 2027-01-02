'use strict'
const { get, all, run, tx } = require('../db')
const { hashPassword, verifyPassword, signToken } = require('../utils/auth')
const { now, uid, isVipActive, vipLevel } = require('../utils/helpers')
const settings = require('./settings')
const commissions = require('./commissions')

const PHONE_RE = /^1[3-9]\d{9}$/

// 业务角色仅 seeker(相亲者) / matchmaker(红娘)；is_admin 是平台运维权限标志
function publicUser(u) {
  if (!u) return null
  return {
    id: u.id, nickname: u.nickname, avatar: u.avatar, role: u.role,
    is_admin: !!u.is_admin,
    agent_matchmaker_id: u.agent_matchmaker_id || null,
    vip_level: vipLevel(u), vip_expires_at: u.vip_expires_at,
    points: u.points, credit_balance: Number(u.credit_balance) || 0,
    invite_code: u.invite_code,
    can_distribute: u.role === 'matchmaker' || !!settings.flag('seeker_distribution_enabled'),
    created_at: u.created_at
  }
}

function ensureCrm(userId) {
  run('INSERT OR IGNORE INTO crm_profiles(user_id,stage,internal_tags,note,updated_at) VALUES(?,?,?,?,?)',
    [userId, 'registered', '[]', '', now()])
}

function ensureProfile(userId) {
  run('INSERT OR IGNORE INTO profiles(user_id,updated_at) VALUES(?,?)', [userId, now()])
}

function register({ phone, password, nickname, wx_openid, wx_nickname, wx_avatar, agent_code, inviter_code }) {
  if (!phone || !PHONE_RE.test(String(phone))) throw Object.assign(new Error('请输入正确手机号'), { status: 400 })
  if (password !== undefined && String(password).length < 6) throw Object.assign(new Error('密码至少 6 位'), { status: 400 })
  if (!String(agent_code || '').trim()) throw Object.assign(new Error('注册需填写邀请你的红娘码'), { status: 400 })
  const cleanAgentCode = String(agent_code).trim().toUpperCase().replace(/\s+/g, '')
  const agent = get("SELECT id FROM users WHERE invite_code=? AND role='matchmaker' AND status='active'", [cleanAgentCode])
  if (!agent) throw Object.assign(new Error('红娘邀请码无效'), { status: 400 })
  if (get('SELECT id FROM users WHERE phone=?', [phone])) throw Object.assign(new Error('该手机号已注册'), { status: 409 })
  const distributorId = commissions.resolveDistributor('', inviter_code)
  const ts = now()
  const id = uid('u_')
  tx(() => {
    run(`INSERT INTO users(id,phone,password_hash,wx_openid,wx_nickname,wx_avatar,role,status,nickname,avatar,invite_code,invited_by,agent_matchmaker_id,distributor_id,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      id, String(phone), password ? hashPassword(password) : null,
      wx_openid || null, wx_nickname || '', wx_avatar || '',
      'seeker', 'active', String(nickname || '').slice(0, 30) || String(wx_nickname || '').slice(0, 30) || '新会员',
      wx_avatar || '', commissions.genSeekerCode(), agent.id, agent.id, distributorId, ts, ts
    ])
    ensureProfile(id)
    ensureCrm(id)
    run('UPDATE crm_profiles SET matchmaker_id=?, updated_at=? WHERE user_id=?', [agent.id, ts, id])
  })
  return { token: signToken({ uid: id }), user: publicUser(get('SELECT * FROM users WHERE id=?', [id])) }
}

function login({ phone, password, wx_openid, wx_nickname, wx_avatar }) {
  let u = null
  if (wx_openid) {
    u = get('SELECT * FROM users WHERE wx_openid=?', [wx_openid])
    if (!u && phone && PHONE_RE.test(String(phone))) {
      u = get('SELECT * FROM users WHERE phone=?', [phone])
      if (u) run('UPDATE users SET wx_openid=?, wx_nickname=?, wx_avatar=?, updated_at=? WHERE id=?',
        [wx_openid, wx_nickname || '', wx_avatar || '', now(), u.id])
    }
    if (!u) throw Object.assign(new Error('微信账号未绑定手机号，请使用手机号注册'), { status: 400 })
  } else {
    if (!phone || !PHONE_RE.test(String(phone))) throw Object.assign(new Error('请输入正确手机号'), { status: 400 })
    u = get('SELECT * FROM users WHERE phone=?', [phone])
    if (!u) throw Object.assign(new Error('账号不存在，请先注册'), { status: 404 })
    if (!verifyPassword(password || '', u.password_hash || '')) throw Object.assign(new Error('密码错误'), { status: 401 })
  }
  if (u.status !== 'active') throw Object.assign(new Error('账号已被限制'), { status: 403 })
  run('UPDATE users SET last_login_at=? WHERE id=?', [now(), u.id])
  return { token: signToken({ uid: u.id }), user: publicUser(get('SELECT * FROM users WHERE id=?', [u.id])) }
}

function getAccount(userId) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) return null
  return Object.assign(publicUser(u), {
    phone: u.phone, wx_nickname: u.wx_nickname, wx_avatar: u.wx_avatar,
    invited_by: u.invited_by, last_login_at: u.last_login_at,
    agent: commissions.myAgent(userId),
    matchmaker_fee_cents: settings.num('matchmaker_fee_cents', 19900)
  })
}

function updateAccount(userId, { nickname, avatar }) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const nn = nickname !== undefined ? String(nickname).slice(0, 30) : u.nickname
  const av = avatar !== undefined ? String(avatar).slice(0, 500) : u.avatar
  run('UPDATE users SET nickname=?, avatar=?, updated_at=? WHERE id=?', [nn, av, now(), userId])
  return publicUser(get('SELECT * FROM users WHERE id=?', [userId]))
}

function addPoints(userId, delta, reason) {
  const d = Number(delta) || 0
  if (!d) return
  tx(() => {
    run('UPDATE users SET points = MAX(0, points + ?), updated_at=? WHERE id=?', [d, now(), userId])
    run('INSERT INTO point_logs(id,user_id,delta,reason,created_at) VALUES(?,?,?,?,?)', [uid('p_'), userId, d, reason, now()])
  })
}

function pointLogs(userId) {
  return all('SELECT * FROM point_logs WHERE user_id=? ORDER BY created_at DESC LIMIT 50', [userId])
}

function signin(userId) {
  const today = now().slice(0, 10)
  const got = get("SELECT id FROM point_logs WHERE user_id=? AND reason LIKE ? AND created_at >= ?", [userId, '每日签到%', today + 'T00:00:00'])
  if (got) return { done: true, points: get('SELECT points FROM users WHERE id=?', [userId]).points }
  const p = settings.num('point_signin', 5)
  addPoints(userId, p, '每日签到')
  return { done: false, added: p, points: get('SELECT points FROM users WHERE id=?', [userId]).points }
}

function inviteCode(userId) {
  const u = get('SELECT invite_code FROM users WHERE id=?', [userId])
  return u ? u.invite_code : ''
}

module.exports = { publicUser, ensureCrm, ensureProfile, register, login, getAccount, updateAccount, addPoints, pointLogs, signin, inviteCode, isVipActive, vipLevel }
