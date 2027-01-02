'use strict'
const crypto = require('crypto')
const config = require('../config')

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex')
  return salt + ':' + crypto.scryptSync(String(password), salt, 32).toString('hex')
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false
  const [salt] = stored.split(':')
  const a = Buffer.from(hashPassword(password, salt), 'utf8')
  const b = Buffer.from(stored, 'utf8')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(Object.assign({}, payload, {
    exp: Math.floor(Date.now() / 1000) + config.TOKEN_TTL
  }))).toString('base64url')
  const sig = crypto.createHmac('sha256', config.TOKEN_SECRET).update(body).digest('base64url')
  return body + '.' + sig
}

function parseToken(token) {
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const expect = crypto.createHmac('sha256', config.TOKEN_SECRET).update(parts[0]).digest('base64url')
  const a = Buffer.from(parts[1]), b = Buffer.from(expect)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    if (data.exp && data.exp < Math.floor(Date.now() / 1000)) return null
    return data
  } catch (e) { return null }
}

function userFromReq(req) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || '')
  const data = parseToken(token)
  if (!data || !data.uid || data.kind === 'institution') return null
  const db = require('../db')
  return db.get('SELECT * FROM users WHERE id = ? AND status = ?', [data.uid, 'active']) || null
}

// 机构管理员令牌独立命名空间（kind=institution，无 uid），绝不混入相亲者/红娘/后台鉴权
function institutionFromReq(req) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || '')
  const data = parseToken(token)
  if (!data || data.kind !== 'institution' || !data.org_id) return null
  const db = require('../db')
  return db.get(`SELECT a.*, i.name AS institution_name, i.prefix, i.enabled AS institution_enabled
    FROM institution_admins a JOIN matchmaker_institutions i ON i.id=a.institution_id
    WHERE a.id=? AND a.status='active'`, [data.org_id]) || null
}

function institutionRequired(req, res, next) {
  const hadToken = !!((req.headers.authorization || '').startsWith('Bearer ') || req.query.token)
  const org = institutionFromReq(req)
  if (!org) return res.status(401).json({ error: hadToken ? '机构登录已过期，请重新登录' : '请先以培训机构账号登录', code: hadToken ? 'TOKEN_EXPIRED' : 'LOGIN_REQUIRED' })
  if (!org.institution_enabled) return res.status(403).json({ error: '所属培训机构已停用' })
  req.org = org
  next()
}

// 软鉴权：有 token 就用、没有不踢人（适用于匿名也会触发的辅助接口）
function optionalAuth(req, res, next) {
  req.user = userFromReq(req)
  next()
}

function authRequired(req, res, next) {
  // 带令牌但令牌失效（过期/篡改/账号停用）与纯匿名区分开，前端只在前一种情况清会话
  const hadToken = !!((req.headers.authorization || '').startsWith('Bearer ') || req.query.token)
  const code = hadToken ? 'TOKEN_EXPIRED' : 'LOGIN_REQUIRED'
  if (req.headers['x-silent-auth']) {
    const u = userFromReq(req)
    if (!u) return res.status(401).json({ error: '请先登录', code, silent: true })
    req.user = u
    return next()
  }
  const u = userFromReq(req)
  if (!u) return res.status(401).json({ error: hadToken ? '登录已过期，请重新登录' : '请先登录', code })
  req.user = u
  next()
}

// 游客可读：后台开启游客模式时匿名放行（req.user 为 undefined），关闭时回退强制登录
function guestReadable(req, res, next) {
  const u = userFromReq(req)
  if (u) { req.user = u; return next() }
  if (!require('../services/settings').guestMode()) {
    return res.status(401).json({ error: '请先登录', code: 'LOGIN_REQUIRED' })
  }
  delete req.user
  next()
}

function roleRequired(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: '请先登录' })
    // 业务角色仅 seeker/matchmaker；'admin' 表示平台运维权限（is_admin）
    const ok = roles.some(r => r === 'admin' ? !!req.user.is_admin : req.user.role === r)
    if (!ok) return res.status(403).json({ error: '无权访问' })
    next()
  }
}

module.exports = { hashPassword, verifyPassword, signToken, parseToken, userFromReq, institutionFromReq, optionalAuth, authRequired, institutionRequired, guestReadable, roleRequired }
