'use strict'
const { get, all, run } = require('../db')
const { now, uid, jsonParse, safeArray } = require('../utils/helpers')
const { publicProfile, isBlockedEither } = require('./profile')
const settings = require('./settings')
const localAudit = require('./local-audit')
const geo = require('./geo')

// 广场作者只给脱敏简卡（零完整资料、零照片、零联系方式），与游客/未解锁摘要口径一致
function briefAuthor(userId, viewerId, city) {
  const p = publicProfile(userId, viewerId)
  if (!p) return null
  return {
    user_id: p.user_id, nickname: p.nickname, avatar: p.avatar,
    city: city || p.city, badges: p.badges, vip_level: p.vip_level, role: p.role
  }
}

// 广场按「当前城市本地区优先，可切全部」返回；city 为空时兼容老客户端返回全站动态
function listMoments(userId, opts = {}) {
  const o = typeof opts === 'number' ? { page: opts } : (opts || {})
  const page = Math.min(100, Math.max(1, Number(o.page) || 1))
  const size = Math.min(50, Math.max(1, Number(o.size) || 20))
  const city = geo.canonicalCity(o.city) || geo.normCity(o.city)
  const scope = o.scope === 'all' ? 'all' : 'local'
  const localOnly = scope === 'local' && !!city
  const where = localOnly
    ? "status='published' AND TRIM(REPLACE(REPLACE(city,'市',''),' ',''))=?"
    : "status='published'"
  const params = localOnly ? [city, size, (page - 1) * size] : [size, (page - 1) * size]
  const rows = all('SELECT * FROM moments WHERE ' + where + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', params)
  const items = rows.filter(m => !userId || !isBlockedEither(userId, m.user_id)).map(m => Object.assign({}, m, {
    images: jsonParse(m.images, []),
    author: briefAuthor(m.user_id, userId, m.city),
    liked: userId ? !!get('SELECT 1 FROM moment_likes WHERE moment_id=? AND user_id=?', [m.id, userId]) : false
  }))
  return { items, city: localOnly ? city : '', scope: localOnly ? 'local' : 'all' }
}

// 动态发布时固化作者资料城市（服务端定，不采信客户端坐标/城市）；老动态由 db.js 幂等回填
function momentCityOf(userId) {
  const p = get('SELECT city FROM profiles WHERE user_id=?', [userId])
  return geo.canonicalCity(p && p.city) || geo.normCity(p && p.city) || geo.normCity(settings.mapConfig().defaultCity)
}

// 本地内容审核（含图片规格与图中文字 OCR）优先，外部自动风控作为可插拔增强
async function createMoment(userId, { content, images, visibility = 'public' }) {
  const text = String(content || '').trim().slice(0, 1000)
  const imgs = safeArray(images, settings.num('moment_max_images', 9), 500)
  if (!text && !imgs.length) throw Object.assign(new Error('动态内容不能为空'), { status: 400 })
  const id = uid('mo_')
  const local = await localAudit.auditMoment(userId, id, text, imgs)
  if (local.decision === 'hidden') {
    throw Object.assign(new Error(local.reasons[0] || '内容未通过审核'), { status: 400 })
  }
  const status = local.decision === 'manual' ? 'pending' : 'published'
  run('INSERT INTO moments(id,user_id,content,images,visibility,status,city,created_at) VALUES(?,?,?,?,?,?,?,?)',
    [id, userId, text, JSON.stringify(imgs), visibility === 'private' ? 'private' : 'public', status, momentCityOf(userId), now()])
  return Object.assign(get('SELECT * FROM moments WHERE id=?', [id]), { review_status: local.decision })
}

function toggleLike(userId, momentId) {
  const m = get('SELECT * FROM moments WHERE id=?', [momentId])
  if (!m) throw Object.assign(new Error('动态不存在'), { status: 404 })
  const exists = get('SELECT 1 FROM moment_likes WHERE moment_id=? AND user_id=?', [momentId, userId])
  if (exists) {
    run('DELETE FROM moment_likes WHERE moment_id=? AND user_id=?', [momentId, userId])
    run('UPDATE moments SET like_count=MAX(0,like_count-1) WHERE id=?', [momentId])
    return { liked: false, like_count: get('SELECT like_count FROM moments WHERE id=?', [momentId]).like_count }
  }
  run('INSERT INTO moment_likes(moment_id,user_id,created_at) VALUES(?,?,?)', [momentId, userId, now()])
  run('UPDATE moments SET like_count=like_count+1 WHERE id=?', [momentId])
  return { liked: true, like_count: get('SELECT like_count FROM moments WHERE id=?', [momentId]).like_count }
}

function moderateMoment(id, status) {
  if (!['published', 'hidden'].includes(status)) throw Object.assign(new Error('状态无效'), { status: 400 })
  run('UPDATE moments SET status=? WHERE id=?', [status, id])
  return get('SELECT * FROM moments WHERE id=?', [id])
}

function myMoments(userId) {
  return all('SELECT * FROM moments WHERE user_id=? ORDER BY created_at DESC LIMIT 50', [userId])
    .map(m => Object.assign({}, m, { images: jsonParse(m.images, []) }))
}

// 后台动态审核列表：含待复核/已隐藏，便于人工放行或下架
function adminList() {
  return all('SELECT * FROM moments ORDER BY created_at DESC LIMIT 100').map(m => Object.assign({}, m, {
    images: jsonParse(m.images, []),
    author_nickname: (get('SELECT nickname FROM users WHERE id=?', [m.user_id]) || {}).nickname || m.user_id
  }))
}

module.exports = { listMoments, createMoment, toggleLike, moderateMoment, myMoments, adminList }
