'use strict'
const express = require('express')
const router = express.Router()
const inter = require('../services/interaction')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.post('/greet', authRequired, asyncHandler((req, res) => res.status(201).json(inter.greet(req.user.id, req.body || {}))))
router.get('/greetings', authRequired, (req, res) => res.json({ items: inter.myGreetings(req.user.id, req.query.dir || 'in') }))
router.post('/greetings/:id/respond', authRequired, asyncHandler((req, res) =>
  res.json(inter.respondGreeting(req.user.id, req.params.id, req.body.decision))))
router.post('/like/:id', authRequired, asyncHandler((req, res) => res.json(inter.toggleLike(req.user.id, req.params.id))))
router.get('/conversations', authRequired, (req, res) => res.json({ items: inter.myConversations(req.user.id) }))
router.post('/messages', authRequired, asyncHandler((req, res) => res.status(201).json(inter.sendMessage(req.user.id, req.body || {}))))
router.get('/messages/:convId', authRequired, asyncHandler((req, res) =>
  res.json({ items: inter.messages(req.user.id, req.params.convId, req.query.after || '') })))

module.exports = router
