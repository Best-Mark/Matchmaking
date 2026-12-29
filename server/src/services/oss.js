'use strict'
// 对象存储唯一真相源：后台 config 表 oss_* 参数，local / aliyun / tencent 三态可插拔
// 约定：配置仅读 DB（不读 .env）；密钥只写不回显；新图先落本地再传 OSS，任何异常自动本地兜底
const fs = require('fs')
const path = require('path')
const config = require('../config')
const settings = require('./settings')
const { now } = require('../utils/helpers')

const OSS_CACHE_HEADERS = { 'Cache-Control': 'public, max-age=31536000, immutable' }
const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]+$/
let client = null
let clientSig = ''
let syncedInit = false
const migrateState = { running: false, stop: false, total: 0, done: 0, failed: 0, skipped: 0, lastError: '', started_at: '', finished_at: '' }

function uploadDir() { return path.join(config.DATA_DIR, 'uploads') }
function resolveUpload(name) {
  if (!UPLOAD_NAME_RE.test(String(name || '')) || String(name).includes('..')) return null
  return path.join(uploadDir(), name)
}
function objectKey(name) {
  if (!UPLOAD_NAME_RE.test(String(name || '')) || String(name).includes('..')) return ''
  const prefix = settings.ossConfig().pathPrefix
  return (prefix ? prefix + '/uploads/' : 'uploads/') + name
}
function encodeKey(key) { return String(key || '').split('/').map(encodeURIComponent).join('/') }

function createAliyun(oc) {
  if (!oc.bucket || !oc.accessKey || !oc.secretKey) {
    console.warn('[OSS] 阿里云 OSS 配置不完整，降级为本地存储')
    return false
  }
  try {
    const OSS = require('ali-oss')
    const c = new OSS({
      region: oc.region,
      accessKeyId: oc.accessKey,
      accessKeySecret: oc.secretKey,
      bucket: oc.bucket,
      endpoint: 'https://' + oc.region + '.aliyuncs.com',
      secure: true,
      timeout: 10000
    })
    return {
      provider: 'aliyun',
      put: (key, input) => c.put(key, input, { headers: OSS_CACHE_HEADERS }),
      getUrl: key => oc.customDomain ? 'https://' + oc.customDomain + '/' + encodeKey(key)
        : c.signatureUrl(key, { expires: 3600 * 24 }),
      exists: async key => { try { await c.head(key); return true } catch (e) { return false } },
      delete: key => c.delete(key)
    }
  } catch (e) {
    console.warn('[OSS] 阿里云 SDK 不可用，降级为本地存储：' + e.message)
    return false
  }
}

function createTencent(oc) {
  if (!oc.bucket || !oc.accessKey || !oc.secretKey) {
    console.warn('[OSS] 腾讯云 COS 配置不完整，降级为本地存储')
    return false
  }
  try {
    const COS = require('cos-nodejs-sdk-v5')
    const c = new COS({ SecretId: oc.accessKey, SecretKey: oc.secretKey, Timeout: 10000 })
    return {
      provider: 'tencent',
      put: (key, input) => new Promise((resolve, reject) => c.putObject({
        Bucket: oc.bucket, Region: oc.region, Key: key,
        Body: Buffer.isBuffer(input) ? input : fs.createReadStream(input),
        Headers: OSS_CACHE_HEADERS
      }, (err, data) => err ? reject(err) : resolve(data))),
      getUrl: key => oc.customDomain ? 'https://' + oc.customDomain + '/' + encodeKey(key)
        : 'https://' + oc.bucket + '.cos.' + oc.region + '.myqcloud.com/' + encodeKey(key),
      exists: key => new Promise(resolve => c.headObject({ Bucket: oc.bucket, Region: oc.region, Key: key },
        err => resolve(!err))),
      delete: key => new Promise((resolve, reject) => c.deleteObject({ Bucket: oc.bucket, Region: oc.region, Key: key },
        err => err ? reject(err) : resolve()))
    }
  } catch (e) {
    console.warn('[OSS] 腾讯云 COS SDK 不可用，降级为本地存储：' + e.message)
    return false
  }
}

// 配置变更后自动重建客户端；缺凭据或 SDK 异常返回 false（本地存储）
function getClient() {
  const oc = settings.ossConfig()
  const sig = JSON.stringify([oc.provider, oc.region, oc.bucket, oc.accessKey, oc.secretKey, oc.customDomain])
  if (clientSig === sig) return client
  clientSig = sig
  client = oc.provider === 'aliyun' ? createAliyun(oc)
    : oc.provider === 'tencent' ? createTencent(oc) : false
  return client
}
function clearCache() { client = null; clientSig = '' }

// 新图：调用方先写本地，再调此函数上传云端；失败不抛给主流程
async function put(name, bufOrFile) {
  const c = getClient()
  if (!c) return { ok: false, reason: '本地存储' }
  const key = objectKey(name)
  if (!key) return { ok: false, reason: '文件名无效' }
  try {
    await c.put(key, bufOrFile)
    return { ok: true, provider: c.provider, object_key: key, url: c.getUrl(key) }
  } catch (e) {
    console.warn('[OSS] 上传失败，使用本地路径：' + e.message)
    return { ok: false, provider: c.provider, reason: e.message }
  }
}

// app.use('/uploads', fn) 下 req.params 恒为 {}，文件名必须从挂载点内路径解析
function uploadNameOf(req) {
  const fromParams = req && req.params && (req.params.name || req.params[0])
  if (fromParams) return String(fromParams)
  const raw = req && (req.path || req.url || '')
  const pathname = String(raw).split('?')[0].replace(/^\/+/, '')
  if (!pathname || pathname.includes('/')) return ''
  try { return decodeURIComponent(pathname) } catch (e) { return '' }
}

// URL 访问四级降级中的「OSS 优先 302」与「本地缺失再跳 OSS」
function redirectUrl(req, query = '') {
  const c = getClient()
  if (!c || !isOssSynced()) return ''
  const key = objectKey(uploadNameOf(req))
  if (!key) return ''
  try {
    const url = c.getUrl(key)
    return url + (query ? (url.includes('?') ? '&' : '?') + query : '')
  } catch (e) { return '' }
}
async function existsInOss(req) {
  const c = getClient()
  if (!c) return ''
  const key = objectKey(uploadNameOf(req))
  if (!key) return ''
  try { return (await c.exists(key)) ? c.getUrl(key) : '' }
  catch (e) { return '' }
}

function isOssSynced() {
  if (settings.ossConfig().provider === 'local') return false
  return !!String(settings.cfg('oss_sync_state', '') || '').trim()
}
function markOssSynced() {
  if (!isOssSynced()) settings.set('oss_sync_state', now())
}
function clearOssSynced() {
  if (settings.cfg('oss_sync_state', '')) settings.set('oss_sync_state', '')
}
function initOssSynced() {
  if (syncedInit) return
  syncedInit = true
  clearCache()
  try { settings.cfg('oss_sync_state', '') }
  catch (e) {
    syncedInit = false
    const t = setTimeout(initOssSynced, 30000)
    if (typeof t.unref === 'function') t.unref()
  }
}

function status() {
  const oc = settings.ossConfig()
  const c = getClient()
  return {
    provider: oc.provider,
    configured: !!c,
    region: oc.region,
    bucket: oc.bucket,
    custom_domain: oc.customDomain,
    path_prefix: oc.pathPrefix,
    max_mb: oc.maxMb,
    synced: isOssSynced(),
    object_key_example: objectKey('example.webp'),
    migration: Object.assign({}, migrateState),
    diagnostics: settings.providerStatus().find(p => p.key === 'oss') || {}
  }
}

// 连通检测：写入一个临时探针对象并删除，不动业务图片；本地模式直接返回可用
async function probe() {
  const oc = settings.ossConfig()
  const c = getClient()
  if (!c) return { ok: oc.provider === 'local', provider: oc.provider, message: oc.provider === 'local' ? '本地存储可用' : '对象存储配置不完整，当前使用本地存储', missing: (status().diagnostics.missing || []) }
  const t0 = Date.now()
  const name = '__probe__-' + Date.now() + '.txt'
  const key = objectKey(name)
  try {
    await c.put(key, Buffer.from('matchmaking oss probe'))
    await c.delete(key)
    return { ok: true, provider: c.provider, object_key: key, elapsed_ms: Date.now() - t0 }
  } catch (e) {
    return { ok: false, provider: c.provider, error: e.message, elapsed_ms: Date.now() - t0 }
  }
}

// 存量图片同步：本地文件幂等覆盖上传；仅 failed===0 才打开 OSS 优先，避免丢图
async function syncLocal() {
  if (migrateState.running) return Object.assign({}, migrateState)
  const c = getClient()
  if (!c) return { ok: false, error: '对象存储未配置，当前为本地存储', migration: Object.assign({}, migrateState) }
  let files = []
  try {
    fs.mkdirSync(uploadDir(), { recursive: true })
    files = fs.readdirSync(uploadDir()).filter(f => UPLOAD_NAME_RE.test(f) && !f.includes('..') && !f.startsWith('__probe__'))
  } catch (e) { return { ok: false, error: '读取本地上传目录失败：' + e.message } }
  Object.assign(migrateState, { running: true, stop: false, total: files.length, done: 0, failed: 0, skipped: 0, lastError: '', started_at: now(), finished_at: '' })
  clearOssSynced()
  for (const name of files) {
    if (migrateState.stop) break
    const file = resolveUpload(name)
    const key = objectKey(name)
    if (!file || !key) { migrateState.skipped++; continue }
    try { await c.put(key, file); migrateState.done++ }
    catch (e) { migrateState.failed++; migrateState.lastError = e.message }
  }
  migrateState.running = false
  migrateState.finished_at = now()
  if (migrateState.failed === 0) markOssSynced()
  return Object.assign({ ok: migrateState.failed === 0 }, status())
}
function stopSync() { migrateState.stop = true; return Object.assign({}, migrateState) }

module.exports = {
  uploadDir, resolveUpload, uploadNameOf, objectKey, getClient, clearCache, put, redirectUrl, existsInOss,
  isOssSynced, markOssSynced, clearOssSynced, initOssSynced, status, probe, syncLocal, stopSync
}
