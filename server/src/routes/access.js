'use strict'
const express = require('express')
const router = express.Router()
const access = require('../services/access')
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

module.exports = router
