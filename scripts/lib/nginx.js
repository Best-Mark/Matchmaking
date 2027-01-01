'use strict'
// 宝塔/Nginx 环境自适应：识别本项目站点配置，幂等写入 location / 反代（Unix 套接字优先），
// 先 nginx -t 校验再 reload；失败自动回滚并以告警形式返回，绝不阻断安装或影响其它站点
const fs = require('fs')
const path = require('path')
const E = require('./env')

const BT_VHOST = '/www/server/panel/vhost/nginx'
const BT_NGINX = '/www/server/nginx/sbin/nginx'
const BT_CONF = '/www/server/nginx/conf/nginx.conf'
const VHOST_DIRS = [BT_VHOST, '/etc/nginx/conf.d', '/etc/nginx/sites-enabled']
const MARK_BEGIN = '# >>> matchmaking-auto-proxy >>>'
const MARK_END = '# <<< matchmaking-auto-proxy <<<'

function nginxBin() {
  for (const bin of [BT_NGINX, '/usr/sbin/nginx', '/usr/local/nginx/sbin/nginx', '/usr/local/bin/nginx']) {
    if (!fs.existsSync(bin)) continue
    const conf = (bin === BT_NGINX ? [BT_CONF] : []).concat(['/etc/nginx/nginx.conf', '/usr/local/nginx/conf/nginx.conf']).find(p => fs.existsSync(p)) || ''
    return { bin, conf }
  }
  return null
}
function candidateVhostDirs() {
  return VHOST_DIRS.filter(d => fs.existsSync(d))
}

// 跳过注释与引号，找到与 openIdx 处 '{' 匹配的 '}'
function matchBrace(text, openIdx) {
  let depth = 0, i = openIdx
  while (i < text.length) {
    const ch = text[i]
    if (ch === '#') { while (i < text.length && text[i] !== '\n') i++; continue }
    if (ch === '"' || ch === "'") {
      const q = ch; i++
      while (i < text.length && text[i] !== q) { if (text[i] === '\\') i++; i++ }
      i++; continue
    }
    if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) return i }
    i++
  }
  return -1
}

// 扫描 server 块内顶层 location /，返回替换区间
function topLevelRootLocation(body) {
  let depth = 0, i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === '#') { while (i < body.length && body[i] !== '\n') i++; continue }
    if (ch === '"' || ch === "'") {
      const q = ch; i++
      while (i < body.length && body[i] !== q) { if (body[i] === '\\') i++; i++ }
      i++; continue
    }
    if (ch === '{') { depth++; i++; continue }
    if (ch === '}') { depth--; i++; continue }
    if (depth === 0 && /[A-Za-z_]/.test(ch)) {
      const m = body.slice(i).match(/^location\s+(\/[^\s{]*)\s*\{/)
      if (m) {
        const lineStart = body.lastIndexOf('\n', i - 1) + 1
        const indent = body.slice(lineStart, i)
        const open = i + m[0].length - 1
        const close = matchBrace(body, open)
        if (close > open) return { start: lineStart, end: close + 1, indent }
      }
    }
    i++
  }
  return null
}

function serverBlocks(text) {
  const out = []
  const re = /\bserver\s*\{/g
  let m
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1
    const close = matchBrace(text, open)
    if (close > open) out.push({ start: m.index, open, close, body: text.slice(open + 1, close) })
  }
  return out
}

function siteConfigs(vhostDir = BT_VHOST) {
  if (!fs.existsSync(vhostDir)) return []
  return fs.readdirSync(vhostDir).filter(f => f.endsWith('.conf')).map(f => path.join(vhostDir, f))
}

function proxyBlock({ socketPath, port }) {
  // 不写 URI 部分（不追加 /），nginx 才把原始请求路径原样透传；
  // 否则 location ^~ /assets/ 会把 /assets/ 前缀替换成 /，导致 Node 端 404
  const target = socketPath
    ? `http://unix:${socketPath}`
    : `http://127.0.0.1:${port}`
  // 宝塔静态站点常有 location ~ \.(js|css)$ 抢走 /assets 静态资源；
  // ^~ 前缀优先级高于正则，保证构建产物与上传图片必走 Node
  const loc = (match) => [
    `location ${match} {`,
    `    proxy_pass ${target};`,
    '    proxy_set_header Host $host;',
    '    proxy_set_header X-Real-IP $remote_addr;',
    '    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    '    proxy_set_header X-Forwarded-Host $host;',
    '    proxy_set_header X-Forwarded-Proto $scheme;',
    '    client_max_body_size 20m;',
    '}'
  ].join('\n')
  return [MARK_BEGIN, loc('^~ /assets/'), loc('^~ /uploads/'), loc('/'), MARK_END].join('\n')
}

function patchConfig(text, block, root = E.ROOT) {
  const name = path.basename(root)
  const rootRe = new RegExp('(?:^|\\s)root\\s+' + root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*;', 'm')
  const blocks = serverBlocks(text).filter(b => rootRe.test(b.body) || new RegExp('\\b' + name.replace(/\./g, '\\.') + '\\b').test(b.body))
  if (!blocks.length) return null
  const target = block.match(/proxy_pass ([^;]+);/)[1]
  // 从后往前替换，避免前面的偏移影响后面的区间
  let changed = false
  for (let k = blocks.length - 1; k >= 0; k--) {
    const b = blocks[k]
    const absStart = b.open + 1
    const beginLine = b.body.indexOf(MARK_BEGIN)
    const endLine = b.body.indexOf(MARK_END)
    let region = null, indent = '    '
    if (beginLine >= 0 && endLine > beginLine) {
      const lineStart = b.body.lastIndexOf('\n', beginLine - 1) + 1
      const lineEnd = b.body.indexOf('\n', endLine + MARK_END.length)
      region = { start: lineStart, end: lineEnd < 0 ? b.body.length : lineEnd + 1 }
      indent = b.body.slice(lineStart, beginLine)
    } else {
      const loc = topLevelRootLocation(b.body)
      if (loc) { region = { start: loc.start, end: loc.end }; indent = loc.indent }
    }
    const existing = region ? text.slice(absStart + region.start, absStart + region.end) : ''
    // 升级旧版单 location 标记块：必须同时具备高优先级静态资源前缀才算最新
    const upToDate = existing.includes(MARK_BEGIN) && existing.includes(MARK_END) &&
      existing.includes('location ^~ /assets/') && existing.includes('location ^~ /uploads/') &&
      existing.includes('location / {') && existing.includes(`proxy_pass ${target};`)
    if (upToDate) continue
    const desired = indent + block.replace(/\n/g, '\n' + indent)
    if (region) {
      text = text.slice(0, absStart + region.start) + desired + text.slice(absStart + region.end)
    } else {
      text = text.slice(0, b.close) + '\n' + desired + '\n' + text.slice(b.close)
    }
    changed = true
  }
  return { text, changed, servers: blocks.length }
}

function runNginx(bin, args) {
  return E.runCommand(bin, args, { cwd: E.ROOT, timeoutMs: 20000 })
}
// Nginx worker（如 www）需能穿过数据目录才能连上 0666 套接字，自愈修复目录遍历权限
function ensureSocketTraversable(socketPath, root = E.ROOT) {
  if (!socketPath || process.platform === 'win32') return
  const stop = path.resolve(root)
  let dir = path.dirname(socketPath)
  while (dir && dir !== path.dirname(dir) && dir.startsWith(stop) && dir !== stop) {
    try { fs.chmodSync(dir, 0o755) } catch (e) { /* 权限不足时留给 nginx -t / 连接诊断 */ }
    dir = path.dirname(dir)
  }
  try { fs.chmodSync(stop, 0o755) } catch (e) {}
}

async function autoConfigure({ port = 3000, socketPath = '', root = E.ROOT, vhostDir = '' } = {}) {
  const result = { detected: false, ok: false, action: 'none', files: [], reason: '' }
  if (process.env.MATCHMAKING_NGINX_AUTO === '0') return Object.assign(result, { reason: '已通过 MATCHMAKING_NGINX_AUTO=0 禁用' })
  if (process.platform !== 'win32' && process.getuid && process.getuid() !== 0) {
    return Object.assign(result, { reason: '需 root 权限才能修改 Nginx 配置' })
  }
  const ng = nginxBin()
  const dirs = vhostDir ? [vhostDir].filter(d => fs.existsSync(d)) : candidateVhostDirs()
  if (!ng || !dirs.length) return result
  result.detected = true
  if (socketPath) ensureSocketTraversable(socketPath, root)
  const target = socketPath ? `http://unix:${socketPath}` : `http://127.0.0.1:${port}`
  const block = proxyBlock({ socketPath, port })
  const files = dirs.reduce((acc, d) => acc.concat(siteConfigs(d)), [])
  const touched = []
  for (const file of files) {
    const original = fs.readFileSync(file, 'utf8')
    const patched = patchConfig(original, block, root)
    if (!patched || !patched.changed) continue
    const backup = file + '.matchmaking-bak'
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, original, { encoding: 'utf8' })
    fs.writeFileSync(file, patched.text, { encoding: 'utf8' })
    touched.push({ file, original, backup })
  }
  if (!touched.length) return Object.assign(result, { ok: true, action: 'unchanged', target, reason: '反代配置已是最新或未找到匹配站点' })
  const testArgs = ng.conf ? ['-t', '-c', ng.conf] : ['-t']
  const test = await runNginx(ng.bin, testArgs)
  if (!test.ok) {
    for (const t of touched) { try { fs.writeFileSync(t.file, t.original, { encoding: 'utf8' }) } catch (e) {} }
    return Object.assign(result, { action: 'rollback', reason: 'nginx -t 校验失败已回滚：' + String(test.output || 'nginx -t 未通过').split('\n').slice(-3).join(' | ') })
  }
  // 部分面板 nginx 的 pid 路径与 -c 参数不匹配，按顺序回退多种 reload 方式
  const reloads = ng.conf
    ? [[ng.bin, ['-s', 'reload', '-c', ng.conf]], [ng.bin, ['-s', 'reload']]]
    : [[ng.bin, ['-s', 'reload']]]
  if (fs.existsSync('/etc/init.d/nginx')) reloads.push(['/etc/init.d/nginx', ['reload']])
  let reload = null
  for (const [cmd, args] of reloads) {
    reload = await runNginx(cmd, args)
    if (reload.ok) break
  }
  if (!reload || !reload.ok) {
    return Object.assign(result, { action: 'reload_failed', reason: '配置已校验通过但 reload 失败，请手动执行 nginx -s reload：' + String(reload && reload.output || 'reload 未通过').split('\n').slice(-3).join(' | ') })
  }
  return Object.assign(result, {
    ok: true, action: 'updated', target,
    files: touched.map(t => t.file),
    reason: '已自动写入并重载 Nginx 反代（' + touched.length + ' 个 server 块）'
  })
}

module.exports = { autoConfigure, patchConfig, proxyBlock, serverBlocks, topLevelRootLocation, siteConfigs, nginxBin, candidateVhostDirs, ensureSocketTraversable, MARK_BEGIN, MARK_END, BT_VHOST, VHOST_DIRS }
