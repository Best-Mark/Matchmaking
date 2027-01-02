'use strict'
const express = require('express')
const path = require('path')
const fs = require('fs')
const net = require('net')
const config = require('./config')
const { get, run, all } = require('./db')
const { now, uid, escHtml } = require('./utils/helpers')
const { requestOrigin } = require('./utils/origin')
const users = require('./services/users')

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '12mb' })) // 本地图片上传为 base64 JSON，按单图上限放宽并逐路由校验体积
app.use(express.urlencoded({ extended: false }))
const uploadRoute = require('./routes/upload')
const oss = require('./services/oss')
fs.mkdirSync(uploadRoute.uploadDir(), { recursive: true }) // 启动自愈：上传目录缺失自动补
oss.initOssSynced()
// /uploads 四级降级：OSS 优先 302 → 本地直出 → 本地缺失再跳 OSS → 404；云端异常绝不拖垮静态服务
app.use('/uploads', (req, res, next) => {
  try {
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : ''
    const target = oss.redirectUrl(req, query)
    if (target) return res.redirect(302, target)
  } catch (e) { /* 降级本地 */ }
  next()
})
app.use('/uploads', express.static(uploadRoute.uploadDir(), { maxAge: '7d', fallthrough: true }))
app.use('/uploads', async (req, res, next) => {
  try {
    const target = await oss.existsInOss(req)
    if (target) {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : ''
      return res.redirect(302, target + (query ? (target.includes('?') ? '&' : '?') + query : ''))
    }
  } catch (e) { /* 降级 404 */ }
  res.status(404).json({ error: '图片不存在' })
})

// 自愈种子：幂等创建初始平台管理员与红娘账号（业务角色仅 matchmaker；is_admin 为运维权限）
function seedAccounts() {
  const ts = now()
  const seeds = [
    { phone: '13800000000', role: 'matchmaker', is_admin: 1, nickname: '平台管理员', password: 'admin123456', code: 'M0000012' },
    { phone: '13900000000', role: 'matchmaker', is_admin: 0, nickname: '红娘·林老师', password: 'matchmaker123', code: 'M0000024' },
    { phone: '13900000001', role: 'matchmaker', is_admin: 0, nickname: '红娘·陈老师', password: 'matchmaker123', code: 'M0000036' }
  ]
  for (const s of seeds) {
    const exists = get('SELECT id FROM users WHERE phone=?', [s.phone])
    if (!exists) {
      const id = uid('u_')
      run(`INSERT INTO users(id,phone,password_hash,role,is_admin,status,nickname,invite_code,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`, [id, s.phone, require('./utils/auth').hashPassword(s.password),
        s.role, s.is_admin, 'active', s.nickname, s.code, ts, ts])
      users.ensureProfile(id)
      users.ensureCrm(id)
    }
  }
}
seedAccounts()

app.get('/api/health', (req, res) => res.json({ ok: true, ts: now(), origin: requestOrigin(req) }))
app.get('/api/meta', (req, res) => {
  const settings = require('./services/settings')
  res.json({
    origin: requestOrigin(req), name: '同城缘 · 严肃婚恋相亲',
    seeker_distribution_enabled: settings.flag('seeker_distribution_enabled'),
    guest_mode_enabled: settings.guestMode(),
    oauth_channels: require('./services/oauth').available(),
    pay_public: require('./services/payment').publicStatus(),
    profile_options: require('./services/profile').profileOptions()
  })
})

app.use('/api/personality', require('./routes/personality'))
app.use('/api/auth', require('./routes/auth'))
app.use('/api/profile', require('./routes/profile'))
app.use('/api/discover', require('./routes/discover'))
app.use('/api/geo', require('./routes/geo'))
app.use('/api/upload', uploadRoute)
app.use('/api/access', require('./routes/access'))
app.use('/api/gifts', require('./routes/gifts'))
app.use('/api/match', require('./routes/match'))
app.use('/api/membership', require('./routes/membership'))
app.use('/api/feed', require('./routes/feed'))
app.use('/api/admin', require('./routes/admin'))
app.use('/api/org', require('./routes/org'))
app.use('/api/notifications', require('./routes/notifications'))
app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }))

// 产出静态构建由服务端 serve，SEO og:url 动态域名
const distDir = path.join(__dirname, '..', '..', 'client', 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get('*', (req, res) => {
    const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8')
    const origin = requestOrigin(req)
    const og = `<meta property="og:url" content="${escHtml(origin + req.originalUrl)}" />`
    res.type('html').send(html.replace('</head>', og + '</head>'))
  })
}

app.use((err, req, res, next) => {
  const status = err.status || 500
  if (status >= 500) console.error('[server error]', err)
  res.status(status).json({ error: status >= 500 ? '服务暂时不可用，请稍后重试' : (err.message || '请求失败'), code: err.code || '' })
})

// 端口自适应配套：Linux 下额外监听固定 Unix 套接字，Nginx 反代绑套接字即不受 TCP 端口顺延影响
function unixSocketPath() { return path.join(config.DATA_DIR, 'matchmaking.sock') }
function socketAlive(file) {
  return new Promise(resolve => {
    const c = net.createConnection(file)
    let done = false
    const fin = v => { if (!done) { done = true; c.destroy(); resolve(v) } }
    c.setTimeout(500, () => fin(false))
    c.once('connect', () => fin(true))
    c.once('error', () => fin(false))
  })
}
async function listenUnixSocket() {
  if (process.platform === 'win32') return ''
  const file = unixSocketPath()
  try {
    if (fs.existsSync(file) && await socketAlive(file)) return file
    if (fs.existsSync(file)) fs.unlinkSync(file)
    const srv = app.listen(file, () => {
      try { fs.chmodSync(file, 0o666) } catch (e) { /* Nginx 组权限由目录控制 */ }
      console.log('[matchmaking] Unix socket ready: ' + file)
    })
    srv.on('error', e => console.warn('[matchmaking] Unix socket 不可用（TCP 仍正常）:', e.message))
    const cleanup = () => { try { fs.unlinkSync(file) } catch (e) {} }
    process.once('exit', cleanup)
    process.once('SIGTERM', cleanup)
    process.once('SIGINT', cleanup)
  } catch (e) { console.warn('[matchmaking] Unix socket 初始化失败（TCP 仍正常）:', e.message) }
  return file
}

if (require.main === module || process.env.START_SERVER === '1') {
  const directDates = require('./services/direct-dates')
  const access = require('./services/access')
  // 启动自愈：扫描超时未回应的直接约见申请并关闭（旧预扣赠礼原路退还），同时兜底红娘面约见各节点超时
  const expireJob = () => {
    try {
      const n = directDates.settleAll()
      if (n > 0) console.log('[matchmaking] settled direct dates:', n)
    } catch (e) { console.error('[matchmaking] expirePending failed:', e.message) }
    try {
      const m = access.expireArrangements()
      if (m > 0) console.log('[matchmaking] settled arrangements:', m)
    } catch (e) { console.error('[matchmaking] expireArrangements failed:', e.message) }
  }
  expireJob()
  const timer = setInterval(expireJob, 5 * 60 * 1000)
  if (typeof timer.unref === 'function') timer.unref()
  // 启动自愈：认证到期定时扫描与幂等提醒（更新材料后自动恢复权益，绝不触及订单/礼遇值/会员）
  const verifyJob = () => {
    try {
      const r = require('./services/verify-expiry').scan()
      if (r.notified > 0) console.log('[matchmaking] verify expiry notices:', r.notified)
    } catch (e) { console.error('[matchmaking] verify expiry scan failed:', e.message) }
  }
  verifyJob()
  const verifyTimer = setInterval(verifyJob, 60 * 60 * 1000)
  if (typeof verifyTimer.unref === 'function') verifyTimer.unref()
  // 启动自愈：只读账目守恒自检（异常只记风险日志，绝不自动改账）
  try {
    const check = require('./services/risk-log').selfCheck()
    if (!check.ok) console.warn('[matchmaking] 账目自检发现异常:', JSON.stringify(check).slice(0, 300))
  } catch (e) { console.error('[matchmaking] 账目自检失败:', e.message) }
  app.listen(config.PORT, '0.0.0.0', () => {
    const updater = require('./services/updater')
    console.log('[matchmaking] listening on http://localhost:' + config.PORT + ' DATA_DIR=' + config.DATA_DIR +
      ' commit=' + updater.runningCommit() + ' v' + updater.currentVersion())
    if (updater.needsRestart()) console.warn('[matchmaking] 磁盘代码已更新但运行进程仍是旧 commit，请在后台重启服务或执行 pm2 restart matchmaking')
    updater.startAutoUpdateLoop()
    try { require('./services/rankings').syncQuiet() } catch (e) { console.error('[matchmaking] 榜单初始化失败:', e.message) }
    listenUnixSocket()
  })
}

module.exports = app
module.exports.unixSocketPath = unixSocketPath
