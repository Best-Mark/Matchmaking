'use strict'
// 外部调用统一封装：超时 + try/catch + 明确错误文案，禁止静默吞错
const http = require('http')
const https = require('https')
const config = require('../config')

function externalJson(url, { method = 'GET', body, timeout = config.EXTERNAL_TIMEOUT_MS, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    let u
    try { u = new URL(url) } catch (e) { return reject(new Error('外部服务地址无效')) }
    const lib = u.protocol === 'https:' ? https : http
    // 云厂商表单签名体是原始字符串，绝不能二次 JSON 序列化
    const payload = body === undefined ? null : (typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    const req = lib.request(u, {
      method,
      timeout,
      headers: Object.assign({ 'Content-Type': 'application/json' }, payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}, headers)
    }, res => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', c => { raw += c; if (raw.length > 2e6) req.destroy(new Error('外部响应过大')) })
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : null }) }
        catch (e) { reject(new Error('外部服务返回格式异常')) }
      })
    })
    req.on('timeout', () => req.destroy(new Error('外部服务响应超时，请稍后重试')))
    req.on('error', err => reject(new Error('外部服务不可用：' + err.message)))
    if (payload) req.write(payload)
    req.end()
  })
}

async function withProvider(baseUrl, endpoint, options = {}) {
  if (!baseUrl) return { configured: false, data: null }
  try {
    const res = await externalJson(baseUrl.replace(/\/$/, '') + endpoint, options)
    return { configured: true, status: res.status, data: res.data }
  } catch (err) {
    return { configured: true, error: err.message }
  }
}

module.exports = { externalJson, withProvider }
