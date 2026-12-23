'use strict'
const path = require('path')
const fs = require('fs')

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

module.exports = {
  PORT: Number(process.env.PORT || 3000),
  DATA_DIR: process.env.DATA_DIR || path.join(__dirname, '..', 'data'),
  // 仅本地/内网开发兜底，生产由 origin.js 按请求动态推导
  BASE_URL: process.env.BASE_URL || 'http://localhost:5173',
  TOKEN_SECRET: process.env.TOKEN_SECRET || 'matchmaking-dev-secret-change-in-prod',
  TOKEN_TTL: 30 * 24 * 3600,
  // 外部第三方能力（实名/活体/学信网/支付）接入点，缺省为内置桩
  VERIFY_PROVIDER_URL: process.env.VERIFY_PROVIDER_URL || '',
  PAY_PROVIDER_URL: process.env.PAY_PROVIDER_URL || '',
  EXTERNAL_TIMEOUT_MS: Number(process.env.EXTERNAL_TIMEOUT_MS || 6000),
  DAILY_GREETING_FREE: 10,
  NEARBY_DEFAULT_KM: 5
}
