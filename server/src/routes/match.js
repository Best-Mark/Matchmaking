'use strict'
const express = require('express')
const router = express.Router()
const match = require('../services/match')
const access = require('../services/access')
const commissions = require('../services/commissions')
const localAudit = require('../services/local-audit')
const profile = require('../services/profile')
const withdrawals = require('../services/withdrawals')
const { authRequired, guestReadable, roleRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')
const settings = require('../services/settings')

const MM = [authRequired, roleRequired('matchmaker', 'admin')]
// 提现复用同一服务：红娘始终可用；相亲者仅在分销开关开启时开放（用于领取分销员提成）
const withdrawAccess = [authRequired, (req, res, next) => {
  if (req.user.role === 'matchmaker' || (settings.flag('seeker_distribution_enabled') && req.user.role === 'seeker')) return next()
  return res.status(403).json({ error: '分销提现已关闭' })
}]

// 红娘工作台
router.get('/workbench/overview', ...MM, (req, res) =>
  res.json(require('../services/todos').matchmakerOverview(req.user)))
router.get('/workbench/crm', ...MM, (req, res) => res.json({ items: match.crmList(req.query, req.user) }))
router.put('/workbench/crm/:userId', ...MM, asyncHandler((req, res) =>
  res.json(match.updateCrm(req.params.userId, req.body || {}, req.user))))
router.post('/workbench/crm/:userId/followups', ...MM, asyncHandler((req, res) =>
  res.status(201).json(match.addFollowup(req.params.userId, req.body || {}, req.user))))
router.get('/workbench/candidates', ...MM, (req, res) =>
  res.json({ items: match.recommendCandidates(req.user.id, req.query) }))
router.get('/workbench/fusion', ...MM, (req, res) =>
  res.json(match.fusionDetail(req.query.user_a, req.query.user_b, req.user)))
router.get('/workbench/verifications', ...MM, (req, res) =>
  res.json({ items: match.pendingVerifications(req.user) }))
router.post('/workbench/verifications/:id/review', ...MM, asyncHandler((req, res) =>
  res.json(profile.reviewVerification(req.user.id, req.params.id, req.body || {}))))
router.get('/workbench/audit-logs', ...MM, (req, res) => res.json({
  items: req.user.is_admin ? localAudit.allAuditLogs(100) : localAudit.auditLogsOfOperator(req.user.id, 100)
}))

// 中意单 & 单/双红娘面约见
router.get('/workbench/interests', ...MM, (req, res) =>
  res.json({ items: access.matchmakerInterests(req.user.id) }))
router.get('/workbench/arrangements', ...MM, (req, res) =>
  res.json({ items: access.matchmakerArrangements(req.user.id) }))
router.post('/workbench/arrangements', ...MM, asyncHandler((req, res) =>
  res.status(201).json(access.createArrangement(req.user.id, req.body || {}))))
router.post('/workbench/arrangements/:id/confirm', ...MM, asyncHandler((req, res) =>
  res.json(access.confirmArrangement(req.user.id, req.params.id, req.body.decision || 'confirmed'))))
router.post('/workbench/arrangements/:id/schedule', ...MM, asyncHandler((req, res) =>
  res.json(access.scheduleArrangement(req.user.id, req.params.id, req.body || {}))))
router.post('/workbench/arrangements/:id/cancel', ...MM, asyncHandler((req, res) =>
  res.json(access.cancelArrangement(req.user.id, req.params.id, (req.body || {}).reason))))
router.post('/workbench/arrangements/:id/finish', ...MM, asyncHandler((req, res) =>
  res.json(access.finishArrangement(req.user.id, req.params.id, req.body || {}))))

// 红娘分销与 CDK 发放
router.get('/workbench/distribution', ...MM, (req, res) =>
  res.json(commissions.myDistribution(req.user.id)))
router.get('/workbench/withdrawals', ...withdrawAccess, (req, res) =>
  res.json(withdrawals.myList(req.user.id)))
router.post('/workbench/withdrawals', ...withdrawAccess, asyncHandler((req, res) =>
  res.status(201).json(withdrawals.apply(req.user.id, req.body || {}))))
router.get('/workbench/invitees', ...MM, (req, res) =>
  res.json(commissions.inviteesOf(req.user.id, req.query)))
router.get('/workbench/circle/:userId/profile', ...MM, asyncHandler((req, res) =>
  res.json(profile.circleMemberProfile(req.user.id, req.params.userId))))
router.get('/workbench/cdks', ...MM, (req, res) =>
  res.json({ items: commissions.listCdks({ issuer_id: req.user.id }) }))
router.post('/workbench/cdks', ...MM, asyncHandler((req, res) =>
  res.status(201).json(commissions.issueCdk(Object.assign({}, req.body, { issuer_id: req.user.id })))))

// 红娘榜单与等级标识（对外仅昵称/城市/等级/成功数，不含联系方式与收益）
router.get('/rankings', guestReadable, (req, res) =>
  res.json(require('../services/rankings').list({ city: req.query.city, limit: req.query.limit })))
router.get('/rankings/me', authRequired, (req, res) =>
  res.json({ badge: require('../services/rankings').ofUser(req.user.id) }))
router.get('/rankings/:userId', guestReadable, (req, res) =>
  res.json({ badge: require('../services/rankings').ofUser(req.params.userId) }))

// 线下见面虚拟号码保护（功能入口，待服务商确定）
router.post('/virtual-phone', authRequired, asyncHandler(async (req, res) =>
  res.json(await require('../services/providers').requestVirtualPhone(req.user.id, req.body || {}))))

// 线下活动
router.get('/activities', guestReadable, (req, res) =>
  res.json({ items: match.listActivities(req.user && req.user.id) }))
router.get('/activities/:id', guestReadable, (req, res) =>
  res.json(match.activityDetail(req.params.id, req.user && req.user.id)))
router.post('/activities', ...MM, asyncHandler((req, res) =>
  res.status(201).json(match.createActivity(req.body || {}))))
router.post('/activities/:id/signup', authRequired, asyncHandler((req, res) =>
  res.json(match.signupActivity(req.user.id, req.params.id))))
router.post('/activities/:id/checkin', authRequired, asyncHandler((req, res) =>
  res.json(match.checkinActivity(req.user.id, req.params.id, req.body || {}))))
router.post('/activities/:id/heart', authRequired, asyncHandler((req, res) =>
  res.json(match.heartActivity(req.user.id, req.params.id, req.body || {}))))
router.post('/activities/:id/followup', ...MM, asyncHandler((req, res) =>
  res.json(match.followupMutual(req.user, req.params.id, req.body || {}))))

module.exports = router
