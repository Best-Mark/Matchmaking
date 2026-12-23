'use strict'
const express = require('express')
const router = express.Router()
const profile = require('../services/profile')
const lbs = require('../services/lbs')
const { authRequired } = require('../utils/auth')
const { asyncHandler, vipLevel } = require('../utils/helpers')

// 静态路由必须排在 /:id 之前，否则被动态参数抢占
router.get('/mine', authRequired, (req, res) => {
  const p = profile.publicProfile(req.user.id, req.user.id)
  res.json({ profile: p, verifications: profile.myVerifications(req.user.id) })
})
router.put('/mine', authRequired, asyncHandler((req, res) => res.json({ profile: profile.updateProfile(req.user.id, req.body || {}) })))
router.post('/location', authRequired, asyncHandler((req, res) =>
  res.json(lbs.updateLocation(req.user.id, req.body.lat, req.body.lng))))
router.post('/verifications', authRequired, asyncHandler(async (req, res) =>
  res.status(201).json(await profile.submitVerification(req.user.id, req.body || {}))))
router.get('/verifications/mine', authRequired, (req, res) => res.json({ items: profile.myVerifications(req.user.id) }))
router.get('/visits', authRequired, (req, res) => res.json(profile.myVisits(req.user.id, vipLevel(req.user) >= 1)))
router.post('/block/:id', authRequired, (req, res) => res.json(profile.blockUser(req.user.id, req.params.id)))
router.delete('/block/:id', authRequired, (req, res) => res.json(profile.unblockUser(req.user.id, req.params.id)))
router.get('/blocks', authRequired, (req, res) => res.json({ items: profile.myBlocks(req.user.id) }))
router.get('/greet-templates', authRequired, (req, res) => {
  const { greetTemplates, gifts } = require('../services/interaction')
  res.json({ templates: greetTemplates(), gifts: gifts() })
})
router.get('/:id', authRequired, (req, res) => {
  const p = profile.publicProfile(req.params.id, req.user.id)
  if (!p) return res.status(404).json({ error: '用户不存在' })
  if (req.params.id !== req.user.id) profile.recordVisit(req.user.id, req.params.id)
  res.json({ profile: p })
})

module.exports = router
