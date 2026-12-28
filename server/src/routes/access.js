'use strict'
const express = require('express')
const router = express.Router()
const access = require('../services/access')
const directDates = require('../services/direct-dates')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

// 消耗权益值解锁查看（不含联系信息）
router.post('/unlock', authRequired, asyncHandler((req, res) =>
  res.json(access.unlockWithCredits(req.user, req.body.target_id))))
// 中意
router.post('/interests', authRequired, asyncHandler((req, res) =>
  res.status(201).json(access.expressInterest(req.user, req.body || {}))))
router.get('/interests', authRequired, (req, res) => res.json({ items: access.myInterests(req.user.id) }))
router.post('/interests/:id/decline', authRequired, (req, res) => {
  const { run } = require('../db')
  const it = require('../db').get('SELECT * FROM interests WHERE id=?', [req.params.id])
  if (!it || (it.from_user !== req.user.id && it.to_user !== req.user.id)) return res.status(404).json({ error: '中意记录不存在' })
  run("UPDATE interests SET status='declined', updated_at=? WHERE id=?", [new Date().toISOString(), it.id])
  res.json({ ok: true })
})
// 我的面约见
router.get('/arrangements', authRequired, (req, res) => res.json({ items: access.myArrangements(req.user.id) }))

// 直接约见申请（须凭累计礼物解锁约见资格，不再预扣赠礼）
router.post('/direct-dates', authRequired, asyncHandler((req, res) =>
  res.status(201).json(directDates.create(req.user, req.body || {}))))
router.get('/direct-dates', authRequired, (req, res) =>
  res.json(directDates.list(req.user.id, req.query)))
router.post('/direct-dates/:id/respond', authRequired, asyncHandler((req, res) =>
  res.json(directDates.respond(req.user.id, req.params.id, req.body || {}))))
router.post('/direct-dates/:id/complete', authRequired, asyncHandler((req, res) =>
  res.json(directDates.complete(req.user.id, req.params.id))))
router.post('/direct-dates/:id/dispute', authRequired, asyncHandler((req, res) =>
  res.status(201).json(directDates.openDispute(req.user.id, req.params.id, (req.body || {}).reason))))
router.post('/direct-dates/:id/schedule', authRequired, asyncHandler((req, res) =>
  res.json(directDates.schedule(req.user.id, req.params.id, req.body || {}))))
router.get('/direct-dates/:id/peer-profile', authRequired, (req, res) =>
  res.json(directDates.peerProfile(req.user.id, req.params.id)))

module.exports = router
