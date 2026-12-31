'use strict'
// 仓库安装环境检测与自愈配置唯一工具库（零第三方依赖，供 setup.js / start.js / smoke 共用）
const fs = require('fs')
const path = require('path')
const http = require('http')
const https = require('https')
const net = require('net')
const crypto = require('crypto')
const { spawn, execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const SERVER_DIR = path.join(ROOT, 'server')
const CLIENT_DIR = path.join(ROOT, 'client')
const ENV_PATH = path.join(SERVER_DIR, '.env')
const ENV_EXAMPLE = path.join(SERVER_DIR, '.env.example')
const DIST_INDEX = path.join(CLIENT_DIR, 'dist', 'index.html')
const RUNTIME_DIR = path.join(ROOT, '.runtime')
const NODE_VERSION = String(process.env.NODE_RUNTIME_VERSION || '22.14.0').replace(/^v/, '')
const DEFAULT_REPO = 'Best-Mark/Matchmaking'
const PLACEHOLDER_SECRET = /^(change-me|matchmaking-dev-secret|your[_-])/i

function parseEnv(text) {
  const out = {}
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!m) continue
    out[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
  return out
}

function randomSecret() { return crypto.randomBytes(32).toString('hex') }
function isWeakSecret(v) { return !v || v.length < 24 || PLACEHOLDER_SECRET.test(v) }

// 生成/修复 server/.env：随机 TOKEN_SECRET、补齐 PORT/DATA_DIR 默认值，绝不写死生产域名
function ensureEnvFile(serverDir = SERVER_DIR) {
  const envPath = path.join(serverDir, '.env')
  const examplePath = path.join(serverDir, '.env.example')
  const example = fs.existsSync(examplePath) ? fs.readFileSync(examplePath, 'utf8') : ''
  const generated = !fs.existsSync(envPath)
  let text = generated ? example : fs.readFileSync(envPath, 'utf8')
  let secretRegenerated = false
  if (generated) {
    text = text.replace(/^\s*TOKEN_SECRET\s*=.*$/m, 'TOKEN_SECRET=' + randomSecret())
    secretRegenerated = true
  } else {
    const cur = parseEnv(text)
    if (isWeakSecret(cur.TOKEN_SECRET)) {
      if (/^\s*TOKEN_SECRET\s*=.*$/m.test(text)) {
        text = text.replace(/^\s*TOKEN_SECRET\s*=.*$/m, 'TOKEN_SECRET=' + randomSecret())
      } else {
        text = text.replace(/\s*$/, '') + '\nTOKEN_SECRET=' + randomSecret() + '\n'
      }
      secretRegenerated = true
    }
  }
  const cur = parseEnv(text)
  const defaults = parseEnv(example)
  for (const key of ['PORT', 'DATA_DIR']) {
    if (cur[key] === undefined && defaults[key] !== undefined) {
      text = text.replace(/\s*$/, '') + '\n' + key + '=' + defaults[key] + '\n'
    }
  }
  if (generated || secretRegenerated) fs.writeFileSync(envPath, text, { encoding: 'utf8', mode: 0o600 })
  return { path: envPath, generated, secret_regenerated: secretRegenerated, values: parseEnv(text) }
}

function readEnvValues(serverDir = SERVER_DIR) {
  const example = fs.existsSync(path.join(serverDir, '.env.example'))
    ? parseEnv(fs.readFileSync(path.join(serverDir, '.env.example'), 'utf8')) : {}
  const local = fs.existsSync(path.join(serverDir, '.env'))
    ? parseEnv(fs.readFileSync(path.join(serverDir, '.env'), 'utf8')) : {}
  return Object.assign({}, example, local, {
    PORT: Number(process.env.PORT || local.PORT || example.PORT || 3000)
  })
}

function compareVersion(a, b) {
  const pa = String(a || '0.0.0').split('.').map(n => Number(n) || 0)
  const pb = String(b || '0.0.0').split('.').map(n => Number(n) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

function checkNodeRuntime(root = ROOT) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const required = (pkg.engines && pkg.engines.node || '>=22.5.0').replace(/^>=/, '')
  const current = process.versions.node
  let sqlite = false, sqliteError = ''
  try { sqlite = typeof require('node:sqlite').DatabaseSync === 'function' }
  catch (e) { sqliteError = e.message }
  const errors = []
  if (compareVersion(current, required) < 0) errors.push('Node 版本需 >= ' + required + '，当前 ' + current)
  if (!sqlite) errors.push('node:sqlite 不可用' + (sqliteError ? '：' + sqliteError : ''))
  return { ok: errors.length === 0, node: current, required, sqlite, errors }
}

function checkWritableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, '.env-write-probe-' + process.pid + '-' + Date.now())
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return { ok: true, dir }
  } catch (e) {
    return { ok: false, dir, error: e.message }
  }
}

function checkDeps(dir, required) {
  const missing = []
  for (const name of required) {
    // required 形如 'express/package.json' 或 '@vitejs/plugin-vue/package.json'
    if (!fs.existsSync(path.join(dir, 'node_modules', name))) missing.push(name.split('/')[0])
  }
  return [...new Set(missing)]
}

function verifySharp(serverDir = SERVER_DIR) {
  try {
    const p = path.join(serverDir, 'node_modules', 'sharp')
    const sharp = require(p)
    if (typeof sharp !== 'function') throw new Error('sharp 模块导出异常')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function verifyOcr(serverDir = SERVER_DIR) {
  try {
    require(path.join(serverDir, 'node_modules', 'tesseract.js'))
    const base = path.join(serverDir, 'node_modules', '@tesseract.js-data', 'chi_sim')
    for (const sub of ['4.0.0_best_int', '4.0.0']) {
      if (fs.existsSync(path.join(base, sub, 'chi_sim.traineddata.gz'))) return { ok: true }
    }
    throw new Error('中文语言包 chi_sim.traineddata.gz 缺失')
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function verifyOss(serverDir = SERVER_DIR) {
  try {
    require(path.join(serverDir, 'node_modules', 'ali-oss'))
    require(path.join(serverDir, 'node_modules', 'cos-nodejs-sdk-v5'))
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function verifyDatabase(dataDir) {
  try {
    process.env.DATA_DIR = dataDir
    const db = require(path.join(SERVER_DIR, 'src', 'db'))
    const n = db.get('SELECT COUNT(*) AS n FROM config').n
    if (!(Number(n) > 0)) throw new Error('配置种子未写入')
    return { ok: true, seeds: Number(n), dataDir }
  } catch (e) {
    return { ok: false, error: e.message, dataDir }
  }
}

function probeTcpPort(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise(resolve => {
    const sock = net.createConnection({ port, host })
    let done = false
    const finish = v => { if (!done) { done = true; sock.destroy(); resolve(v) } }
    sock.setTimeout(timeoutMs, () => finish(false))
    sock.once('connect', () => finish(true))
    sock.once('error', () => finish(false))
  })
}

function httpGetJson(port, urlPath, timeoutMs = 1200) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: timeoutMs }, res => {
      let body = ''
      res.on('data', c => { body += c; if (body.length > 100000) req.destroy() })
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(body) }) }
        catch (e) { resolve({ status: res.statusCode, data: null }) }
      })
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
  })
}

// 识别端口上是否已是本项目运行实例（/api/health + /api/meta.name）
async function checkProjectHealth(port) {
  const h = await httpGetJson(port, '/api/health')
  if (!h || h.status !== 200 || !h.data || h.data.ok !== true) return { isProject: false }
  const m = await httpGetJson(port, '/api/meta')
  const isProject = !!(m && m.data && String(m.data.name || '').includes('同城缘'))
  return { isProject, health: h.data, meta: m && m.data }
}

async function findFreePort(start, count = 20) {
  for (let p = start; p < start + count && p <= 65535; p++) {
    if (!(await probeTcpPort(p))) return p
  }
  return null
}

// 端口策略：本项目实例则复用；其它程序占用则自动顺延；空闲则直接使用
async function resolvePort(preferred = 3000, count = 20) {
  const start = Number(preferred) > 0 ? Number(preferred) : 3000
  const health = await checkProjectHealth(start)
  if (health.isProject) return { port: start, mode: 'reuse', shifted_from: null, health }
  if (!(await probeTcpPort(start))) return { port: start, mode: 'free', shifted_from: null, health: null }
  const next = await findFreePort(start + 1, count)
  if (!next) return { port: start, mode: 'conflict', shifted_from: null, health: null }
  // 顺延端口上若已有本项目实例则直接复用，避免重复启动两个同库进程
  const shiftedHealth = await checkProjectHealth(next)
  if (shiftedHealth.isProject) return { port: next, mode: 'reuse', shifted_from: start, health: shiftedHealth }
  return { port: next, mode: 'shifted', shifted_from: start, health: null }
}

function newestMtime(dir) {
  let max = 0
  if (!fs.existsSync(dir)) return max
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    const t = ent.isDirectory() ? newestMtime(full) : fs.statSync(full).mtimeMs
    if (t > max) max = t
  }
  return max
}

function isStaleBuild(clientDir = CLIENT_DIR) {
  const index = path.join(clientDir, 'dist', 'index.html')
  if (!fs.existsSync(index)) return true
  const built = fs.statSync(index).mtimeMs
  const candidates = [
    path.join(clientDir, 'index.html'),
    path.join(clientDir, 'vite.config.js'),
    path.join(clientDir, 'package.json'),
    path.join(clientDir, 'src')
  ]
  return candidates.some(p => fs.existsSync(p) && (fs.statSync(p).isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs) > built + 1000)
}

function npmCmd() { return process.platform === 'win32' ? 'npm.cmd' : 'npm' }

// 优先直接调用 node + npm-cli.js，避免 Windows 下 npm.cmd 必须使用 shell 带来的转义告警
function npmInvocation(prefixDir, args) {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (fs.existsSync(cli)) return { cmd: process.execPath, args: [cli, '--prefix', prefixDir, ...args], shell: false }
  return { cmd: npmCmd(), args: ['--prefix', prefixDir, ...args], shell: true }
}

// 清除父级 npm 生命周期变量，避免 postinstall 内嵌套 npm --prefix 时发生 prefix 串扰
function cleanNpmEnv() {
  const e = Object.assign({}, process.env)
  for (const k of Object.keys(e)) if (/^npm_/i.test(k)) delete e[k]
  return e
}

function runCommand(cmd, args, { cwd = ROOT, timeoutMs = 300000, env, shell = false } = {}) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { cwd, env: env || process.env, stdio: ['ignore', 'pipe', 'pipe'], shell })
    let out = '', killed = false
    const push = c => { out += c.toString(); if (out.length > 30000) out = out.slice(-30000) }
    child.stdout.on('data', push)
    child.stderr.on('data', push)
    const timer = setTimeout(() => { killed = true; child.kill('SIGTERM') }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, code: -1, output: e.message }) })
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ ok: !killed && code === 0, code, killed, output: out.trim() })
    })
  })
}

function setEnvKey(envPath, key, value) {
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : ''
  const line = key + '=' + value
  if (new RegExp('^\\s*' + key + '\\s*=', 'm').test(text)) {
    text = text.replace(new RegExp('^\\s*' + key + '\\s*=.*$', 'm'), line)
  } else {
    text = text.replace(/\s*$/, '') + '\n' + line + '\n'
  }
  fs.writeFileSync(envPath, text, { encoding: 'utf8', mode: 0o600 })
}

// ===== 环境自适应：Node 运行时自愈 =====
const NODE_MIRRORS = [
  'https://npmmirror.com/mirrors/node',
  'https://nodejs.org/dist'
]
function runtimeNodePath(runtimeDir = RUNTIME_DIR) {
  const p = process.platform === 'win32'
    ? path.join(runtimeDir, 'node', 'node.exe')
    : path.join(runtimeDir, 'node', 'bin', 'node')
  return fs.existsSync(p) ? p : ''
}
function archiveName() {
  const os = process.platform === 'win32' ? 'win' : (process.platform === 'darwin' ? 'darwin' : 'linux')
  const arch = process.arch === 'x64' ? 'x64' : (process.arch === 'arm64' ? 'arm64' : '')
  if (!arch) return ''
  const ext = os === 'win' ? 'zip' : (os === 'linux' ? 'tar.xz' : 'tar.gz')
  return `node-v${NODE_VERSION}-${os}-${arch}.${ext}`
}
async function httpsFetch(url, { timeoutMs = 15000, maxBytes = 1024 * 1024, redirects = 3 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'Matchmaking-Setup' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume()
        const next = new URL(res.headers.location, url).toString()
        httpsFetch(next, { timeoutMs, maxBytes, redirects: redirects - 1 }).then(resolve, reject)
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return }
      const chunks = []
      let size = 0
      res.on('data', c => {
        size += c.length
        if (size > maxBytes) { req.destroy(new Error('下载内容超出上限')); return }
        chunks.push(c)
      })
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('下载超时')))
    req.on('error', reject)
  })
}
async function downloadFile(url, dest, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'Matchmaking-Setup' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        const next = new URL(res.headers.location, url).toString()
        downloadFile(next, dest, timeoutMs).then(resolve, reject)
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return }
      const tmp = dest + '.part'
      const out = fs.createWriteStream(tmp, { mode: 0o644 })
      let size = 0
      res.on('data', c => {
        size += c.length
        if (size > 100 * 1024 * 1024) { req.destroy(new Error('安装包超出 100MB 上限')) }
      })
      res.pipe(out)
      out.on('finish', () => {
        out.close()
        try { fs.renameSync(tmp, dest); resolve({ size, dest }) }
        catch (e) { reject(e) }
      })
      out.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('下载超时')))
    req.on('error', reject)
  })
}
function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}
async function verifyLocalNode(execPath) {
  if (!execPath || !fs.existsSync(execPath)) return false
  const r = await runCommand(execPath, ['-e', "require('node:sqlite');process.stdout.write(process.versions.node)"], { timeoutMs: 10000 })
  return r.ok && /\d+\.\d+\.\d+/.test(r.output)
}
async function ensureNodeRuntime(runtimeDir = RUNTIME_DIR) {
  const cur = checkNodeRuntime()
  if (cur.ok) return { ok: true, needed: false, execPath: process.execPath, node: cur.node }
  const existing = runtimeNodePath(runtimeDir)
  if (existing && await verifyLocalNode(existing)) {
    return { ok: true, needed: true, downloaded: false, execPath: existing, node: cur.node, reason: '已存在本地兼容运行时' }
  }
  const name = archiveName()
  if (!name) return { ok: false, needed: true, execPath: '', reason: `不支持当前架构 ${process.platform}/${process.arch}，请安装 Node >= ${cur.required}` }
  fs.mkdirSync(runtimeDir, { recursive: true })
  const dest = path.join(runtimeDir, name)
  let lastError = ''
  for (const base of NODE_MIRRORS) {
    try {
      const url = `${base}/v${NODE_VERSION}/${name}`
      console.log('[setup] 系统 Node ' + cur.node + ' 不满足要求，正在自动获取兼容运行时：' + url)
      await downloadFile(url, dest)
      try {
        const sums = await httpsFetch(`${base}/v${NODE_VERSION}/SHASUMS256.txt`, { timeoutMs: 10000, maxBytes: 200000 })
        const line = sums.toString('utf8').split('\n').find(l => l.trim().endsWith(name))
        const expect = line && line.trim().split(/\s+/)[0]
        if (expect && expect !== sha256File(dest)) throw new Error('Node 安装包校验和不匹配')
      } catch (e) {
        if (/校验和不匹配/.test(e.message)) throw e
        // 校验文件不可用时仍以 node:sqlite 功能探测为最终准入
      }
      const target = path.join(runtimeDir, 'node')
      fs.rmSync(target, { recursive: true, force: true })
      fs.mkdirSync(target, { recursive: true })
      const inv = process.platform === 'win32'
        ? { cmd: 'tar', args: ['-xf', dest, '-C', target, '--strip-components=1'], shell: false }
        : { cmd: 'tar', args: ['-xf', dest, '-C', target, '--strip-components=1'], shell: false }
      const ext = await runCommand(inv.cmd, inv.args, { cwd: runtimeDir, timeoutMs: 120000 })
      if (!ext.ok) throw new Error('解压失败：' + (ext.output.split('\n').slice(-3).join(' | ') || 'tar error'))
      const candidate = runtimeNodePath(runtimeDir)
      if (!(await verifyLocalNode(candidate))) throw new Error('解压后的 Node 不支持 node:sqlite')
      fs.rmSync(dest, { force: true })
      return { ok: true, needed: true, downloaded: true, execPath: candidate, node: cur.node, localNode: NODE_VERSION }
    } catch (e) {
      lastError = e.message
      fs.rmSync(dest, { force: true })
      console.warn('[setup] 镜像获取失败：' + e.message)
    }
  }
  return { ok: false, needed: true, execPath: '', reason: `自动安装 Node ${NODE_VERSION} 失败（${lastError}）；请手动安装 Node >= ${cur.required}` }
}

async function checkPm2() {
  const inv = npmInvocation(ROOT, ['list', '-g', 'pm2', '--depth=0', '--json'])
  const r = await runCommand(inv.cmd, inv.args, { cwd: ROOT, timeoutMs: 8000, env: cleanNpmEnv(), shell: inv.shell })
  try {
    const data = JSON.parse(r.output)
    const dep = (data.dependencies && data.dependencies.pm2) || (data.name === 'pm2' ? data : null)
    if (dep && dep.version) return { ok: true, version: dep.version }
  } catch (e) { /* 未全局安装 */ }
  return { ok: false, version: '' }
}
async function installPm2() {
  const inv = npmInvocation(ROOT, ['install', '-g', 'pm2', '--no-audit', '--no-fund'])
  const r = await runCommand(inv.cmd, inv.args, { cwd: ROOT, timeoutMs: 180000, env: cleanNpmEnv(), shell: inv.shell })
  return { ok: r.ok, output: r.output.split('\n').slice(-4).join(' | ') }
}
function ensureGitRemote(repo = DEFAULT_REPO, root = ROOT) {
  if (!fs.existsSync(path.join(root, '.git'))) return { ok: false, action: 'none', reason: '非 Git 仓库' }
  const opts = { cwd: root, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], opts).toString().trim()
    return url ? { ok: true, action: 'keep', url } : { ok: false, action: 'none', reason: 'origin 为空' }
  } catch (e) {
    try {
      execFileSync('git', ['remote', 'add', 'origin', `https://github.com/${repo}.git`], opts)
      return { ok: true, action: 'add', url: `https://github.com/${repo}.git` }
    } catch (e2) {
      return { ok: false, action: 'none', reason: e2.message }
    }
  }
}

module.exports = {
  ROOT, SERVER_DIR, CLIENT_DIR, ENV_PATH, ENV_EXAMPLE, DIST_INDEX, RUNTIME_DIR, NODE_VERSION, DEFAULT_REPO,
  parseEnv, randomSecret, isWeakSecret, ensureEnvFile, readEnvValues, compareVersion,
  checkNodeRuntime, checkWritableDir, checkDeps, verifySharp, verifyOcr, verifyOss, verifyDatabase,
  probeTcpPort, httpGetJson, checkProjectHealth, findFreePort, resolvePort,
  isStaleBuild, npmCmd, npmInvocation, cleanNpmEnv, runCommand, setEnvKey,
  runtimeNodePath, archiveName, verifyLocalNode, ensureNodeRuntime, checkPm2, installPm2, ensureGitRemote
}
