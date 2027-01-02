'use strict'
const express = require('express')
const router = express.Router()
const profile = require('../services/profile')
const access = require('../services/access')
const localAudit = require('../services/local-audit')
const blur = require('../services/blur')
const { authRequired, guestReadable } = require('../utils/auth')
const { asyncHandler, vipLevel } = require('../utils/helpers')

// 静态路由必须排在 /:id 之前，否则被动态参数抢占
// 未解锁照片/头像统一走签名模糊代理，只输出模糊图，绝不返回原图地址
router.get('/blur', asyncHandler(async (req, res) => {
  const q = req.query || {}
  const u = String(q.u || '').slice(0, 500)
  if (!u || !blur.verify(q, q.sig)) {
    return res.status(403).json({ error: '图片地址无效或已过期' })
  }
  const out = await blur.render(u, q.s, q.b)
  res.set('Cache-Control', 'private, max-age=300')
  res.set('X-Content-Type-Options', 'nosniff')
  res.type(out.content_type).send(out.buffer)
}))
router.get('/options', (req, res) => res.json(profile.profileOptions()))
router.get('/mine', authRequired, (req, res) => {
  res.json({
    profile: profile.publicProfile(req.user.id, req.user.id),
    verifications: profile.myVerifications(req.user.id),
    audit_logs: localAudit.auditLogs(req.user.id)
  })
})
router.put('/mine', authRequired, asyncHandler(async (req, res) => res.json({ profile: await profile.updateProfile(req.user.id, req.body || {}) })))
router.post('/ocr', authRequired, asyncHandler(async (req, res) => {
  const b = req.body || {}
  res.json(await require('../services/ocr').recognizeMaterial({
    url: String(b.url || ''),
    type: String(b.type || 'realname')
  }))
}))
router.post('/verifications', authRequired, asyncHandler(async (req, res) =>
  res.status(201).json(await profile.submitVerification(req.user.id, req.body || {}))))
router.get('/verifications/mine', authRequired, (req, res) => res.json({ items: profile.myVerifications(req.user.id) }))
router.get('/verifications/expiry', authRequired, (req, res) => {
  const ve = require('../services/verify-expiry')
  const map = ve.effectiveMap(req.user.id)
  const types = {}
  for (const k of ve.TYPES) {
    const e = map[k]
    types[k] = e ? {
      state: e.state, expired: e.expired, expires_at: e.expires_at ? String(e.expires_at).slice(0, 10) : '',
      expires_source: e.expires_source, id_expiry: e.id_expiry, days_left: e.days_left,
      grace_until: e.grace_until ? String(e.grace_until).slice(0, 10) : '', renewed_from: e.renewed_from,
      update_hint: e.expired ? '认证已到期，请更新材料以恢复认证标识' : (e.state === 'expiring' ? '即将到期，可提前更新材料' : '')
    } : null
  }
  res.json({ enabled: ve.enabled(), advance_days: ve.advanceDays(), grace_days: ve.graceDays(), types })
})
router.get('/visits', authRequired, (req, res) => res.json(profile.myVisits(req.user.id, vipLevel(req.user) >= 1)))
router.get('/unlocks', authRequired, (req, res) => res.json({ items: access.myUnlocks(req.user.id) }))
router.post('/block/:id', authRequired, (req, res) => res.json(profile.blockUser(req.user.id, req.params.id)))
router.delete('/block/:id', authRequired, (req, res) => res.json(profile.unblockUser(req.user.id, req.params.id)))
router.get('/blocks', authRequired, (req, res) => res.json({ items: profile.myBlocks(req.user.id) }))
// 他人资料：游客/未解锁脱敏摘要 + 付费解锁闸门 + 白名单脱敏（不含联系信息）
router.get('/:id', guestReadable, asyncHandler((req, res) => {
  const result = access.viewProfile(req.user, req.params.id)
  if (req.user && req.params.id !== req.user.id) profile.recordVisit(req.user.id, req.params.id)
  res.json(result)
}))

module.exports = router
