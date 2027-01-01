'use strict'
// 自动更新与自愈（参照 MCard 成熟实现）：后台一键 + 定时检查/应用，GitHub Release + git 远端双源，
// 全链路超时与 busy 释放、本地脏改动暂存、重建失败回滚、缓存兜底、pm2 重启判定
const { execFile } = require('child_process')
const { promisify } = require('util')
const fs = require('fs')
const path = require('path')
const { cfg, run } = require('../db')

const runCmd = promisify(execFile)
const ROOT = path.resolve(__dirname, '../../..')
const PKG = path.join(ROOT, 'package.json')
const EXEC_TIMEOUT = 180000
const TICK_MS = 10 * 60 * 1000
let busy = false
let timer = null
let progress = { kind: '', step: '', pct: 0, detail: '', startedAt: 0, updatedAt: 0, done: false, error: '' }

function setProgress(patch) {
  progress = Object.assign({}, progress, patch, { updatedAt: Date.now() })
}
function getProgress() { return Object.assign({}, progress, { busy }) }
function startProgress(kind) {
  progress = { kind, step: '准备中', pct: 0, detail: '', startedAt: Date.now(), updatedAt: Date.now(), done: false, error: '' }
  busy = true
}
function finishProgress(result, error = '') {
  progress = Object.assign({}, progress, {
    pct: 100, step: error ? '失败' : '完成', detail: error || progress.detail, done: true, error, updatedAt: Date.now()
  })
  busy = false
  return result
}
function releaseBusyOnError() {
  if (busy && !progress.done) {
    busy = false
    setProgress({ step: '失败', done: true, error: progress.error || '更新失败' })
  }
}

const badRequest = msg => Object.assign(new Error(msg), { status: 400 })
const NET_ERR = /Connection reset|Recv failure|GnuTLS|early EOF|Could not connect|timeout|TLS|unable to access/i
// 瞬时网络抖动自愈：仅对 fetch/pull 等传输错误退避重试，认证/冲突类错误立即抛出
async function git(args, attempts = 3) {
  let last = null
  for (let i = 0; i < attempts; i++) {
    try { return await runCmd('git', args, { cwd: ROOT, maxBuffer: 12 * 1024 * 1024, timeout: EXEC_TIMEOUT }) }
    catch (e) {
      last = e
      if (!NET_ERR.test(String(e.message || e)) || i === attempts - 1) throw e
      await new Promise(r => setTimeout(r, 800 * (i + 1)))
    }
  }
  throw last
}
const npm = args => runCmd(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
  cwd: ROOT, shell: process.platform === 'win32', maxBuffer: 12 * 1024 * 1024, timeout: EXEC_TIMEOUT
})

function readCfg(key, fallback) {
  const raw = cfg(key, '')
  if (raw === '') return fallback
  try { return JSON.parse(raw) } catch (e) { return fallback }
}
function writeCfg(key, value) {
  const val = typeof value === 'string' ? value : JSON.stringify(value)
  run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
    [key, val, new Date().toISOString()])
}
// 自愈：仓库缺少 origin 时按后台配置自动补齐，确保 zip/克隆部署都能自动更新
async function ensureOrigin(repo) {
  try {
    const url = (await git(['remote', 'get-url', 'origin'])).stdout.trim()
    if (url) return url
  } catch (e) { /* 缺少 origin 时补齐 */ }
  const url = `https://github.com/${repo}.git`
  await git(['remote', 'add', 'origin', url])
  return url
}

function currentVersion() {
  try { return JSON.parse(fs.readFileSync(PKG, 'utf8')).version || '0.0.0' } catch (e) { return '0.0.0' }
}

// 同步读取当前 HEAD commit（兼容 packed-refs），用于判定「代码已更新但运行进程仍是旧代码」
function currentCommit() {
  try {
    const head = fs.readFileSync(path.join(ROOT, '.git', 'HEAD'), 'utf8').trim()
    if (!head.startsWith('ref:')) return head.slice(0, 7)
    const ref = head.slice(5).trim()
    const p = path.join(ROOT, '.git', ref)
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim().slice(0, 7)
    const packed = fs.readFileSync(path.join(ROOT, '.git', 'packed-refs'), 'utf8')
    const hit = packed.split('\n').find(l => l.endsWith(' ' + ref))
    return hit ? hit.split(' ')[0].slice(0, 7) : ''
  } catch (e) { return '' }
}

const BOOT_COMMIT = currentCommit()
function runningCommit() { return BOOT_COMMIT }
function needsRestart() {
  const disk = currentCommit()
  return !!BOOT_COMMIT && !!disk && disk !== BOOT_COMMIT
}

// 主动重启：先让响应发出，再由 pm2 自动拉起
function scheduleRestart() {
  if (!process.env.pm_id) throw badRequest('当前进程非 pm2 托管，无法自动重启；请在服务器执行 pm2 restart matchmaking')
  setTimeout(() => process.exit(0), 1200)
  return true
}

function getConfig() {
  return {
    repo: String(readCfg('update_repo', 'Best-Mark/Matchmaking')),
    branch: String(readCfg('update_branch', 'main')),
    autoCheck: !!readCfg('update_auto_check', true),
    autoApply: !!readCfg('update_auto_apply', false),
    intervalHours: Math.max(1, Number(readCfg('update_interval_hours', 6)) || 6),
    lastCheck: String(readCfg('update_last_check', '')),
    lastResult: (() => {
      const raw = readCfg('update_last_result', '')
      if (!raw) return null
      try { return typeof raw === 'string' ? JSON.parse(raw) : raw } catch (e) { return null }
    })()
  }
}

function updateConfig(patch = {}) {
  const c = getConfig()
  if (patch.repo !== undefined) {
    const repo = String(patch.repo).trim()
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw badRequest('仓库格式应为 所有者/仓库名')
    writeCfg('update_repo', repo); c.repo = repo
  }
  if (patch.branch !== undefined) {
    const branch = String(patch.branch).trim()
    if (!/^[A-Za-z0-9][\w./-]{0,59}$/.test(branch) || branch.includes('..') || branch.endsWith('/') || branch.endsWith('.lock')) {
      throw badRequest('分支名不合法')
    }
    writeCfg('update_branch', branch); c.branch = branch
  }
  if (patch.autoCheck !== undefined) { writeCfg('update_auto_check', !!patch.autoCheck); c.autoCheck = !!patch.autoCheck }
  if (patch.autoApply !== undefined) { writeCfg('update_auto_apply', !!patch.autoApply); c.autoApply = !!patch.autoApply }
  if (patch.intervalHours !== undefined) {
    const h = Math.min(720, Math.max(1, Number(patch.intervalHours) || 6))
    writeCfg('update_interval_hours', h); c.intervalHours = h
  }
  return c
}

function compareVersion(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0)
  const pb = String(b || '0').replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d > 0 ? 1 : -1
  }
  return 0
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Matchmaking-Updater' },
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.json()
}

function remember(result) {
  const checkedAt = new Date().toISOString()
  writeCfg('update_last_check', checkedAt)
  writeCfg('update_last_result', Object.assign({}, result, { checkedAt }))
  return checkedAt
}

async function check(c = getConfig()) {
  let latest = '', notes = '', publishedAt = '', url = '', remoteCommit = '', apiError = ''
  setProgress({ step: '连接 GitHub 检查版本', pct: 10 })
  try {
    const rel = await fetchJson(`https://api.github.com/repos/${c.repo}/releases/latest`)
    latest = String(rel.tag_name || '').replace(/^v/i, '')
    notes = String(rel.body || '')
    publishedAt = rel.published_at || ''
    url = rel.html_url || ''
    if (!latest) throw new Error('Release 未标注版本号')
    setProgress({ step: '已获取 Release 信息', pct: 45 })
  } catch (e) {
    apiError = e.message
    setProgress({ step: 'GitHub 不可用，改用 git 远端', pct: 20 })
    try {
      await ensureOrigin(c.repo)
      await git(['fetch', 'origin', c.branch])
      const pkg = JSON.parse((await git(['show', `origin/${c.branch}:package.json`])).stdout)
      latest = String(pkg.version || '').replace(/^v/i, '')
      notes = (await git(['log', '-1', '--pretty=%B', `origin/${c.branch}`])).stdout.trim()
      remoteCommit = (await git(['rev-parse', `origin/${c.branch}`])).stdout.trim().slice(0, 7)
      url = `https://github.com/${c.repo}`
      if (!latest) throw new Error('远端 package.json 缺少 version 字段')
      apiError = 'git 远端'
    } catch (e2) {
      const cached = readCfg('update_last_result', '')
      if (cached && cached.latest) {
        const result = {
          kind: 'check', current: currentVersion(), latest: cached.latest,
          hasUpdate: compareVersion(cached.latest, currentVersion()) > 0 || !!(cached.remoteCommit && cached.remoteCommit !== currentCommit()),
          remoteCommit: cached.remoteCommit || '', currentCommit: currentCommit(),
          notes: cached.notes || '', publishedAt: cached.publishedAt || '', url: cached.url || '',
          source: '缓存（网络不可用）', stale: true,
          error: `GitHub Release(${apiError})；git 远端(${e2.message})`
        }
        result.checkedAt = remember(result)
        return result
      }
      throw Object.assign(new Error(`检查更新失败：GitHub Release(${apiError})；git 远端(${e2.message})`), { status: 502 })
    }
  }
  if (!remoteCommit) {
    try { remoteCommit = (await git(['rev-parse', `origin/${c.branch}`])).stdout.trim().slice(0, 7) } catch (e) { /* 未 fetch 过则留空 */ }
  }
  setProgress({ step: '对比版本', pct: 75 })
  const result = {
    kind: 'check', current: currentVersion(), currentCommit: currentCommit(),
    latest, remoteCommit,
    hasUpdate: compareVersion(latest, currentVersion()) > 0 || (!!remoteCommit && !!currentCommit() && remoteCommit !== currentCommit()),
    needsRestart: needsRestart(),
    notes, publishedAt, url,
    source: apiError === 'git 远端' ? 'git 远端' : (apiError ? 'GitHub Release(字段异常)' : 'GitHub Release')
  }
  result.checkedAt = remember(result)
  return result
}

async function performUpdate(c = getConfig()) {
  if (busy) throw Object.assign(new Error('已有更新任务正在执行，请稍候'), { status: 409 })
  if (!fs.existsSync(path.join(ROOT, '.git'))) throw badRequest('当前目录不是 Git 仓库，无法自动更新')
  startProgress('apply')
  let stashed = false
  try {
    setProgress({ step: '检查 Git 远端', pct: 8 })
    try { await ensureOrigin(c.repo) } catch (e) { throw badRequest('Git 远端不可用，无法自动更新：' + e.message) }
    const before = (await git(['rev-parse', 'HEAD'])).stdout.trim()
    setProgress({ step: '拉取远端代码（git fetch）', pct: 18 })
    await git(['fetch', 'origin', c.branch])
    const after = (await git(['rev-parse', `origin/${c.branch}`])).stdout.trim()
    if (before === after) {
      const result = {
        kind: 'apply', updated: false, message: '已是最新版本', log: [],
        hasUpdate: false, needsRestart: needsRestart(), currentCommit: before.slice(0, 7), remoteCommit: after.slice(0, 7)
      }
      result.checkedAt = remember(result)
      return finishProgress(result)
    }
    setProgress({ step: '合并代码（git pull）', pct: 32 })
    // 自愈：部署目录本地改动（如 npm 重写 lock）会挡住 merge，先 stash 暂存，以远端为权威底本
    try {
      const dirty = (await git(['status', '--porcelain'])).stdout.trim()
      if (dirty) {
        await git(['stash', 'push', '-m', '[Updater] 自动暂存：更新前清理本地改动'])
        stashed = true
      }
    } catch (e) { console.error('[Updater] 暂存本地改动失败（忽略，继续 pull）:', e.message) }
    try {
      await git(['pull', '--ff-only', 'origin', c.branch])
    } catch (e) {
      if (stashed) { try { await git(['stash', 'pop']) } catch (e2) { /* 保持 stash 存在即可 */ } }
      throw e
    }
    const files = (await git(['diff', '--name-only', before, after])).stdout
      .split('\n').map(s => s.trim()).filter(Boolean)
    const log = []
    const needServer = files.some(p => /^server\/package(-lock)?\.json$/.test(p))
    const needClientDeps = files.some(p => /^client\/package(-lock)?\.json$/.test(p))
    const needClient = files.some(p => p.startsWith('client/'))
    const jobs = [needServer, needClient, needClientDeps].filter(Boolean).length || 1
    let doneJobs = 0
    try {
      if (needServer) {
        setProgress({ step: '更新 server 依赖', pct: 40 + Math.round(50 * (++doneJobs / jobs)) })
        await npm(['--prefix', 'server', 'install'])
        log.push('server 依赖已更新')
      }
      if (needClientDeps) {
        setProgress({ step: '更新 client 依赖', pct: 40 + Math.round(50 * (++doneJobs / jobs)) })
        await npm(['--prefix', 'client', 'install'])
        log.push('client 依赖已更新')
      }
      if (needClient) {
        setProgress({ step: '重新构建 H5 前端', pct: 40 + Math.round(50 * (++doneJobs / jobs)) })
        await npm(['--prefix', 'client', 'run', 'build'])
        log.push('H5 前端已重新构建')
      }
    } catch (e) {
      // 自愈：重建失败回滚到更新前，并恢复更新前暂存的本地改动
      try { await git(['reset', '--hard', before]) } catch (rb) { console.error('[Updater] 回滚失败:', rb.message) }
      if (stashed) {
        try { await git(['stash', 'pop']) } catch (rb) { console.error('[Updater] 回滚后恢复暂存失败，stash 仍保留:', rb.message) }
      }
      throw Object.assign(new Error(`更新后重建失败，已回滚代码：${e.message}`), { status: 500 })
    }
    // 更新成功恢复更新前暂存的本地改动；冲突时保留 stash 供人工处理，不阻断已生效更新
    if (stashed) {
      try { await git(['stash', 'pop']); log.push('已恢复更新前本地改动') }
      catch (e) { console.error('[Updater] 更新成功但恢复暂存冲突，stash 仍保留:', e.message) }
    }
    const restartRequired = files.some(p => p.startsWith('server/'))
    const result = {
      kind: 'apply', updated: true, from: before.slice(0, 8), to: after.slice(0, 8),
      version: currentVersion(), changed: files, log,
      restartRequired, restartScheduled: false,
      notice: restartRequired && !process.env.pm_id ? '服务端代码已更新，请手动重启服务以加载新代码' : ''
    }
    result.checkedAt = remember(result)
    if (restartRequired && process.env.pm_id) {
      result.restartScheduled = true
      setProgress({ step: '服务即将重启', pct: 98, restartScheduled: true, detail: '服务端有变更，2 秒后自动重启（页面会短暂断连，重启后自动恢复）' })
      setTimeout(() => process.exit(0), 2000)
    }
    return finishProgress(result)
  } finally {
    releaseBusyOnError()
  }
}

async function tick() {
  if (busy) return
  const c = getConfig()
  if (!c.autoCheck) return
  const last = c.lastCheck ? Date.parse(c.lastCheck) : 0
  if (Date.now() - last < c.intervalHours * 3600000) return
  try {
    const r = await check(c)
    if (c.autoApply && r.hasUpdate) await performUpdate(c)
  } catch (e) { console.error('[Updater] 定时检查失败:', e.message) }
}

function startAutoUpdateLoop() {
  if (timer) return
  timer = setInterval(tick, TICK_MS)
  if (typeof timer.unref === 'function') timer.unref()
  const boot = setTimeout(tick, 30 * 1000)
  if (typeof boot.unref === 'function') boot.unref()
}

// 异步启动：接口立即返回，前端轮询进度，避免长任务超时误判
function startCheck() {
  if (busy) throw Object.assign(new Error('已有更新任务正在执行，请稍候'), { status: 409 })
  startProgress('check')
  Promise.resolve().then(() => check()).then(r => finishProgress(r)).catch(e => finishProgress(null, e.message || '检查失败'))
  return getProgress()
}
function startApply() {
  if (busy) throw Object.assign(new Error('已有更新任务正在执行，请稍候'), { status: 409 })
  const p = performUpdate()
  Promise.resolve(p).then(r => finishProgress(r)).catch(e => finishProgress(null, e.message || '更新失败'))
  return getProgress()
}

module.exports = {
  currentVersion, currentCommit, runningCommit, needsRestart, scheduleRestart,
  getConfig, updateConfig, compareVersion, check, performUpdate,
  startCheck, startApply, getProgress, startAutoUpdateLoop, isBusy: () => busy
}
