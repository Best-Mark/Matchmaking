'use strict'
// 支付参数唯一真相源（参照 MShop payment_config / payMethods / payCert 范式）
// 约定：各渠道独立开关 + 独立必填参数；证书落盘 server/src/certs 且只存相对路径；
// 密钥只写不回显；任一真实通道参数配齐即关闭演示免单；回调地址按动态域名推导，绝不写死。
const fs = require('fs')
const path = require('path')
const config = require('../config')
const settings = require('./settings')

const SRC_ROOT = path.resolve(__dirname, '..') // server/src
// 证书与数据库同驻 DATA_DIR/certs（不挂在 /uploads 静态目录下，公网不可下载）；迁移数据目录即一起迁移
const CERT_DIR = path.join(config.DATA_DIR, 'certs')

const CERT_TYPES = {
  wx_private_key: {
    file: 'apiclient_key.pem', cfgKey: 'pay_wechat_private_key_path',
    label: '微信商户私钥', mark: /-----BEGIN (RSA )?PRIVATE KEY-----/
  },
  wx_api_cert: {
    file: 'apiclient_cert.pem', cfgKey: '',
    label: '微信商户 API 证书', mark: /-----BEGIN CERTIFICATE-----/
  },
  wx_public_key: {
    file: 'wechatpay_platform_cert.pem', cfgKey: 'pay_wechat_public_key_path',
    label: '微信平台证书/支付公钥', mark: /-----BEGIN (CERTIFICATE|PUBLIC KEY)-----/
  }
}

const CHANNELS = [
  {
    key: 'wechat', label: '微信支付 V3', enabledKey: 'pay_wechat_enabled',
    params: [
      ['pay_wechat_app_id', 'AppID'], ['pay_wechat_mch_id', '商户号 MchID'],
      ['pay_wechat_api_v3_key', 'APIv3 密钥'], ['pay_wechat_serial_no', '证书序列号'],
      ['pay_wechat_private_key_path', '商户私钥'],
      ['pay_wechat_public_key_id', '支付公钥 ID'], ['pay_wechat_public_key_path', '平台证书/公钥']
    ]
  },
  {
    key: 'alipay', label: '支付宝开放平台', enabledKey: 'pay_alipay_enabled',
    params: [
      ['pay_alipay_app_id', 'AppID'], ['pay_alipay_private_key', '应用私钥'],
      ['pay_alipay_pub_key', '支付宝公钥']
    ]
  }
]

function toRelCertPath(abs) {
  const s = String(abs || '').replace(/\\/g, '/')
  const idx = s.indexOf('certs/')
  return idx >= 0 ? s.slice(idx) : s
}

// 部署目录迁移或老配置残留绝对路径时按 certs/ 尾部自愈重定位
function resolveCertPath(p) {
  let s = String(p || '').trim().replace(/\\/g, '/')
  if (!s) return ''
  const firstExists = base => {
    try { return fs.existsSync(path.resolve(base, s)) } catch (e) { return false }
  }
  for (const base of [config.DATA_DIR, SRC_ROOT, path.resolve(SRC_ROOT, '..'), process.cwd()]) {
    if (firstExists(base)) return path.resolve(base, s)
  }
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) {
    const idx = s.indexOf('certs/')
    if (idx >= 0) {
      const tail = s.slice(idx)
      for (const base of [config.DATA_DIR, SRC_ROOT, path.resolve(SRC_ROOT, '..'), process.cwd()]) {
        const cand = path.resolve(base, tail)
        try { if (fs.existsSync(cand)) return cand } catch (e) {}
      }
    }
  }
  return path.resolve(SRC_ROOT, s)
}

function statFile(abs) {
  try {
    const st = fs.statSync(abs)
    return { exists: true, size: st.size, updated_at: st.mtime.toISOString().slice(0, 16).replace('T', ' ') }
  } catch (e) { return { exists: false, size: 0, updated_at: '' } }
}

function certStatus() {
  return Object.keys(CERT_TYPES).map(type => {
    const meta = CERT_TYPES[type]
    const saved = meta.cfgKey ? settings.cfg(meta.cfgKey, '') : ''
    const rel = saved ? toRelCertPath(saved) : 'certs/' + meta.file
    const st = statFile(resolveCertPath(rel))
    return {
      type, label: meta.label, path: rel, configured: !!saved,
      exists: st.exists, size: st.size, updated_at: st.updated_at
    }
  })
}

function uploadCert(type, buffer, originalName = '') {
  const meta = CERT_TYPES[type]
  if (!meta) throw Object.assign(new Error('证书类型无效'), { status: 400 })
  if (!buffer || !Buffer.isBuffer(buffer) || !buffer.length) {
    throw Object.assign(new Error('请先选择证书文件'), { status: 400 })
  }
  if (buffer.length > 64 * 1024) throw Object.assign(new Error('证书文件不能超过 64KB'), { status: 400 })
  if (/\.(pem|key|crt|cer|txt)$/i.test(String(originalName || '')) === false) {
    throw Object.assign(new Error('请选择 .pem / .key / .crt / .cer 证书文件'), { status: 400 })
  }
  const text = buffer.toString('utf8')
  if (!meta.mark.test(text)) {
    throw Object.assign(new Error('这不像是' + meta.label + '文件（未找到 PEM 标记）'), { status: 400 })
  }
  try { fs.mkdirSync(CERT_DIR, { recursive: true, mode: 0o700 }) } catch (e) {}
  const abs = path.join(CERT_DIR, meta.file)
  fs.writeFileSync(abs, buffer, { mode: 0o600 })
  try { fs.chmodSync(abs, 0o600) } catch (e) {}
  const rel = 'certs/' + meta.file
  if (meta.cfgKey) settings.set(meta.cfgKey, rel)
  return certStatus().find(c => c.type === type)
}

// 裸 Base64 密钥补成标准 PEM（支付宝后台导出常不带 BEGIN/END 与换行）
function toPem(body, kind = 'private') {
  const s = String(body || '').trim()
  if (!s) return ''
  if (s.includes('BEGIN')) return s
  const wrapped = s.replace(/(.{64})/g, '$1\n')
  return kind === 'private'
    ? '-----BEGIN PRIVATE KEY-----\n' + wrapped + '\n-----END PRIVATE KEY-----'
    : '-----BEGIN PUBLIC KEY-----\n' + wrapped + '\n-----END PUBLIC KEY-----'
}

function loadConfig() {
  const c = k => String(settings.cfg(k, '') || '').trim()
  return {
    wechat: {
      enabled: settings.flag('pay_wechat_enabled'),
      appId: c('pay_wechat_app_id'), mchId: c('pay_wechat_mch_id'),
      apiV3Key: c('pay_wechat_api_v3_key'), serialNo: c('pay_wechat_serial_no'),
      privateKeyPath: resolveCertPath(c('pay_wechat_private_key_path')),
      publicKeyId: c('pay_wechat_public_key_id'),
      publicKeyPath: resolveCertPath(c('pay_wechat_public_key_path'))
    },
    alipay: {
      enabled: settings.flag('pay_alipay_enabled'),
      appId: c('pay_alipay_app_id'),
      privateKey: toPem(c('pay_alipay_private_key'), 'private'),
      pubKey: toPem(c('pay_alipay_pub_key'), 'public'),
      gateway: c('pay_alipay_gateway') || 'https://openapi.alipay.com/gateway.do'
    },
    custom: {
      enabled: settings.flag('provider_pay_enabled', 'PROVIDER_PAY_ENABLED'),
      url: settings.providerUrl('provider_pay_url', 'PAY_PROVIDER_URL'),
      key: settings.cfg('provider_pay_key', ''),
      notifySecret: c('pay_notify_secret') || settings.cfg('provider_pay_notify_secret', '')
    }
  }
}

// 参数配齐判定：只看参数、不看开关（与 MShop experienceMode 同理，防止「关掉开关=全场免单」）
function channelStatus() {
  const conf = loadConfig()
  const certs = certStatus()
  return CHANNELS.map(ch => {
    const c = conf[ch.key]
    const missing = []
    for (const [k, label] of ch.params) {
      const val = settings.cfg(k, '')
      if (!String(val || '').trim()) missing.push(label)
    }
    // 证书路径还必须真实可读，避免迁移目录后 ENOENT 才发现
    if (ch.key === 'wechat') {
      for (const [k, label] of [['pay_wechat_private_key_path', '商户私钥文件'], ['pay_wechat_public_key_path', '平台证书/公钥文件']]) {
        const p = settings.cfg(k, '')
        if (p && !statFile(resolveCertPath(p)).exists && !missing.includes(label)) missing.push(label + '缺失')
      }
      if (c.privateKeyPath && statFile(c.privateKeyPath).exists && !/PRIVATE KEY/.test(
        (() => { try { return fs.readFileSync(c.privateKeyPath, 'utf8') } catch (e) { return '' } })())) {
        if (!missing.includes('商户私钥 PEM 内容无效')) missing.push('商户私钥 PEM 内容无效')
      }
    }
    const paramsReady = !missing.length
    return {
      key: ch.key, label: ch.label, enabled: c.enabled,
      params_ready: paramsReady, ready: paramsReady && c.enabled, missing
    }
  })
}

function status() {
  const channels = channelStatus()
  const conf = loadConfig()
  const customReady = !!conf.custom.enabled && !!conf.custom.url
  const paramsConfigured = channels.some(c => c.params_ready) || customReady
  return {
    channels, certs: certStatus(),
    custom_gateway_ready: customReady,
    notify_path: '/api/membership/notify',
    // 仅当「全部真实通道参数均未配齐」才允许演示支付桩（MShop 资损防线）
    experience_mode: !paramsConfigured,
    available_methods: channels.filter(c => c.ready).map(c => c.key)
  }
}

// 公开状态：只下发布尔位与可用渠道，绝不下发 AppID/商户号/密钥/证书路径
function publicStatus() {
  const st = status()
  return {
    experience_mode: st.experience_mode,
    channels: st.channels.map(c => ({ key: c.key, label: c.label, enabled: c.enabled, ready: c.ready })),
    methods: st.available_methods
  }
}

// 下单渠道闸门：真实通道已配置时严禁降级 mock 免单，且禁用未开启/未配齐的渠道
function assertChannel(channel) {
  const st = status()
  const ch = String(channel || 'mock').trim().toLowerCase()
  if (st.experience_mode) {
    if (ch === 'mock' || ch === 'custom' || st.channels.some(c => c.key === ch)) return { channel: 'mock', mode: 'experience' }
    throw Object.assign(new Error('支付方式无效'), { status: 400 })
  }
  if (ch === 'mock') {
    // 兼容历史前端默认传 mock：若已接入自定义支付网关，则路由到该真实网关，绝不降级免单
    if (st.custom_gateway_ready) return { channel: 'custom', mode: 'custom' }
    throw Object.assign(new Error('已配置真实支付参数，演示免单模式已关闭，请通过正式支付渠道完成付款'), { status: 403, code: 'MOCK_DISABLED' })
  }
  if (ch === 'custom') {
    if (!st.custom_gateway_ready) throw Object.assign(new Error('自定义支付网关未启用'), { status: 403 })
    return { channel: 'custom', mode: 'custom' }
  }
  const hit = st.channels.find(c => c.key === ch)
  if (!hit || !hit.ready) {
    throw Object.assign(new Error('该支付渠道未启用或参数未配齐：' + (hit ? hit.missing.join('、') : '渠道无效')), { status: 403, code: 'PAY_CHANNEL_UNAVAILABLE' })
  }
  return { channel: ch, mode: 'real' }
}

// 后台配置自检：只报缺失项与证书可读性，不回显任何密钥
function probe() {
  const st = status()
  const checks = st.channels.map(c => ({
    name: c.label, ok: c.ready, configured: c.params_ready, enabled: c.enabled,
    detail: c.ready ? '参数已配齐且已启用' : (c.params_ready ? '参数已配齐，开关未启用' : '待补参数：' + c.missing.join('、'))
  }))
  const certChecks = st.certs.filter(x => x.configured).map(x => ({
    name: x.label, ok: x.exists, configured: true,
    detail: x.exists ? (x.path + ' · ' + x.size + ' bytes · ' + x.updated_at) : (x.path + ' 文件缺失，请重新上传')
  }))
  return {
    ok: st.experience_mode || st.available_methods.length > 0 || st.custom_gateway_ready,
    experience_mode: st.experience_mode,
    available_methods: st.available_methods,
    notify_path: st.notify_path,
    checks: checks.concat(certChecks),
    elapsed_ms: 0
  }
}

module.exports = {
  CERT_DIR, CERT_TYPES, CHANNELS, toRelCertPath, resolveCertPath, certStatus, uploadCert, toPem,
  loadConfig, channelStatus, status, publicStatus, assertChannel, probe
}
