'use strict'
const express = require('express')
const router = express.Router()
const personality = require('../services/personality')
const settings = require('../services/settings')
const { authRequired, guestReadable } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

// 公开主题列表与当前上线主题（不含单题答案与用户结果）
router.get('/themes', guestReadable, (req, res) => {
  const active = personality.activeTheme()
  res.json({
    enabled: settings.flag('personality_enabled'),
    fusion_weight: settings.num('personality_fusion_weight', 0.10),
    active_id: active ? active.id : '',
    items: personality.themes()
  })
})
router.get('/active', guestReadable, (req, res) => {
  const t = personality.activeTheme()
  res.json({
    enabled: settings.flag('personality_enabled'),
    theme: t || null,
    mine: (t && req.user) ? personality.myResult(req.user.id, t.id) : null
  })
})
router.get('/mine', authRequired, (req, res) => res.json({ items: personality.myResults(req.user.id) }))
router.get('/result/:themeId', authRequired, (req, res) => {
  const r = personality.myResult(req.user.id, req.params.themeId)
  if (!r) return res.status(404).json({ error: '尚未完成该主题测试' })
  res.json({ result: r })
})
router.post('/submit', authRequired, asyncHandler((req, res) => {
  const b = req.body || {}
  res.json({ result: personality.submit(req.user.id, b.theme_id, b.answers) })
}))
// 双方对照仅在「已解锁对方资料」且「双方完成同一主题」时返回，单题答案绝不下发
router.get('/compare', authRequired, (req, res) => {
  const targetId = String(req.query.user_id || '')
  if (!targetId || targetId === req.user.id) return res.status(400).json({ error: '对照对象无效' })
  if (!require('../services/access').canViewFullInfo(req.user, targetId)) {
    return res.json({ comparison: null, tip: '解锁对方资料且双方完成同一主题后，可查看性格对照' })
  }
  res.json({ comparison: personality.comparison(req.user.id, targetId, req.query.theme_id) })
})

module.exports = router
