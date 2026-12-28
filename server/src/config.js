'use strict'
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')

// 唯一真相源：环境变量 > 本地 .env > 默认值
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env')
  if (!fs.existsSync(envPath)) return
  const text = fs.readFileSync(envPath, 'utf8')
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!m) continue
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
  }
}
loadEnv()

// 启动兜底：即便跳过安装脚本，也保证密钥与目录可用（自愈健壮）
const port = Number(process.env.PORT || 3000)
const secret = process.env.TOKEN_SECRET || ''
const safeSecret = (secret.length >= 24 && !/^(change-me|matchmaking-dev-secret)/i.test(secret))
  ? secret : crypto.randomBytes(32).toString('hex')
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data')

module.exports = {
  PORT: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 3000,
  DATA_DIR: path.isAbsolute(dataDir) ? dataDir : path.resolve(__dirname, '..', dataDir),
  // 仅本地/内网开发兜底，生产由 origin.js 按请求动态推导
  BASE_URL: process.env.BASE_URL || 'http://localhost:5173',
  TOKEN_SECRET: safeSecret,
  TOKEN_TTL: 30 * 24 * 3600,
  // 外部第三方能力接入点统一由后台 config 表管理（见 services/settings.js GROUPS）
  // 这里仅保留环境变量兜底，方便部署脚本注入；后台配置优先
  EXTERNAL_TIMEOUT_MS: Number(process.env.EXTERNAL_TIMEOUT_MS || 6000),
  DAILY_GREETING_FREE: 10,
  NEARBY_DEFAULT_KM: 5
}
