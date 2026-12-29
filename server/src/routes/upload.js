'use strict'
// 图片上传：选本地图片 → base64 JSON → sharp 归一化 → DATA_DIR/uploads + /uploads 静态访问
// 零额外依赖；格式/体积白名单；明文数据绝不落库，库中仅存 /uploads/<name>
const express = require('express')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const sharp = require('sharp')
const config = require('../config')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')
const settings = require('../services/settings')
const ossService = require('../services/oss')

const router = express.Router()
const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/
const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]+$/

function uploadDir() { return path.join(config.DATA_DIR, 'uploads') }
function resolveUpload(name) {
  if (!UPLOAD_NAME_RE.test(String(name || '')) || String(name).includes('..')) return null
  return path.join(uploadDir(), name)
}

router.post('/', authRequired, asyncHandler(async (req, res) => {
  const dataUrl = String((req.body || {}).dataUrl || '')
  const m = dataUrl.match(DATA_URL_RE)
  if (!m) throw Object.assign(new Error('仅支持 JPG / PNG / WebP 图片'), { status: 400 })
  const maxMb = settings.ossConfig().maxMb
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
  if (!buf.length || buf.length > maxMb * 1024 * 1024) {
    throw Object.assign(new Error('图片大小不能超过 ' + maxMb + 'MB'), { status: 400 })
  }
  let out, meta
  try {
    out = await sharp(buf).rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 }).toBuffer()
    meta = await sharp(out).metadata()
  } catch (e) {
    throw Object.assign(new Error('图片格式无效或已损坏'), { status: 400 })
  }
  const dir = uploadDir()
  fs.mkdirSync(dir, { recursive: true })
  const name = Date.now() + '-' + crypto.randomBytes(6).toString('hex') + '.webp'
  fs.writeFileSync(path.join(dir, name), out, { mode: 0o644 })
  // 本地落盘成功后异步同步 OSS；云端失败绝不阻断上传，/uploads 自动回落本地
  const synced = await ossService.put(name, out)
  res.status(201).json({ url: '/uploads/' + name, width: meta.width, height: meta.height, size: out.length, oss: synced.ok })
}))

module.exports = router
module.exports.uploadDir = uploadDir
module.exports.resolveUpload = resolveUpload
