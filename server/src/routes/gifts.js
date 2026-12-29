'use strict'
const express = require('express')
const router = express.Router()
const gifts = require('../services/gifts')
const { authRequired, guestReadable } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

// 礼物目录与递进权益档位（游客也可看，零联系信息）
router.get('/catalog', guestReadable, (req, res) =>
  res.json({ enabled: gifts.enabled(), commission_rate: gifts.commissionRate(), items: gifts.activeCatalog(), levels: gifts.levels(), privilege_labels: gifts.PRIVILEGE_LABELS }))

// 我对某人的累计赠送进度
router.get('/progress/:to_user', authRequired, (req, res) =>
  res.json({ progress: gifts.progressOf(req.user.id, req.params.to_user), eligibility: gifts.checkEligibility(req.user, req.params.to_user) }))

// 赠送礼物（订阅 + 已解锁查看后，即时结算不可退）
router.post('/send', authRequired, asyncHandler((req, res) =>
  res.status(201).json(gifts.send(req.user, req.body || {}))))

// 礼物打赏记录
router.get('/history', authRequired, (req, res) => res.json(gifts.history(req.user.id, req.query)))

// 我收到的打赏汇总
router.get('/received', authRequired, (req, res) => res.json(gifts.receivedSummary(req.user.id)))

module.exports = router
