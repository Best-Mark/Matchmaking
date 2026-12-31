'use strict'
// 启动包装器：先自愈环境/构建/端口，再加载 server/src/app.js 监听
const path = require('path')
const { spawn } = require('child_process')
const E = require('./lib/env')

process.env.START_SERVER = '1'

async function main() {
  const env = E.ensureEnvFile()
  const values = env.values
  const dataDir = path.isAbsolute(values.DATA_DIR || '') ? values.DATA_DIR : path.resolve(E.SERVER_DIR, values.DATA_DIR || './data')
  const writable = E.checkWritableDir(dataDir)
  if (!writable.ok) {
    console.error('[start] 数据目录不可写：' + writable.error)
    process.exit(1)
  }
  if (env.generated || env.secret_regenerated) {
    console.log('[start] ' + (env.generated ? '已生成 .env 与随机 TOKEN_SECRET' : '已轮换弱 TOKEN_SECRET'))
  }

  if (E.isStaleBuild()) {
    console.log('[start] 前端构建缺失或源码有更新，自动构建…')
    const inv = E.npmInvocation(E.CLIENT_DIR, ['run', 'build'])
    const r = await E.runCommand(inv.cmd, inv.args,
      { cwd: E.ROOT, timeoutMs: 300000, env: E.cleanNpmEnv(), shell: inv.shell })
    if (!r.ok) {
      console.error('[start] 前端构建失败：' + (r.output.split('\n').slice(-6).join(' | ') || 'exit ' + r.code))
      process.exit(1)
    }
    console.log('[start] 前端构建完成')
  }

  const preferred = Number(process.env.PORT || values.PORT || 3000)
  const portInfo = await E.resolvePort(preferred)
  if (portInfo.mode === 'reuse') {
    console.log('[start] 端口 ' + portInfo.port + ' 上已有本项目服务运行，直接复用：http://localhost:' + portInfo.port)
    return
  }
  if (portInfo.mode === 'conflict') {
    console.error('[start] 端口 ' + preferred + ' 起连续 20 个端口均被占用，请手动设定 PORT 后重启')
    process.exit(1)
  }
  if (portInfo.mode === 'shifted') {
    const explicitPort = !!process.env.PORT
    console.warn('[start] 端口 ' + portInfo.shifted_from + ' 被其它程序占用，自动顺延至 ' + portInfo.port)
    process.env.PORT = String(portInfo.port)
    if (!explicitPort) E.setEnvKey(env.path, 'PORT', String(portInfo.port))
  }
  require('../server/src/app')
}

if (!E.checkNodeRuntime().ok) {
  E.ensureNodeRuntime().then(r => {
    if (!r.ok) { console.error('[start] 运行时自愈失败：' + r.reason); process.exit(1); return }
    console.log('[start] 已切换到项目内兼容 Node：' + r.execPath)
    const child = spawn(r.execPath, [__filename, ...process.argv.slice(2)], { cwd: E.ROOT, stdio: 'inherit', env: E.cleanNpmEnv() })
    child.on('exit', code => process.exit(code || 0))
  }).catch(e => { console.error('[start] 运行时自愈异常：', e.message); process.exit(1) })
} else {
  main().catch(e => { console.error('[start] 启动自检失败：', e.message); process.exit(1) })
}
