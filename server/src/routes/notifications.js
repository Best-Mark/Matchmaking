'use strict'
const express = require('express')
const router = express.Router()
const notifications = require('../services/notifications')
const { authRequired } = require('../utils/auth')

router.get('/', authRequired, (req, res) => res.json(notifications.list(req.user.id, {
  unread: req.query.unread === '1', category: String(req.query.category || '')
})))
router.get('/unread-count', authRequired, (req, res) => res.json(notifications.breakdown(req.user.id)))
router.post('/read', authRequired, (req, res) => res.json(notifications.markRead(req.user.id, req.body && req.body.id)))
router.post('/read-all', authRequired, (req, res) => res.json(notifications.markAllRead(req.user.id)))

module.exports = router
