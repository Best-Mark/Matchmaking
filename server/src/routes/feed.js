'use strict'
const express = require('express')
const router = express.Router()
const feed = require('../services/feed')
const { guestReadable, authRequired, roleRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.get('/', guestReadable, (req, res) => res.json(feed.listMoments(req.user && req.user.id, {
  page: req.query.page, size: req.query.size, city: req.query.city, scope: req.query.scope
})))
router.get('/mine', authRequired, (req, res) => res.json({ items: feed.myMoments(req.user.id) }))
router.post('/', authRequired, asyncHandler(async (req, res) => res.status(201).json(await feed.createMoment(req.user.id, req.body || {}))))
router.post('/:id/like', authRequired, asyncHandler((req, res) => res.json(feed.toggleLike(req.user.id, req.params.id))))
router.post('/:id/moderate', authRequired, roleRequired('matchmaker', 'admin'), asyncHandler((req, res) =>
  res.json(feed.moderateMoment(req.params.id, req.body.status))))

module.exports = router
