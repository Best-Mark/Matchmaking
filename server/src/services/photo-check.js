'use strict'
// 照片类型用户自标 + 服务端质量校验；第三方视觉识别可插拔，取图/外部异常不拖垮资料保存
const sharp = require('sharp')
const settings = require('./settings')
const blur = require('./blur')
const { withProvider } = require('../utils/http')

const PHOTO_TYPES = ['closeup', 'half', 'full', 'scene']
const PHOTO_TYPE_LABELS = { closeup: '近身照', half: '半身照', full: '全身照', scene: '场景照' }
const ALLOWED_FORMATS = ['jpeg', 'png', 'webp']

function sanitizePhotoTypes(raw, photoCount = 0) {
  const list = Array.isArray(raw) ? raw : []
  return Array.from({ length: Math.max(0, Math.min(20, Number(photoCount) || 0)) },
    (_, i) => PHOTO_TYPES.includes(list[i]) ? list[i] : '')
}

// 灰度化后 3x3 拉普拉斯方差，用于识别严重模糊或空白图片（零额外模型依赖）
async function sharpnessOf(buffer) {
  const { data, info } = await sharp(buffer).rotate().greyscale()
    .resize(128, 128, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true })
  const w = info.width, h = info.height
  if (w < 3 || h < 3) return 0
  let sum = 0, sum2 = 0, n = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const lap = -4 * data[i] + data[i - 1] + data[i + 1] + data[i - w] + data[i + w]
      sum += lap
      sum2 += lap * lap
      n++
    }
  }
  if (!n) return 0
  return Math.sqrt(Math.max(0, sum2 / n - (sum / n) * (sum / n)))
}

async function aiHint(url) {
  if (!settings.flag('provider_photo_ai_enabled')) return ''
  const endpoint = settings.providerUrl('provider_photo_ai_url')
  if (!endpoint) return ''
  const key = settings.cfg('provider_photo_ai_key', '')
  try {
    const r = await withProvider(endpoint, '/photo/type', {
      method: 'POST',
      headers: key ? { 'X-Api-Key': key } : {},
      body: { image: url }
    })
    const t = r.data && (r.data.type || (r.data.data && r.data.data.type))
    return PHOTO_TYPES.includes(t) ? t : ''
  } catch (e) {
    return ''
  }
}

// 返回 { checked, ok, reason, width, height, format, sharpness, ai_hint }
// checked=false 表示外部图片暂不可达或校验关闭：只记原因不阻断；checked=true 且 ok=false 才拒绝保存
async function checkPhoto(url) {
  if (!url) return { checked: false, ok: true, reason: '无图片' }
  if (!settings.flag('profile_photo_check_enabled')) return { checked: false, ok: true, reason: '服务端校验未启用' }
  const maxMb = Math.max(1, Math.min(20, settings.num('profile_photo_max_mb', 8)))
  let buffer
  try {
    buffer = await blur.fetchBinary(url, 0, maxMb * 1024 * 1024)
  } catch (e) {
    return { checked: false, ok: true, reason: '图片暂不可达，已跳过质量校验：' + e.message }
  }
  try {
    const meta = await sharp(buffer).metadata()
    const width = meta.width || 0, height = meta.height || 0
    const format = meta.format || ''
    if (!ALLOWED_FORMATS.includes(format)) {
      return { checked: true, ok: false, reason: '仅支持 JPG / PNG / WebP 照片', width, height, format }
    }
    const minSide = Math.max(100, Math.min(2000, settings.num('profile_photo_min_side', 300)))
    if (Math.min(width, height) < minSide) {
      return { checked: true, ok: false, reason: `照片分辨率过低，最短边需不少于 ${minSide} 像素`, width, height, format }
    }
    const variance = await sharpnessOf(buffer)
    const threshold = Math.max(1, Math.min(100, settings.num('profile_photo_min_sharpness', 12)))
    if (variance < threshold) {
      return { checked: true, ok: false, reason: '照片过于模糊或画面空白，请更换清晰照片', width, height, format, sharpness: Math.round(variance * 10) / 10 }
    }
    return { checked: true, ok: true, reason: '校验通过', width, height, format, sharpness: Math.round(variance * 10) / 10, ai_hint: await aiHint(url) }
  } catch (e) {
    return { checked: true, ok: false, reason: '无法解析图片内容，请更换照片' }
  }
}

// 仅校验新增/变更的照片，避免每次编辑资料都重复拉取全量旧图
async function checkPhotos(urls, types) {
  const list = Array.isArray(urls) ? urls.slice(0, 20) : []
  const result = { types: sanitizePhotoTypes(types, list.length), results: [], ai_hints: [] }
  for (let i = 0; i < list.length; i++) {
    const r = await checkPhoto(list[i])
    result.results.push(r)
    result.ai_hints.push(r.ai_hint || '')
  }
  return result
}

module.exports = { PHOTO_TYPES, PHOTO_TYPE_LABELS, sanitizePhotoTypes, sharpnessOf, checkPhoto, checkPhotos }
