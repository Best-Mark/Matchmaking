'use strict'
const express = require('express')
const router = express.Router()
const lbs = require('../services/lbs')
const { guestReadable } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.get('/nearby', guestReadable, asyncHandler(async (req, res) =>
  res.json(await lbs.nearby(req.user ? req.user.id : null, req.query, req))))
router.get('/encounters', guestReadable, asyncHandler((req, res) =>
  res.json(lbs.encounters(req.user ? req.user.id : null, Number(req.query.days) || undefined))))

module.exports = router
