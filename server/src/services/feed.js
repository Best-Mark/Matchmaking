'use strict'
const { get, all, run } = require('../db')
const { now, uid, jsonParse, safeArray } = require('../utils/helpers')
const { publicProfile, isBlockedEither } = require('./profile')
const settings = require('./settings')
const { withProvider } = require('../utils/http')

function listMoments(userId, page = 1, size = 20) {
  const rows = all("SELECT * FROM moments WHERE status='published' ORDER BY created_at DESC LIMIT ? OFFSET ?", [size, (page - 1) * size])
  return rows.filter(m => !userId || !isBlockedEither(userId, m.user_id)).map(m => Object.assign({}, m, {
    images: jsonParse(m.images, []),
    author: publicProfile(m.user_id, userId),
    liked: userId ? !!get('SELECT 1 FROM moment_likes WHERE moment_id=? AND user_id=?', [m.id, userId]) : false
  }))
}

// 自动内容风控桩：启用后先过外部审核接口，异常或不通过则转人工隐藏，不拖垮发布
async function screenContent(text, images) {
  if (!settings.flag('provider_content_audit_enabled', 'PROVIDER_CONTENT_AUDIT_ENABLED')) return 'published'
  const url = settings.providerUrl('provider_content_audit_url', 'PROVIDER_CONTENT_AUDIT_URL')
  if (!url) return 'published'
  const r = await withProvider(url, '/audit', { method: 'POST', body: { text, images } })
  if (r.error) return 'published' // 外部异常先放行，由人工复核兜底
  return (r.data && r.data.blocked) ? 'hidden' : 'published'
}

async function createMoment(userId, { content, images, visibility = 'public' }) {
  const text = String(content || '').trim().slice(0, 1000)
  const imgs = safeArray(images, settings.num('moment_max_images', 9), 500)
  if (!text && !imgs.length) throw Object.assign(new Error('动态内容不能为空'), { status: 400 })
  const status = await screenContent(text, imgs)
  const id = uid('mo_')
  run('INSERT INTO moments(id,user_id,content,images,visibility,status,created_at) VALUES(?,?,?,?,?,?,?)',
    [id, userId, text, JSON.stringify(imgs), visibility === 'private' ? 'private' : 'public', status, now()])
  return get('SELECT * FROM moments WHERE id=?', [id])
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

module.exports = { listMoments, createMoment, toggleLike, moderateMoment, myMoments }
