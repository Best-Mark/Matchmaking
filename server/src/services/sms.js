'use strict'
// 短信验证码服务唯一真相源：后台参数化 aliyun / tencent / custom 三态可插拔
// 未启用时返回 available:false 走手机号密码登录；外部异常带明确文案，不静默吞错
const crypto = require('crypto')
const settings = require('./settings')
const { withProvider } = require('../utils/http')

const TIMEOUT_MS = 8000
const CODE_TTL_MS = 5 * 60 * 1000
const RESEND_MS = 60 * 1000
const codeStore = new Map()

function phoneOf(raw) {
  const phone = String(raw || '').trim()
  return /^1[3-9]\d{9}$/.test(phone) ? phone : ''
}

function percentEncode(s) {
  return encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

// 阿里云短信 OpenAPI HMAC-SHA1 签名（只用于已配置密钥的服务商）
function aliyunSignedPost({ accessKey, secretKey, action, params }) {
  const base = Object.assign({
    AccessKeyId: accessKey,
    Action: action,
    Format: 'JSON',
    SignatureMethod: 'HMAC-SHA1',
    SignatureVersion: '1.0',
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    SignatureNonce: crypto.randomBytes(8).toString('hex')
  }, params || {})
  const canonical = Object.keys(base).sort().map(k => percentEncode(k) + '=' + percentEncode(base[k])).join('&')
  const stringToSign = 'POST&' + percentEncode('/') + '&' + percentEncode(canonical)
  const sign = crypto.createHmac('sha1', secretKey + '&').update(stringToSign).digest('base64')
  return { url: 'https://dysmsapi.aliyuncs.com/', body: canonical + '&Signature=' + percentEncode(sign) }
}

// 腾讯云 TC3-HMAC-SHA256 签名（复用同一套签名算法，可供其他腾讯云服务扩展）
function tc3SignedPost({ host, service, version, action, region, secretId, secretKey, payload }) {
  const timestamp = Math.floor(Date.now() / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const body = JSON.stringify(payload || {})
  const hashed = crypto.createHash('sha256').update(body).digest('hex')
  const headers = { 'Content-Type': 'application/json; charset=utf-8', Host: host, 'X-TC-Action': action, 'X-TC-Timestamp': String(timestamp), 'X-TC-Version': version, 'X-TC-Region': region }
  const canonicalHeaders = 'content-type:application/json; charset=utf-8\nhost:' + host + '\n'
  const signedHeaders = 'content-type;host'
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, hashed].join('\n')
  const credentialScope = date + '/' + service + '/tc3_request'
  const stringToSign = ['TC3-HMAC-SHA256', String(timestamp), credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')
  const kDate = crypto.createHmac('sha256', 'TC3' + secretKey).update(date).digest()
  const kService = crypto.createHmac('sha256', kDate).update(service).digest()
  const kSigning = crypto.createHmac('sha256', kService).update('tc3_request').digest()
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  headers.Authorization = 'TC3-HMAC-SHA256 Credential=' + secretId + '/' + credentialScope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature
  return { url: 'https://' + host + '/', headers, body }
}

function cfgOf() {
  return {
    enabled: settings.flag('provider_sms_enabled', 'PROVIDER_SMS_ENABLED'),
    provider: settings.providerOf('sms', 'custom') || 'custom',
    url: settings.providerUrl('provider_sms_url', 'PROVIDER_SMS_URL'),
    accessKey: String(settings.cfg('provider_sms_access_key_id', '') || '').trim(),
    secretKey: String(settings.cfg('provider_sms_access_key_secret', '') || '').trim(),
    signName: String(settings.cfg('provider_sms_sign_name', '') || '').trim(),
    templateCode: String(settings.cfg('provider_sms_template_code', '') || '').trim(),
    sdkAppId: String(settings.cfg('provider_sms_sdk_app_id', '') || '').trim(),
    region: String(settings.cfg('provider_sms_region', 'ap-guangzhou') || 'ap-guangzhou').trim()
  }
}

async function externalPost(url, body, headers = {}) {
  const { externalJson } = require('../utils/http')
  return externalJson(url, {
    method: 'POST',
    body,
    timeout: TIMEOUT_MS,
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers)
  })
}

async function sendAliyun(c, code, phone) {
  const q = aliyunSignedPost({
    accessKey: c.accessKey, secretKey: c.secretKey, action: 'SendSms',
    params: { PhoneNumbers: phone, SignName: c.signName, TemplateCode: c.templateCode, TemplateParam: JSON.stringify({ code }) }
  })
  const r = await externalPost(q.url, q.body, { 'Content-Type': 'application/x-www-form-urlencoded' })
  const d = r.data || {}
  if (d.Code !== 'OK' && r.status !== 200) throw new Error(d.Message || d.Code || '阿里云短信返回异常')
  if (d.Code && d.Code !== 'OK') throw new Error(d.Message || d.Code)
  return d
}

async function sendTencent(c, code, phone) {
  const q = tc3SignedPost({
    host: 'sms.tencentcloudapi.com', service: 'sms', version: '2021-01-11', action: 'SendSms',
    region: c.region, secretId: c.accessKey, secretKey: c.secretKey,
    payload: { PhoneNumbers: [phone], SignName: c.signName, TemplateId: c.templateCode, TemplateParamSet: [code], SmsSdkAppId: c.sdkAppId }
  })
  const r = await externalPost(q.url, q.body, q.headers)
  const d = r.data || {}
  if (d.Response && d.Response.Error) throw new Error(d.Response.Error.Message || d.Response.Error.Code)
  return d.Response || d
}

async function sendCode(rawPhone) {
  const phone = phoneOf(rawPhone)
  if (!phone) throw Object.assign(new Error('请输入正确手机号'), { status: 400 })
  const c = cfgOf()
  if (!c.enabled) return { available: false, feature: 'sms', message: '短信验证码未启用，当前使用手机号密码登录' }
  const missing = []
  if (c.provider === 'aliyun' || c.provider === 'tencent') {
    if (!c.accessKey) missing.push('AccessKey ID / SecretId')
    if (!c.secretKey) missing.push('AccessKey Secret / SecretKey')
    if (!c.signName) missing.push('短信签名')
    if (!c.templateCode) missing.push('模板 CODE / 模板 ID')
    if (c.provider === 'tencent' && !c.sdkAppId) missing.push('SDK AppID')
  } else if (!c.url) missing.push('短信服务地址')
  if (missing.length) {
    return { available: false, feature: 'sms', provider: c.provider, missing, message: '短信服务配置未完成：' + missing.join('、') }
  }
  const last = codeStore.get(phone)
  if (last && Date.now() - last.at < RESEND_MS) {
    throw Object.assign(new Error('发送过于频繁，请稍后再试'), { status: 429 })
  }
  const code = String(Math.floor(100000 + Math.random() * 900000))
  try {
    if (c.provider === 'aliyun') await sendAliyun(c, code, phone)
    else if (c.provider === 'tencent') await sendTencent(c, code, phone)
    else {
      const r = await withProvider(c.url, '/sms/send', {
        method: 'POST', body: { phone, code }, timeout: TIMEOUT_MS
      })
      if (r.error) throw new Error(r.error)
    }
  } catch (e) {
    throw Object.assign(new Error('短信服务暂时不可用：' + e.message), { status: 502 })
  }
  codeStore.set(phone, { code, at: Date.now() })
  return { available: true, feature: 'sms', provider: c.provider, expires_in: CODE_TTL_MS / 1000 }
}

function verifyCode(phone, code) {
  const p = phoneOf(phone)
  const hit = p && codeStore.get(p)
  if (!hit || Date.now() - hit.at > CODE_TTL_MS) return false
  if (String(code || '').trim() !== hit.code) return false
  codeStore.delete(p)
  return true
}

// 后台连通检测：校验参数齐全并对云厂商发一次只读查询（不发送真短信、不产生费用）
async function probe() {
  const c = cfgOf()
  const diag = settings.providerStatus().find(x => x.key === 'sms') || {}
  if (!c.enabled) return { ok: false, provider: c.provider, missing: diag.missing || [], message: '短信服务未启用' }
  if ((diag.missing || []).length) return { ok: false, provider: c.provider, missing: diag.missing, message: '缺少参数：' + diag.missing.join('、') }
  if (c.provider === 'aliyun') {
    const q = aliyunSignedPost({ accessKey: c.accessKey, secretKey: c.secretKey, action: 'QuerySendDetails',
      params: { PhoneNumber: '13800000000', SendDate: new Date().toISOString().slice(0, 10), PageSize: 1, CurrentPage: 1 } })
    try {
      const r = await externalPost(q.url, q.body, { 'Content-Type': 'application/x-www-form-urlencoded' })
      const d = r.data || {}
      if (d.Code && d.Code !== 'OK') return { ok: false, provider: 'aliyun', message: d.Message || d.Code }
      return { ok: true, provider: 'aliyun', message: '阿里云短信凭据校验通过' }
    } catch (e) { return { ok: false, provider: 'aliyun', message: e.message } }
  }
  if (c.provider === 'tencent') {
    const q = tc3SignedPost({ host: 'sms.tencentcloudapi.com', service: 'sms', version: '2021-01-11',
      action: 'DescribeSmsTemplateList', region: c.region, secretId: c.accessKey, secretKey: c.secretKey,
      payload: { SmsSdkAppId: c.sdkAppId, TemplateType: 0, Offset: 0, Limit: 1 } })
    try {
      const r = await externalPost(q.url, q.body, q.headers)
      const err = r.data && r.data.Response && r.data.Response.Error
      if (err) return { ok: false, provider: 'tencent', message: err.Message || err.Code }
      return { ok: true, provider: 'tencent', message: '腾讯云短信凭据校验通过' }
    } catch (e) { return { ok: false, provider: 'tencent', message: e.message } }
  }
  return { ok: true, provider: 'custom', message: '自定义短信端点已配置，实际连通在发送验证码时验证' }
}

module.exports = { sendCode, verifyCode, probe, cfgOf }
