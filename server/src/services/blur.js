'use strict'
// 未解锁照片/头像的服务端真模糊：只下发模糊图 URL，原图地址绝不下发给未解锁用户
const crypto = require('crypto')
const http = require('http')
const https = require('https')
const fs = require('fs')
const path = require('path')
const sharp = require('sharp')
const config = require('../config')
const { resolveUpload } = require('../routes/upload')

const CACHE_TTL = 3600 * 1000
const CACHE_MAX = 200
const cache = new Map()
const MAX_BYTES = 4 * 1024 * 1024
const FETCH_TIMEOUT = 4000

const MAX_TTL = 3600
const MIN_TTL = 60

// 签名绑定图片地址 + 模糊参数 + 有效期；<img> 请求不携带 Authorization，故不绑定查看者
function canonicalOf({ u, s, b, e }) {
  return 'blur:' + [u, s, b, e].join('|')
}
function sign(paramsOrPayload) {
  const payload = typeof paramsOrPayload === 'string' ? paramsOrPayload : canonicalOf(paramsOrPayload)
  return crypto.createHmac('sha256', String(config.TOKEN_SECRET)).update(payload).digest('hex').slice(0, 24)
}

function verify(params, sig) {
  if (!params || !params.u) return false
  const e = Number(params.e), s = Number(params.s), b = Number(params.b)
  const nowSec = Math.floor(Date.now() / 1000)
  if (!Number.isInteger(e) || e < nowSec - 300 || e > nowSec + MAX_TTL) return false
  if (!Number.isInteger(s) || s < 32 || s > 480) return false
  if (!Number.isInteger(b) || b < 4 || b > 30) return false
  const payload = canonicalOf({ u: String(params.u).slice(0, 500), s, b, e })
  const a = Buffer.from(String(sig || '')), bb = Buffer.from(sign(payload))
  return a.length === bb.length && crypto.timingSafeEqual(a, bb)
}

// 生成签名后的模糊图 URL（仅由服务端构造，客户端无法伪造或请求清晰原图）
function blurUrl(src, { size = 240, blur = 14, ttl = MAX_TTL } = {}) {
  if (!src || typeof src !== 'string') return ''
  const s = Math.max(32, Math.min(480, Math.round(Number(size) || 240)))
  const b = Math.max(4, Math.min(30, Math.round(Number(blur) || 14)))
  const e = Math.floor(Date.now() / 1000) + Math.max(MIN_TTL, Math.min(MAX_TTL, Math.round(Number(ttl) || MAX_TTL)))
  const u = src.slice(0, 500)
  const params = { u, s, b, e }
  return `/api/profile/blur?u=${encodeURIComponent(u)}&s=${s}&b=${b}&e=${e}&sig=${sign(params)}`
}

function isPrivateIPv4(h) {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(h)) return false
  const p = h.split('.').map(Number)
  if (p.some(n => n < 0 || n > 255)) return true
  if (p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254)) return true
  if (p[0] === 192 && p[1] === 168) return true
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true
  if (p[0] === 192 && p[1] === 0 && p[2] === 0) return true
  if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return true
  if (p[0] >= 224) return true
  return false
}

function isPrivateIPv6(h) {
  if (!h.includes(':')) return false
  const halves = h.split('::')
  if (halves.length > 2) return true
  const parse = part => part ? part.split(':').map(x => parseInt(x, 16)) : []
  const left = parse(halves[0]), right = halves.length === 2 ? parse(halves[1]) : []
  const groups = halves.length === 2
    ? left.concat(new Array(Math.max(0, 8 - left.length - right.length)).fill(0), right)
    : left
  if (groups.length !== 8 || groups.some(n => !Number.isInteger(n) || n < 0 || n > 0xffff)) return true
  if (groups.slice(0, 5).every(n => n === 0) && groups[5] === 0xffff) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.'))
  }
  if (groups.every(n => n === 0) || (groups.slice(0, 7).every(n => n === 0) && groups[7] === 1)) return true
  if ((groups[0] & 0xfe00) === 0xfc00) return true // fc00::/7 ULA
  if ((groups[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) { // NAT64 内嵌 IPv4
    return isPrivateIPv4([(groups[4] >> 8), (groups[4] & 255), (groups[5] >> 8), (groups[5] & 255)].join('.'))
  }
  return false
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (h.includes(':')) return isPrivateIPv6(h)
  return isPrivateIPv4(h)
}

function safeUrl(raw) {
  let u
  try { u = new URL(raw) } catch (e) { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (process.env.BLUR_ALLOW_PRIVATE !== '1' && isPrivateHost(u.hostname)) return null
  return u
}

function fetchBinary(raw, redirects = 0, maxBytes = MAX_BYTES) {
  return new Promise((resolve, reject) => {
    // 站内上传图片：直接读 DATA_DIR/uploads，绝不放行路径穿越
    if (typeof raw === 'string' && raw.startsWith('/uploads/')) {
      const file = resolveUpload(raw.slice('/uploads/'.length))
      if (!file) return reject(new Error('图片地址不可用'))
      return fs.promises.readFile(file).then(buf => {
        if (buf.length > maxBytes) return reject(new Error('图片体积过大'))
        resolve(buf)
      }, reject)
    }
    const u = safeUrl(raw)
    if (!u) return reject(new Error('图片地址不可用'))
    const lib = u.protocol === 'https:' ? https : http
    const req = lib.get(u, { timeout: FETCH_TIMEOUT, headers: { Accept: 'image/*', 'User-Agent': 'MatchmakingImage/1.0' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 3) {
        res.resume()
        return fetchBinary(new URL(res.headers.location, u).toString(), redirects + 1, maxBytes).then(resolve, reject)
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('图片响应异常 ' + res.statusCode)) }
      if (res.headers['content-length'] && Number(res.headers['content-length']) > maxBytes) {
        res.resume(); return reject(new Error('图片体积过大'))
      }
      const chunks = []
      let total = 0
      res.on('data', c => {
        total += c.length
        if (total > maxBytes) { req.destroy(new Error('图片体积过大')); return }
        chunks.push(c)
      })
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', err => reject(err))
    })
    req.on('timeout', () => req.destroy(new Error('图片获取超时')))
    req.on('error', err => reject(err))
  })
}

function placeholder(size) {
  const s = Math.max(32, Math.min(480, Math.round(size) || 240))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7dcd8"/><stop offset="1" stop-color="#c8b6b0"/></linearGradient></defs><rect width="${s}" height="${s}" fill="url(#g)"/><rect x="${s * 0.12}" y="${s * 0.18}" width="${s * 0.76}" height="${s * 0.64}" rx="${s * 0.08}" fill="#b8a49d" opacity=".55"/></svg>`
  return Buffer.from(svg)
}

// 返回 { buffer, content_type }；失败一律回退模糊占位，绝不回退原图或清晰图
async function render(src, size = 240, blur = 14) {
  const s = Math.max(32, Math.min(480, Math.round(Number(size) || 240)))
  const b = Math.max(4, Math.min(30, Math.round(Number(blur) || 14)))
  const key = src.slice(0, 500) + '|' + s + '|' + b
  const hit = cache.get(key)
  if (hit && hit.at > Date.now()) return hit.value
  if (hit) cache.delete(key)
  const task = (async () => {
    try {
      const input = await fetchBinary(src)
      const out = await sharp(input).rotate().resize(s, s, { fit: 'cover', position: 'centre' })
        .blur(b).png({ compressionLevel: 9 }).toBuffer()
      return { buffer: out, content_type: 'image/png' }
    } catch (e) {
      // 外部图片不可达时走占位，不阻断资料页，也不泄漏原图地址
      console.error('[blur] fallback placeholder:', e.message)
      return { buffer: placeholder(s), content_type: 'image/svg+xml' }
    }
  })()
  cache.set(key, { at: Date.now() + CACHE_TTL, value: task })
  // 失败结果不长期缓存，便于外部图源恢复后自愈
  task.then(v => {
    if (v.content_type !== 'image/png') cache.set(key, { at: Date.now() + 60 * 1000, value: task })
  })
  if (cache.size > CACHE_MAX) {
    for (const k of cache.keys()) { if (cache.size <= CACHE_MAX) break; cache.delete(k) }
  }
  return task
}

module.exports = { sign, verify, blurUrl, render, safeUrl, fetchBinary }
