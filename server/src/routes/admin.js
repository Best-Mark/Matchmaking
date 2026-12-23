'use strict'
const express = require('express')
const router = express.Router()
const { get, all, run } = require('../db')
const { authRequired, roleRequired } = require('../utils/auth')
const { now, asyncHandler } = require('../utils/helpers')
const { requestOrigin } = require('../utils/origin')
const settings = require('../services/settings')

router.use(authRequired, roleRequired('admin'))

// 配置中心唯一真相源：GROUPS schema 自动渲染 + 第三方服务接入状态
router.get('/config', (req, res) => res.json(Object.assign(settings.list(), { origin: requestOrigin(req) })))
router.put('/config/:key', asyncHandler((req, res) => res.json(settings.set(req.params.key, req.body.value))))
router.post('/config/bulk', asyncHandler((req, res) => res.json(settings.bulkSave(req.body.items))))
router.get('/providers', (req, res) => res.json({ items: settings.providerStatus() }))

router.get('/risk-logs', (req, res) => res.json({ items: all('SELECT * FROM risk_logs ORDER BY created_at DESC LIMIT 100') }))
router.get('/stats', (req, res) => {
  const count = t => get('SELECT COUNT(*) AS n FROM ' + t).n
  res.json({
    users: count('users'), profiles: count('profiles'), verifications_pending: get("SELECT COUNT(*) AS n FROM verifications WHERE status='pending'").n,
    paid_orders: get("SELECT COUNT(*) AS n FROM orders WHERE status='paid'").n,
    intros: count('matchmaker_intros'), moments: count('moments'), activities: count('activities'),
    gmv_cents: get("SELECT COALESCE(SUM(amount_cents),0) AS n FROM orders WHERE status='paid'").n
  })
})
router.post('/users/:id/role', (req, res) => {
  const role = req.body.role
  if (!['user', 'matchmaker', 'admin'].includes(role)) return res.status(400).json({ error: '角色无效' })
  run('UPDATE users SET role=?, updated_at=? WHERE id=?', [role, now(), req.params.id])
  res.json({ ok: true })
})
router.post('/users/:id/status', (req, res) => {
  const status = req.body.status
  if (!['active', 'disabled'].includes(status)) return res.status(400).json({ error: '状态无效' })
  run('UPDATE users SET status=?, updated_at=? WHERE id=?', [status, now(), req.params.id])
  res.json({ ok: true })
})

module.exports = router
