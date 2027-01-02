'use strict'
// 第三方登录唯一真相源（参照 MShop oauthProviders.js 范式）
// 配置驱动 + 未配齐即不启用：公开接口只下发布尔位，绝不泄漏 AppSecret / 私钥 / openid。
// state 与绑定凭证采用 HMAC-SHA256 无状态签名（10 分钟 TTL），重启不丢、不可重试消费。
// 同一第三方的 (provider, openid) 唯一绑定本站账号，绝不跨渠道合并，避免串号。
const crypto = require('crypto')
const config = require('../config')
const settings = require('./settings')
const { get, run } = require('../db')
const { now } = require('../utils/helpers')
const { requestUrl } = require('../utils/origin')

const PROVIDER_META = [
  { key: 'wechat_mp', name: '微信', scene: 'wechat', label: '微信快捷登录', enabledKey: 'oauth_wechat_mp_enabled' },
  { key: 'wechat_open', name: '微信', scene: 'browser', label: '微信扫码登录', enabledKey: 'oauth_wechat_open_enabled' },
  { key: 'qq', name: 'QQ', scene: 'browser', label: 'QQ 登录', enabledKey: 'oauth_qq_enabled' },
  { key: 'alipay', name: '支付宝', scene: 'any', label: '支付宝登录', enabledKey: 'oauth_alipay_enabled' }
]
const TICKET_TTL_MS = 10 * 60 * 1000

function c(key) { return String(settings.cfg(key, '') || '').trim() }
function toPem(body, kind = 'private') {
  const s = String(body || '').trim()
  if (!s) return ''
  if (s.includes('BEGIN')) return s
  const wrapped = s.replace(/(.{64})/g, '$1\n')
  return kind === 'private'
    ? '-----BEGIN PRIVATE KEY-----\n' + wrapped + '\n-----END PRIVATE KEY-----'
    : '-----BEGIN PUBLIC KEY-----\n' + wrapped + '\n-----END PUBLIC KEY-----'
}

// 微信支付配置中的公众号凭据：已配公众号支付/登录资质的站点零新增资质即可开通 wechat_mp
function wechatPayOAuth() {
  const appId = c('pay_wechat_app_id')
  const appSecret = c('provider_pay_key') || c('pay_notify_secret')
  return { appId, appSecret: appSecret && appSecret.length > 8 ? appSecret : '' }
}

function resolveProvider(key) {
  const meta = PROVIDER_META.find(p => p.key === key)
  if (!meta) return { ok: false, cfg: {}, meta: null, missing: [] }
  if (!settings.flag(meta.enabledKey)) return { ok: false, cfg: {}, meta, missing: ['未启用'] }

  let cfg = {}, missing = []
  if (key === 'wechat_mp') {
    const fallback = wechatPayOAuth()
    cfg = {
      appId: c('oauth_wechat_mp_app_id') || fallback.appId,
      appSecret: c('oauth_wechat_mp_app_secret') || fallback.appSecret,
      scope: c('oauth_wechat_mp_scope') === 'snsapi_userinfo' ? 'snsapi_userinfo' : 'snsapi_base'
    }
    missing = [['appId', '公众号 AppID'], ['appSecret', '公众号 AppSecret']].filter(([k, l]) => !cfg[k]).map(([, l]) => l)
  } else if (key === 'wechat_open') {
    cfg = { appId: c('oauth_wechat_open_app_id'), appSecret: c('oauth_wechat_open_app_secret') }
    missing = [['appId', '开放平台 AppID'], ['appSecret', '开放平台 AppSecret']].filter(([k, l]) => !cfg[k]).map(([, l]) => l)
  } else if (key === 'qq') {
    cfg = { appId: c('oauth_qq_app_id'), appKey: c('oauth_qq_app_key') }
    missing = [['appId', 'QQ AppID'], ['appKey', 'QQ AppKey']].filter(([k, l]) => !cfg[k]).map(([, l]) => l)
  } else if (key === 'alipay') {
    cfg = {
      appId: c('oauth_alipay_app_id'),
      privateKey: toPem(c('oauth_alipay_private_key'), 'private'),
      pubKey: toPem(c('oauth_alipay_pub_key'), 'public'),
      gateway: c('oauth_alipay_gateway') || 'https://openapi.alipay.com/gateway.do'
    }
    missing = [['appId', '支付宝 AppID'], ['privateKey', '应用私钥'], ['pubKey', '支付宝公钥']].filter(([k, l]) => !cfg[k]).map(([, l]) => l)
  }
  return { ok: !missing.length, cfg, meta, missing }
}

// 登录页可用渠道：仅布尔与展示字段，绝不泄漏凭据
function available() {
  return PROVIDER_META.filter(p => resolveProvider(p.key).ok)
    .map(p => ({ key: p.key, name: p.name, scene: p.scene, label: p.label }))
}

function status() {
  return PROVIDER_META.map(p => {
    const r = resolveProvider(p.key)
    return {
      key: p.key, name: p.name, label: p.label, scene: p.scene,
      enabled: settings.flag(p.enabledKey), ready: r.ok,
      missing: r.missing, callback_path: '/api/auth/oauth/' + p.key + '/callback'
    }
  })
}

function signTicket(kind, payload, ttlMs = TICKET_TTL_MS) {
  const body = Buffer.from(JSON.stringify(Object.assign({}, payload, {
    kind, exp: Date.now() + ttlMs
  }))).toString('base64url')
  const sig = crypto.createHmac('sha256', config.TOKEN_SECRET).update(kind + '.' + body).digest('base64url')
  return body + '.' + sig
}

function verifyTicket(ticket, kind) {
  if (!ticket || typeof ticket !== 'string') return null
  const parts = ticket.split('.')
  if (parts.length !== 2) return null
  const expect = crypto.createHmac('sha256', config.TOKEN_SECRET).update(kind + '.' + parts[0]).digest('base64url')
  const a = Buffer.from(parts[1]), b = Buffer.from(expect)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    if (data.kind !== kind || !data.exp || data.exp < Date.now()) return null
    return data
  } catch (e) { return null }
}

function callbackUrl(key, req) { return requestUrl(req || { headers: {} }, '/api/auth/oauth/' + key + '/callback') }

function buildAuthorizeUrl(key, { req, state, scope } = {}) {
  const { ok, cfg } = resolveProvider(key)
  if (!ok) throw Object.assign(new Error('该第三方登录方式未启用或未配齐'), { status: 400 })
  const redirectUri = callbackUrl(key, req)
  const qs = []
  if (key === 'wechat_mp') {
    qs.push('appid=' + encodeURIComponent(cfg.appId), 'redirect_uri=' + encodeURIComponent(redirectUri),
      'response_type=code', 'scope=' + encodeURIComponent(scope || cfg.scope), 'state=' + encodeURIComponent(state))
    return 'https://open.weixin.qq.com/connect/oauth2/authorize?' + qs.join('&') + '#wechat_redirect'
  }
  if (key === 'wechat_open') {
    qs.push('appid=' + encodeURIComponent(cfg.appId), 'redirect_uri=' + encodeURIComponent(redirectUri),
      'response_type=code', 'scope=snsapi_login', 'state=' + encodeURIComponent(state))
    return 'https://open.weixin.qq.com/connect/qrconnect?' + qs.join('&') + '#wechat_redirect'
  }
  if (key === 'qq') {
    qs.push('response_type=code', 'client_id=' + encodeURIComponent(cfg.appId),
      'redirect_uri=' + encodeURIComponent(redirectUri), 'scope=get_user_info', 'state=' + encodeURIComponent(state))
    return 'https://graph.qq.com/oauth2.0/authorize?' + qs.join('&')
  }
  qs.push('app_id=' + encodeURIComponent(cfg.appId), 'scope=auth_user',
    'redirect_uri=' + encodeURIComponent(redirectUri), 'state=' + encodeURIComponent(state))
  return 'https://openauth.alipay.com/oauth2/publicAppAuthorize.htm?' + qs.join('&')
}

// 外部调用恒带超时与异常兜底，绝不拖垮主链路
async function httpText(url, timeoutMs = 5000) {
  const ctrl = new AbortController()
  let timer
  const work = fetch(url, { signal: ctrl.signal, headers: { 'Accept': '*/*' } })
    .then(r => r.text()).catch(() => null)
  const guard = new Promise(resolve => { timer = setTimeout(() => { ctrl.abort(); resolve(null) }, timeoutMs) })
  return Promise.race([work, guard]).finally(() => clearTimeout(timer))
}
function safeJson(text, fallback = {}) {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : fallback } catch (e) { return fallback }
}

function aliSign(params, privateKey) {
  const str = Object.keys(params).filter(k => k !== 'sign' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort().map(k => k + '=' + params[k]).join('&')
  return crypto.createSign('RSA-SHA256').update(str, 'utf8').sign(privateKey, 'base64')
}
async function aliRequest(cfg, method, bizContent = '', authToken = '') {
  const params = {
    app_id: cfg.appId, method, format: 'JSON', charset: 'utf-8', sign_type: 'RSA2',
    timestamp: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '), version: '1.0'
  }
  if (bizContent) params.biz_content = bizContent
  if (authToken) params.auth_token = authToken
  params.sign = aliSign(params, cfg.privateKey)
  const q = Object.keys(params).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&')
  const raw = await httpText(cfg.gateway + '?' + q)
  if (!raw) throw new Error('支付宝授权服务暂时不可用')
  const parsed = safeJson(raw)
  const respKey = method.replace(/\./g, '_') + '_response'
  const body = parsed[respKey] || {}
  if (body.code && body.code !== '10000') throw new Error('支付宝授权失败：' + (body.sub_msg || body.msg || '未知错误'))
  // 验签必须基于原始响应子串，不可重新序列化
  const start = raw.indexOf(respKey)
  if (start > -1 && parsed.sign && cfg.pubKey) {
    const a = raw.indexOf('{', start)
    const b = raw.lastIndexOf('}', raw.lastIndexOf('"sign"'))
    if (a > -1 && b > a) {
      const ok = crypto.createVerify('RSA-SHA256').update(raw.slice(a, b + 1), 'utf8')
        .verify(cfg.pubKey, parsed.sign, 'base64')
      if (!ok) throw new Error('支付宝授权响应验签失败')
    }
  }
  return body
}

async function fetchProfile(key, code, { req } = {}) {
  const { ok, cfg } = resolveProvider(key)
  if (!ok) throw Object.assign(new Error('该第三方登录方式未启用'), { status: 400 })
  if (!code || String(code).length > 512) throw Object.assign(new Error('授权凭证无效，请重新授权'), { status: 400 })
  let out
  if (key === 'wechat_mp' || key === 'wechat_open') {
    const url = 'https://api.weixin.qq.com/sns/oauth2/access_token?appid=' + encodeURIComponent(cfg.appId) +
      '&secret=' + encodeURIComponent(cfg.appSecret) + '&code=' + encodeURIComponent(code) + '&grant_type=authorization_code'
    const d = safeJson(await httpText(url))
    if (!d.openid) throw Object.assign(new Error('微信授权失败：' + (d.errmsg || '凭证无效，请重新授权')), { status: 400 })
    out = { openid: d.openid, unionid: d.unionid || '', nickname: '', avatar: '' }
    if (d.access_token && (key === 'wechat_open' || cfg.scope === 'snsapi_userinfo')) {
      const ui = safeJson(await httpText('https://api.weixin.qq.com/sns/userinfo?access_token=' +
        encodeURIComponent(d.access_token) + '&openid=' + encodeURIComponent(d.openid) + '&lang=zh_CN'))
      out.nickname = String(ui.nickname || '').slice(0, 30)
      out.avatar = String(ui.headimgurl || '').slice(0, 500)
    }
  } else if (key === 'qq') {
    const url = 'https://graph.qq.com/oauth2.0/token?grant_type=authorization_code&client_id=' +
      encodeURIComponent(cfg.appId) + '&client_secret=' + encodeURIComponent(cfg.appKey) +
      '&code=' + encodeURIComponent(code) + '&redirect_uri=' + encodeURIComponent(callbackUrl(key, req))
    const body = String(await httpText(url) || '')
    const token = (body.match(/access_token=([^&]+)/) || [])[1]
    if (!token) throw Object.assign(new Error('QQ 授权失败，请重新授权'), { status: 400 })
    const meRaw = String(await httpText('https://graph.qq.com/oauth2.0/me?access_token=' + encodeURIComponent(token)) || '')
    const me = safeJson(meRaw.replace(/^callback\s*\(/, '').replace(/\);?\s*$/, ''))
    if (!me.openid) throw Object.assign(new Error('QQ 授权失败，未取到身份标识'), { status: 400 })
    out = { openid: me.openid, unionid: '', nickname: '', avatar: '' }
    const ui = safeJson(await httpText('https://graph.qq.com/user/get_user_info?access_token=' +
      encodeURIComponent(token) + '&oauth_consumer_key=' + encodeURIComponent(cfg.appId) + '&openid=' + encodeURIComponent(me.openid)))
    out.nickname = String(ui.nickname || '').slice(0, 30)
    out.avatar = String(ui.figureurl_qq_2 || ui.figureurl_qq_1 || '').slice(0, 500)
  } else {
    const tokenBody = await aliRequest(cfg, 'alipay.system.oauth.token',
      JSON.stringify({ grant_type: 'authorization_code', code }))
    if (!tokenBody.user_id) throw Object.assign(new Error('支付宝授权失败，请重新授权'), { status: 400 })
    out = { openid: tokenBody.user_id, unionid: '', nickname: '', avatar: '' }
    try {
      const info = await aliRequest(cfg, 'alipay.user.info.share', '', tokenBody.access_token)
      out.nickname = String(info.nick_name || '').slice(0, 30)
      out.avatar = String(info.avatar || '').slice(0, 500)
    } catch (e) { /* 未签约会员信息时拿不到资料，不影响登录 */ }
  }
  out.provider = key
  return out
}

// 已绑定 → 返回本站用户；未绑定 → 返回一次性绑定凭证，由登录页补齐手机号与红娘码后完成绑定
function resolveAccount(provider, profile) {
  const row = get('SELECT user_id FROM oauth_accounts WHERE provider=? AND openid=?', [provider, profile.openid])
  if (row) {
    const u = get('SELECT * FROM users WHERE id=? AND status=?', [row.user_id, 'active'])
    if (u) return { user: u, bind_ticket: '' }
  }
  const ticket = signTicket('oauth_bind', {
    provider, openid: profile.openid, unionid: profile.unionid || '',
    nickname: profile.nickname || '', avatar: profile.avatar || ''
  })
  return { user: null, bind_ticket: ticket }
}

function bindToUser(ticket, userId) {
  const d = verifyTicket(ticket, 'oauth_bind')
  if (!d || !d.provider || !d.openid) {
    throw Object.assign(new Error('第三方授权凭证已过期或无效，请重新授权'), { status: 400, code: 'OAUTH_TICKET_INVALID' })
  }
  const u = get('SELECT * FROM users WHERE id=? AND status=?', [userId, 'active'])
  if (!u) throw Object.assign(new Error('账号不存在'), { status: 404 })
  const exists = get('SELECT user_id FROM oauth_accounts WHERE provider=? AND openid=?', [d.provider, d.openid])
  if (exists && exists.user_id !== userId) {
    throw Object.assign(new Error('该第三方账号已绑定其它用户'), { status: 409 })
  }
  const ts = now()
  run(`INSERT INTO oauth_accounts(provider,openid,unionid,user_id,nickname,avatar,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(provider,openid) DO UPDATE SET user_id=excluded.user_id,nickname=excluded.nickname,avatar=excluded.avatar,updated_at=excluded.updated_at`,
    [d.provider, d.openid, d.unionid || '', userId, d.nickname || '', d.avatar || '', ts, ts])
  return get('SELECT * FROM users WHERE id=?', [userId])
}

module.exports = {
  PROVIDER_META, resolveProvider, available, status, signTicket, verifyTicket, callbackUrl,
  buildAuthorizeUrl, fetchProfile, resolveAccount, bindToUser
}
