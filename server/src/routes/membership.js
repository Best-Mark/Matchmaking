'use strict'
const express = require('express')
const crypto = require('crypto')
const router = express.Router()
const config = require('../config')
const settings = require('../services/settings')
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
  res.json(await mem.payOrder(req.user.id, req.params.id, req.body || {}, req))))
router.post('/redeem-points', authRequired, asyncHandler((req, res) => res.json(mem.redeemPoints(req.user.id))))
// 真实支付网关异步回调入口：仅启用真实支付网关时开放，必须带 HMAC 验签与时间戳，匿名绝不可激活任意订单
router.post('/notify', asyncHandler(async (req, res) => {
  if (!settings.flag('provider_pay_enabled', 'PROVIDER_PAY_ENABLED') || !settings.providerUrl('provider_pay_url', 'PAY_PROVIDER_URL')) {
    return res.status(403).json({ error: '支付回调未启用' })
  }
  const { order_id, trade_no } = req.body || {}
  if (!order_id) return res.status(400).json({ error: '缺少订单号' })
  const ts = Number(req.headers['x-pay-timestamp'])
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60 * 1000) {
    return res.status(401).json({ error: '回调时间戳无效' })
  }
  const secret = String(settings.cfg('provider_pay_notify_secret', '') || config.TOKEN_SECRET)
  const canonical = [order_id, String(trade_no || ''), ts].join('|')
  const expect = crypto.createHmac('sha256', secret).update(canonical).digest('hex')
  const got = String(req.headers['x-pay-sign'] || '')
  const a = Buffer.from(got), b = Buffer.from(expect)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: '支付回调验签失败' })
  }
  const o = mem.activateOrder(order_id, trade_no || '')
  res.json({ ok: true, order_id: o.id, status: o.status })
}))

module.exports = router
