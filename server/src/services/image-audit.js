'use strict'
// 动态图片本地内容审核 + 第三方内容风控可插拔
// 本地：白名单/SSRF 防护 + sharp 解码与规格校验 + 本地中文 OCR 提取图中文字做联系方式/敏感词检测
// 外部：后台启用并配置后调用内容风控端点；外部异常只降级本地结果，绝不拖垮发布主链路
const sharp = require('sharp')
const settings = require('./settings')
const blur = require('./blur')
const { withProvider } = require('../utils/http')

const ALLOWED_FORMATS = ['jpeg', 'png', 'webp']
const MAX_PIXELS = 40 * 1000 * 1000
const OCR_MAX_IMAGES = 3

function allowedSrc(src) {
  const s = String(src || '').trim().slice(0, 500)
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(s) && !s.includes('..')) return s
  const u = blur.safeUrl(s)
  if (!u || u.protocol !== 'https:') return ''
  // 合法公网域名（至少两级且顶级域不少于 2 位），拒绝 x、localhost 等异常主机
  const host = u.hostname.toLowerCase()
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return ''
  const tld = host.split('.').pop()
  if (tld.length < 2) return ''
  return u.toString()
}

async function localImageCheck(src, { ocr = false } = {}) {
  const reasons = []
  const safe = allowedSrc(src)
  if (!safe) return { ok: false, reasons: ['图片地址无效'] }
  let buf, meta
  try {
    const maxBytes = Math.min(20, Math.max(1, settings.num('profile_photo_max_mb', 8))) * 1024 * 1024
    buf = await blur.fetchBinary(safe, 0, maxBytes)
    meta = await sharp(buf).metadata()
  } catch (e) {
    return { ok: false, reasons: ['图片无法读取或格式不支持'] }
  }
  if (!ALLOWED_FORMATS.includes(String(meta.format || ''))) reasons.push('仅支持 JPG/PNG/WebP 图片')
  const w = Number(meta.width) || 0, h = Number(meta.height) || 0
  if (w < 80 || h < 80) reasons.push('图片尺寸过小')
  if (w * h > MAX_PIXELS) reasons.push('图片像素过大')
  if (reasons.length) return { ok: false, reasons }
  if (ocr) {
    try {
      const ocrService = require('./ocr')
      const localAudit = require('./local-audit')
      const r = await ocrService.recognizeMaterial({ url: safe, type: 'moment' })
      if (r && r.text) {
        const textReasons = localAudit.checkText(String(r.text).slice(0, 2000))
        if (textReasons.length) return { ok: false, reasons: ['图片文字含违规内容：' + textReasons[0]] }
      }
    } catch (e) { /* OCR 不可用不阻断发布，交人工/外部风控 */ }
  }
  return { ok: true, reasons: [] }
}

async function externalCheck(src) {
  if (!settings.flag('provider_content_audit_enabled')) return null
  const url = settings.providerUrl('provider_content_audit_url')
  if (!url) return null
  const key = settings.cfg('provider_content_audit_key', '')
  const r = await withProvider(url, '/image/audit', {
    method: 'POST',
    headers: key ? { 'X-Api-Key': key } : {},
    body: { image_url: src, scene: 'moment' },
    timeout: 8000
  })
  if (r.error || !r.data) return null
  const d = r.data
  const decision = String(d.decision || d.suggestion || '').toLowerCase()
  if (['block', 'hidden', 'reject', 'violation'].includes(decision)) {
    return { blocked: true, reason: String(d.reason || d.label || '图片未通过内容风控').slice(0, 100) }
  }
  if (['review', 'manual'].includes(decision)) return { blocked: false, manual: true }
  return { blocked: false }
}

// 返回 { decision: 'published' | 'hidden' | 'manual', reasons }
async function auditImages(images) {
  const list = (Array.isArray(images) ? images : []).slice(0, settings.num('moment_max_images', 9))
  const reasons = []
  let manual = false
  for (let i = 0; i < list.length; i++) {
    const src = String(list[i] || '').slice(0, 500)
    const local = await localImageCheck(src, { ocr: i < OCR_MAX_IMAGES })
    if (!local.ok) { reasons.push('第 ' + (i + 1) + ' 张：' + local.reasons[0]); continue }
    const ext = await externalCheck(src).catch(() => null)
    if (ext && ext.blocked) reasons.push('第 ' + (i + 1) + ' 张：' + ext.reason)
    else if (ext && ext.manual) manual = true
  }
  if (reasons.length) return { decision: 'hidden', reasons }
  return { decision: manual ? 'manual' : 'published', reasons }
}

module.exports = { allowedSrc, localImageCheck, externalCheck, auditImages }
