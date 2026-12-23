'use strict'
const express = require('express')
const router = express.Router()
const lbs = require('../services/lbs')
const { authRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.get('/nearby', authRequired, asyncHandler((req, res) => res.json(lbs.nearby(req.user.id, req.query))))
router.get('/encounters', authRequired, asyncHandler((req, res) => res.json(lbs.encounters(req.user.id, Number(req.query.days) || undefined))))

module.exports = router
