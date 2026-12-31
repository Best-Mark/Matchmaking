'use strict'
// pm2 自愈托管配置：解释器自动选用项目内兼容 Node（若已自愈下载），否则使用系统 Node
const E = require('./scripts/lib/env')

module.exports = {
  apps: [{
    name: 'matchmaking', // 后台「自动更新」依赖此进程名执行自动重启
    script: 'scripts/start.js',
    interpreter: E.runtimeNodePath() || 'node',
    cwd: E.ROOT,
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '512M',
    env: { NODE_ENV: 'production' }
  }]
}
