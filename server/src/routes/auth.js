'use strict'
const express = require('express')
const router = express.Router()
const users = require('../services/users')
const { authRequired, optionalAuth } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')
const { requestOrigin } = require('../utils/origin')

router.post('/sms-code', asyncHandler(async (req, res) =>
  res.json(await require('../services/providers').requestSmsCode(req.body.phone))))
router.post('/register', asyncHandler((req, res) => res.json(users.register(req.body || {}))))
router.post('/login', asyncHandler((req, res) => res.json(users.login(req.body || {}))))
router.get('/me', authRequired, (req, res) => res.json({ user: users.getAccount(req.user.id) }))
router.put('/profile', authRequired, asyncHandler((req, res) => res.json({ user: users.updateAccount(req.user.id, req.body || {}) })))
router.get('/invite-code', optionalAuth, (req, res) => {
  // 匿名放行：分享兜底链路会触发，绝不能 401 踢人
  res.json({ code: req.user ? users.inviteCode(req.user.id) : '', origin: requestOrigin(req) })
})
router.post('/signin', authRequired, (req, res) => res.json(users.signin(req.user.id)))
router.get('/point-logs', authRequired, (req, res) => res.json({ items: users.pointLogs(req.user.id) }))

module.exports = router
