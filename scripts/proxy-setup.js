'use strict'
// 手动/幂等重配 Nginx 反代：node scripts/proxy-setup.js（--check 仅检测不改动）
const path = require('path')
const E = require('./lib/env')
const N = require('./lib/nginx')

function resolveTarget() {
  const values = E.readEnvValues()
  const dataDir = path.isAbsolute(values.DATA_DIR || '') ? values.DATA_DIR : path.resolve(E.SERVER_DIR, values.DATA_DIR || './data')
  return {
    port: Number(process.env.PORT || values.PORT || 3000),
    socketPath: process.platform === 'win32' ? '' : path.join(dataDir, 'matchmaking.sock'),
    root: E.ROOT
  }
}

const checkOnly = process.argv.includes('--check')
const target = resolveTarget()
async function main() {
  if (checkOnly) {
    const configs = N.siteConfigs()
    console.log('[proxy] Nginx 配置目录：' + N.BT_VHOST + '（' + configs.length + ' 个站点）')
    console.log('[proxy] 目标：' + (target.socketPath ? 'http://unix:' + target.socketPath + ':/' : 'http://127.0.0.1:' + target.port))
    console.log('[proxy] 仅检测模式，未改动文件')
    return
  }
  const r = await N.autoConfigure(target)
  console.log('[proxy] ' + (r.ok ? '✓' : '!') + ' ' + (r.reason || r.action))
  if (r.files.length) console.log('[proxy] 已更新：' + r.files.join(', '))
  if (!r.ok) process.exitCode = 1
}
main().catch(e => { console.error('[proxy] 异常：', e.message); process.exitCode = 1 })
