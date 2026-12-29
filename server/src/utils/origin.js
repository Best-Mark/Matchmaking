'use strict'
// 动态域名唯一真相源：所有对外 URL 一律经此推导，禁止写死域名
const config = require('../config')

// 默认以 Host 为权威；仅受信任反代（TRUST_PROXY=1）才采信 X-Forwarded-Host，杜绝伪造回调域名
const HOST_RE = /^([a-z0-9-]+\.)*[a-z0-9-]+(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/i

function requestOrigin(req) {
  const headers = (req && req.headers) || {}
  const trustProxy = process.env.TRUST_PROXY === '1'
  const host = (trustProxy && headers['x-forwarded-host']) || headers.host || ''
  const protoRaw = trustProxy ? (headers['x-forwarded-proto'] || headers['x-forwarded-scheme'] || '') : ''
  const proto = protoRaw ? String(protoRaw).split(',')[0].trim() : (/^https?:\/\//.test(config.BASE_URL) ? config.BASE_URL.split('://')[0] : 'https')
  const cleanHost = String(host).split(',')[0].trim()
  if (!cleanHost || !HOST_RE.test(cleanHost)) return config.BASE_URL.replace(/\/$/, '')
  const isLocal = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(cleanHost)
  if (isLocal) return config.BASE_URL.replace(/\/$/, '')
  return `${proto}://${cleanHost}`
}

function originOf(req) {
  return requestOrigin(req)
}

function requestUrl(req, pathname) {
  return requestOrigin(req).replace(/\/$/, '') + (pathname.startsWith('/') ? pathname : '/' + pathname)
}

module.exports = { requestOrigin, originOf, requestUrl }
