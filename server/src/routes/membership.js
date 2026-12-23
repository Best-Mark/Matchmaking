'use strict'
const express = require('express')
const router = express.Router()
const mem = require('../services/membership')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.get('/plans', (req, res) => res.json({ items: mem.plans() }))
router.get('/mine', authRequired, (req, res) => res.json(mem.myMembership(req.user.id)))
router.get('/orders', authRequired, (req, res) => res.json({ items: mem.myOrders(req.user.id) }))
router.post('/orders', authRequired, asyncHandler((req, res) => res.status(201).json(mem.createOrder(req.user.id, req.body || {}))))
router.post('/orders/:id/pay', authRequired, asyncHandler(async (req, res) =>
  res.json(await mem.payOrder(req.user.id, req.params.id, req.body || {}))))
router.post('/redeem-points', authRequired, asyncHandler((req, res) => res.json(mem.redeemPoints(req.user.id, req.body || {}))))

module.exports = router
