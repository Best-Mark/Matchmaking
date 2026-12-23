'use strict'
const express = require('express')
const path = require('path')
const fs = require('fs')
const config = require('./config')
const { get, run, all } = require('./db')
const { now, uid, escHtml } = require('./utils/helpers')
const { requestOrigin } = require('./utils/origin')
const users = require('./services/users')

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: false }))

// 自愈种子：幂等创建初始管理员/红娘账号（仅首次，绝不覆盖已改密码）
function seedAccounts() {
  const ts = now()
  const seeds = [
    { phone: '13800000000', role: 'admin', nickname: '平台管理员', password: 'admin123456' },
    { phone: '13900000000', role: 'matchmaker', nickname: '红娘·林老师', password: 'matchmaker123' }
  ]
  for (const s of seeds) {
    const exists = get('SELECT id FROM users WHERE phone=?', [s.phone])
    if (!exists) {
      const id = uid('u_')
      const inviteCode = 'A' + id.slice(2, 10).toUpperCase()
      run(`INSERT INTO users(id,phone,password_hash,role,status,nickname,invite_code,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?)`, [id, s.phone, require('./utils/auth').hashPassword(s.password),
        s.role, 'active', s.nickname, inviteCode, ts, ts])
      users.ensureProfile(id)
      users.ensureCrm(id)
    }
  }
}
seedAccounts()

app.get('/api/health', (req, res) => res.json({ ok: true, ts: now(), origin: requestOrigin(req) }))
app.get('/api/meta', (req, res) => res.json({ origin: requestOrigin(req), name: '同城缘 · 严肃婚恋相亲' }))

app.use('/api/auth', require('./routes/auth'))
app.use('/api/profile', require('./routes/profile'))
app.use('/api/discover', require('./routes/discover'))
app.use('/api/interaction', require('./routes/interaction'))
app.use('/api/match', require('./routes/match'))
app.use('/api/membership', require('./routes/membership'))
app.use('/api/feed', require('./routes/feed'))
app.use('/api/admin', require('./routes/admin'))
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

if (require.main === module || process.env.START_SERVER === '1') {
  app.listen(config.PORT, '0.0.0.0', () => {
    console.log('[matchmaking] listening on http://localhost:' + config.PORT + ' DATA_DIR=' + config.DATA_DIR)
  })
}

module.exports = app
