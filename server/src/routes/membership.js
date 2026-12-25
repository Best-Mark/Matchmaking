'use strict'
const express = require('express')
const router = express.Router()
const mem = require('../services/membership')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.get('/plans', (req, res) => res.json({ items: mem.plans() }))
router.get('/mine', authRequired, (req, res) => res.json(mem.myMembership(req.user.id)))
router.get('/credits', authRequired, (req, res) => res.json(mem.creditsOf(req.user.id)))
router.post('/orders/credits', authRequired, asyncHandler((req, res) =>
  res.status(201).json(mem.createCreditOrder(req.user.id, req.body || {}))))
router.get('/orders', authRequired, (req, res) => res.json({ items: mem.myOrders(req.user.id) }))
router.post('/orders', authRequired, asyncHandler((req, res) => res.status(201).json(mem.createOrder(req.user.id, req.body || {}))))
router.post('/orders/view-unlock', authRequired, asyncHandler((req, res) =>
  res.status(201).json(mem.createViewUnlockOrder(req.user.id, req.body.target_id, req.body || {}))))
router.post('/orders/matchmaker', authRequired, asyncHandler((req, res) =>
  res.status(201).json(mem.createMatchmakerOrder(req.user.id, req.body || {}))))
router.post('/orders/:id/pay', authRequired, asyncHandler(async (req, res) =>
  res.json(await mem.payOrder(req.user.id, req.params.id, req.body || {}))))
router.post('/redeem-points', authRequired, asyncHandler((req, res) => res.json(mem.redeemPoints(req.user.id))))
// 真实支付网关异步回调入口：接入第三方支付后由网关调用，校验订单并幂等激活
router.post('/notify', asyncHandler(async (req, res) => {
  const { order_id, trade_no } = req.body || {}
  if (!order_id) return res.status(400).json({ error: '缺少订单号' })
  const o = mem.activateOrder(order_id, trade_no || '')
  res.json({ ok: true, order_id: o.id, status: o.status })
}))

module.exports = router
