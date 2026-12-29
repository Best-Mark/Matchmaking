'use strict'
const { get, all, run } = require('../db')
const { now, uid, jsonParse, safeArray } = require('../utils/helpers')
const { publicProfile, isBlockedEither } = require('./profile')
const settings = require('./settings')
const localAudit = require('./local-audit')

function listMoments(userId, page = 1, size = 20) {
  const rows = all("SELECT * FROM moments WHERE status='published' ORDER BY created_at DESC LIMIT ? OFFSET ?", [size, (page - 1) * size])
  return rows.filter(m => !userId || !isBlockedEither(userId, m.user_id)).map(m => Object.assign({}, m, {
    images: jsonParse(m.images, []),
    author: publicProfile(m.user_id, userId),
    liked: userId ? !!get('SELECT 1 FROM moment_likes WHERE moment_id=? AND user_id=?', [m.id, userId]) : false
  }))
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
  run('INSERT INTO moments(id,user_id,content,images,visibility,status,created_at) VALUES(?,?,?,?,?,?,?)',
    [id, userId, text, JSON.stringify(imgs), visibility === 'private' ? 'private' : 'public', status, now()])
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
