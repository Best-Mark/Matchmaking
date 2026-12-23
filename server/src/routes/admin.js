'use strict'
const express = require('express')
const router = express.Router()
const { get, all, run, cfg } = require('../db')
const { authRequired, roleRequired } = require('../utils/auth')
const { now } = require('../utils/helpers')
const { requestOrigin } = require('../utils/origin')

router.use(authRequired, roleRequired('admin'))

router.get('/config', (req, res) => {
  const rows = all('SELECT key,value,updated_at FROM config ORDER BY key')
  res.json({ items: rows.map(r => ({ key: r.key, value: r.value, updated_at: r.updated_at })), origin: requestOrigin(req) })
})
router.put('/config/:key', (req, res) => {
  const key = req.params.key
  if (!get('SELECT key FROM config WHERE key=?', [key])) return res.status(404).json({ error: '配置项不存在' })
  let v = req.body.value
  if (key === 'plans') {
    try { JSON.parse(v) } catch (e) { return res.status(400).json({ error: '套餐配置须为合法 JSON' }) }
  } else if (['daily_greeting_free', 'nearby_default_km', 'point_signin', 'point_complete_profile'].includes(key)) {
    v = String(Math.max(0, Number(v) || 0))
  }
  run('UPDATE config SET value=?, updated_at=? WHERE key=?', [String(v), now(), key])
  res.json({ ok: true, key, value: String(v) })
})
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
