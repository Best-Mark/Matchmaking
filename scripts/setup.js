'use strict'
// 仓库安装一键环境检测与自愈配置：npm install 自动执行，也可 npm run setup 重复运行
// 支持 --check（只检测不改动）、--force（强制重建前端）、--quiet（静默）
const path = require('path')
const { spawn } = require('child_process')
const E = require('./lib/env')
const N = require('./lib/nginx')

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const forceBuild = args.includes('--force')
const quiet = args.includes('--quiet')
const log = (icon, msg) => { if (!quiet) console.log('[setup] ' + icon + ' ' + msg) }

function resolveDataDir(values) {
  return path.isAbsolute(values.DATA_DIR || '') ? values.DATA_DIR : path.resolve(E.SERVER_DIR, values.DATA_DIR || './data')
}

async function installPrefix(dir, label) {
  const inv = E.npmInvocation(dir, ['install', '--no-audit', '--no-fund'])
  const r = await E.runCommand(inv.cmd, inv.args,
    { cwd: E.ROOT, timeoutMs: 300000, env: E.cleanNpmEnv(), shell: inv.shell })
  if (!r.ok) {
    log('✗', label + ' 依赖安装失败：' + (r.output.split('\n').slice(-6).join(' | ') || 'exit ' + r.code))
    return false
  }
  log('✓', label + ' 依赖安装完成')
  return true
}

async function main() {
  log('·', '开始检测运行环境' + (checkOnly ? '（仅检测）' : ''))
  let ok = true

  const node = E.checkNodeRuntime()
  if (node.ok) log('✓', 'Node ' + node.node + '（要求 >= ' + node.required + '，node:sqlite 可用）')
  else { ok = false; for (const e of node.errors) log('✗', e) }

  // .env 自愈：缺失则从 .env.example 生成并写随机 TOKEN_SECRET；弱口令自动轮换
  let envInfo, values
  if (checkOnly) {
    values = E.readEnvValues()
    const exists = require('fs').existsSync(E.ENV_PATH)
    log(exists ? '✓' : '!', exists ? (E.isWeakSecret(values.TOKEN_SECRET) ? '.env 存在但 TOKEN_SECRET 需轮换' : '.env 已就绪（密钥已配置）') : '缺少 server/.env，安装时将自动生成随机密钥')
    if (exists && E.isWeakSecret(values.TOKEN_SECRET)) ok = false
  } else {
    envInfo = E.ensureEnvFile()
    values = envInfo.values
    if (envInfo.generated) log('✓', '已生成 server/.env 与随机 TOKEN_SECRET')
    else if (envInfo.secret_regenerated) log('✓', '已轮换 server/.env 中的弱 TOKEN_SECRET')
    else log('✓', 'server/.env 已就绪（密钥已配置）')
  }

  const dataDir = resolveDataDir(values)
  const writable = E.checkWritableDir(dataDir)
  if (writable.ok) log('✓', '数据目录可写：' + dataDir)
  else { ok = false; log('✗', '数据目录不可写：' + writable.error) }

  const serverMissing = E.checkDeps(E.SERVER_DIR, ['express/package.json', 'sharp/package.json', 'tesseract.js/package.json', '@tesseract.js-data/chi_sim/package.json', 'ali-oss/package.json', 'cos-nodejs-sdk-v5/package.json'])
  const clientMissing = E.checkDeps(E.CLIENT_DIR, ['vue/package.json', 'vue-router/package.json', 'vite/package.json', '@vitejs/plugin-vue/package.json'])
  if (checkOnly) {
    log(serverMissing.length ? '!' : '✓', serverMissing.length ? ('服务端依赖缺失：' + serverMissing.join('、')) : '服务端依赖已安装')
    log(clientMissing.length ? '!' : '✓', clientMissing.length ? ('前端依赖缺失：' + clientMissing.join('、')) : '前端依赖已安装')
    if (serverMissing.length || clientMissing.length) ok = false
  } else {
    if (serverMissing.length) { if (!(await installPrefix(E.SERVER_DIR, '服务端'))) ok = false }
    else log('✓', '服务端依赖已安装')
    if (clientMissing.length) { if (!(await installPrefix(E.CLIENT_DIR, '前端'))) ok = false }
    else log('✓', '前端依赖已安装')
  }

  // sharp 原生二进制与 SQLite 自愈迁移/种子验证
  const sharp = E.verifySharp()
  if (sharp.ok) log('✓', 'sharp 图像处理可用（模糊照片与照片质量校验）')
  else { ok = false; log('✗', 'sharp 加载失败：' + sharp.error) }

  const ocr = E.verifyOcr()
  if (ocr.ok) log('✓', '本地中文 OCR 可用（认证材料离线识别）')
  else { ok = false; log('✗', '本地 OCR 不可用：' + ocr.error) }

  const oss = E.verifyOss()
  if (oss.ok) log('✓', '对象存储 SDK 可用（阿里云 OSS / 腾讯云 COS）')
  else { ok = false; log('✗', '对象存储 SDK 不可用：' + oss.error) }

  if (writable.ok && !checkOnly) {
    const db = E.verifyDatabase(dataDir)
    if (db.ok) log('✓', 'SQLite 自愈迁移完成，配置种子 ' + db.seeds + ' 项')
    else { ok = false; log('✗', '数据库初始化失败：' + db.error) }
  }

  const stale = E.isStaleBuild()
  if (checkOnly) {
    log(stale ? '!' : '✓', stale ? '前端构建缺失或源码有更新，安装时将自动构建' : '前端构建已是最新')
    if (stale) ok = false
  } else if (stale || forceBuild) {
    const inv = E.npmInvocation(E.CLIENT_DIR, ['run', 'build'])
    const r = await E.runCommand(inv.cmd, inv.args,
      { cwd: E.ROOT, timeoutMs: 300000, env: E.cleanNpmEnv(), shell: inv.shell })
    if (!r.ok) { ok = false; log('✗', '前端构建失败：' + (r.output.split('\n').slice(-6).join(' | ') || 'exit ' + r.code)) }
    else log('✓', '前端构建完成（client/dist）')
  } else {
    log('✓', '前端构建已是最新')
  }

  // 端口检测：本项目已运行则复用，被其它程序占用则顺延并写回 .env（尊重显式环境变量 PORT）
  const preferred = Number(process.env.PORT || values.PORT || 3000)
  const portInfo = await E.resolvePort(preferred)
  if (portInfo.mode === 'reuse') {
    log('✓', '端口 ' + portInfo.port + ' 已是本项目实例，可直接访问 http://localhost:' + portInfo.port)
  } else if (portInfo.mode === 'shifted') {
    if (process.env.PORT) {
      log('!', '环境变量 PORT=' + process.env.PORT + ' 已被占用，本次启动将使用 ' + portInfo.port)
    } else if (!checkOnly) {
      E.setEnvKey(envInfo.path, 'PORT', String(portInfo.port))
      log('✓', '端口 ' + portInfo.shifted_from + ' 被占用，已自动顺延并将 PORT=' + portInfo.port + ' 写入 .env')
    } else {
      log('!', '端口 ' + portInfo.shifted_from + ' 被占用，安装时将自动顺延至 ' + portInfo.port)
    }
  } else if (portInfo.mode === 'conflict') {
    ok = false
    log('✗', '端口 ' + preferred + ' 起连续 20 个端口均被占用，请手动设置 PORT')
  } else {
    log('✓', '端口 ' + portInfo.port + ' 空闲')
  }

  // Nginx 环境自愈：宝塔站点自动写入反代并校验重载；非宝塔/非 root 时仅提示，不阻断安装
  if (!checkOnly) {
    const proxy = await N.autoConfigure({
      port: portInfo.port,
      socketPath: process.platform === 'win32' ? '' : path.join(dataDir, 'matchmaking.sock'),
      root: E.ROOT
    })
    if (proxy.ok) log('✓', 'Nginx 反代：' + proxy.reason + '（' + proxy.target + '）')
    else if (proxy.detected) log('!', 'Nginx 自动配置未生效：' + proxy.reason)
  }

  // 进程托管与 Git 远端自愈：pm2 缺失尽力补装；仓库缺 origin 自动补齐以支持后台自动更新
  const pm2 = await E.checkPm2()
  if (pm2.ok) log('✓', 'pm2 已就绪（' + pm2.version + '），可用 pm2 start ecosystem.config.cjs 托管')
  else if (!checkOnly) {
    const installed = await E.installPm2()
    if (installed.ok) log('✓', '已自动安装 pm2，可用 pm2 start ecosystem.config.cjs 托管')
    else log('!', 'pm2 暂不可用（不影响直接启动）：' + installed.output)
  } else log('!', 'pm2 未安装，安装时将尝试自动补装')
  const remote = E.ensureGitRemote(E.DEFAULT_REPO)
  if (remote.action === 'add') log('✓', '已自动补齐 Git origin：' + remote.url)
  else if (remote.action === 'keep') log('✓', 'Git origin 已就绪')
  else if (!checkOnly) log('!', 'Git 远端未就绪（后台自动更新需要 Git 仓库）：' + remote.reason)

  if (!quiet) {
    console.log('[setup] ' + (ok ? '环境就绪' : '环境检测未通过'))
    if (ok) {
      console.log('[setup] 启动：npm start  ·  地址：http://localhost:' + portInfo.port + '  ·  后台：/admin')
      console.log('[setup] 反代目标：http://127.0.0.1:' + portInfo.port + '（本机 Nginx 反代自动识别 HTTPS 协议头，无需手配 TRUST_PROXY）')
      if (process.platform !== 'win32') {
        console.log('[setup] 推荐反代（端口顺延也不受影响）：proxy_pass http://unix:' + path.join(dataDir, 'matchmaking.sock') + ':/;')
      }
    }
  }
  if (!ok) process.exitCode = 1
  return { ok, port: portInfo.port, port_mode: portInfo.mode, data_dir: dataDir }
}

if (require.main === module) {
  // 旧 Node 自愈：自动在 .runtime 准备兼容 Node，再用兼容解释器重跑安装
  if (!E.checkNodeRuntime().ok) {
    E.ensureNodeRuntime().then(r => {
      if (!r.ok) { console.error('[setup] ' + r.reason); process.exitCode = 1; return }
      console.log('[setup] 已切换到项目内兼容 Node ' + r.execPath + '，重新执行安装')
      const child = spawn(r.execPath, [__filename, ...args], { cwd: E.ROOT, stdio: 'inherit', env: E.cleanNpmEnv() })
      child.on('exit', code => { process.exitCode = code || 0 })
    }).catch(e => { console.error('[setup] 运行时自愈异常：', e.message); process.exitCode = 1 })
  } else {
    main().catch(e => { console.error('[setup] 初始化异常：', e.message); process.exitCode = 1 })
  }
}

module.exports = { main, resolveDataDir }
