'use strict'
const express = require('express')
const router = express.Router()
const profile = require('../services/profile')
const lbs = require('../services/lbs')
const access = require('../services/access')
const localAudit = require('../services/local-audit')
const { authRequired } = require('../utils/auth')
const { asyncHandler, vipLevel } = require('../utils/helpers')

// 静态路由必须排在 /:id 之前，否则被动态参数抢占
router.get('/mine', authRequired, (req, res) => {
  res.json({
    profile: profile.publicProfile(req.user.id, req.user.id),
    verifications: profile.myVerifications(req.user.id),
    audit_logs: localAudit.auditLogs(req.user.id)
  })
})
router.put('/mine', authRequired, asyncHandler((req, res) => res.json({ profile: profile.updateProfile(req.user.id, req.body || {}) })))
router.post('/location', authRequired, asyncHandler(async (req, res) =>
  res.json(lbs.updateLocation(req.user.id, req.body.lat, req.body.lng))))
router.post('/verifications', authRequired, asyncHandler(async (req, res) =>
  res.status(201).json(await profile.submitVerification(req.user.id, req.body || {}))))
router.get('/verifications/mine', authRequired, (req, res) => res.json({ items: profile.myVerifications(req.user.id) }))
router.get('/gift-tiers', authRequired, (req, res) => res.json({ items: profile.getGiftTiers(req.user.id) }))
router.put('/gift-tiers', authRequired, (req, res) =>
  res.json({ items: profile.setGiftTiers(req.user.id, (req.body || {}).tiers) }))
router.get('/visits', authRequired, (req, res) => res.json(profile.myVisits(req.user.id, vipLevel(req.user) >= 1)))
router.get('/unlocks', authRequired, (req, res) => res.json({ items: access.myUnlocks(req.user.id) }))
router.post('/block/:id', authRequired, (req, res) => res.json(profile.blockUser(req.user.id, req.params.id)))
router.delete('/block/:id', authRequired, (req, res) => res.json(profile.unblockUser(req.user.id, req.params.id)))
router.get('/blocks', authRequired, (req, res) => res.json({ items: profile.myBlocks(req.user.id) }))
// 他人资料：付费解锁闸门 + 白名单脱敏（不含联系信息）
router.get('/:id', authRequired, asyncHandler((req, res) => {
  const result = access.viewProfile(req.user, req.params.id)
  if (req.params.id !== req.user.id) profile.recordVisit(req.user.id, req.params.id)
  res.json(result)
}))

module.exports = router
