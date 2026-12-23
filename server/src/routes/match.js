'use strict'
const express = require('express')
const router = express.Router()
const match = require('../services/match')
const { authRequired, roleRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

// 红娘/管理员工作台
router.get('/workbench/crm', authRequired, roleRequired('matchmaker', 'admin'), (req, res) => res.json(match.crmList(req.query)))
router.put('/workbench/crm/:userId', authRequired, roleRequired('matchmaker', 'admin'), asyncHandler((req, res) =>
  res.json(match.updateCrm(req.params.userId, req.body || {}))))
router.get('/workbench/candidates', authRequired, roleRequired('matchmaker', 'admin'), (req, res) =>
  res.json({ items: match.recommendCandidates(req.user.id, req.query) }))
router.get('/workbench/verifications', authRequired, roleRequired('matchmaker', 'admin'), (req, res) =>
  res.json({ items: match.pendingVerifications() }))
router.post('/workbench/intros', authRequired, roleRequired('matchmaker', 'admin'), asyncHandler((req, res) =>
  res.status(201).json(match.createIntro(req.user.id, req.body || {}))))
router.get('/workbench/intros', authRequired, roleRequired('matchmaker', 'admin'), (req, res) =>
  res.json({ items: match.allIntros() }))

// 线下见面虚拟号码保护（功能入口，待服务商确定）
router.post('/virtual-phone', authRequired, asyncHandler(async (req, res) =>
  res.json(await require('../services/providers').requestVirtualPhone(req.user.id, req.body || {}))))
// C 端我的牵线
router.get('/intros', authRequired, (req, res) => res.json({ items: match.myIntros(req.user.id) }))
router.post('/intros/:id/respond', authRequired, asyncHandler((req, res) =>
  res.json(match.respondIntro(req.user.id, req.params.id, req.body.decision))))

// 审核（红娘/管理员）
const profile = require('../services/profile')
router.post('/workbench/verifications/:id/review', authRequired, roleRequired('matchmaker', 'admin'), asyncHandler((req, res) =>
  res.json(profile.reviewVerification(req.user.id, req.params.id, req.body || {}))))

// 线下活动
router.get('/activities', authRequired, (req, res) => res.json({ items: match.listActivities() }))
router.post('/activities', authRequired, roleRequired('matchmaker', 'admin'), asyncHandler((req, res) =>
  res.status(201).json(match.createActivity(req.body || {}))))
router.post('/activities/:id/signup', authRequired, asyncHandler((req, res) =>
  res.json(match.signupActivity(req.user.id, req.params.id))))

module.exports = router
