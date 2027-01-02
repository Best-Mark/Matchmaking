'use strict'
const express = require('express')
const router = express.Router()
const users = require('../services/users')
const profile = require('../services/profile')
const commissions = require('../services/commissions')
const membership = require('../services/membership')
const { authRequired, optionalAuth } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')
const { requestOrigin } = require('../utils/origin')
const settings = require('../services/settings')

router.post('/sms-code', asyncHandler(async (req, res) =>
  res.json(await require('../services/sms').sendCode((req.body || {}).phone))))
router.post('/register', asyncHandler((req, res) => res.json(users.register(req.body || {}))))
router.post('/login', asyncHandler((req, res) => res.json(users.login(req.body || {}))))
router.get('/me', authRequired, (req, res) => res.json({ user: users.getAccount(req.user.id) }))
router.get('/todos', authRequired, (req, res) => res.json(
  req.user.role === 'matchmaker'
    ? require('../services/todos').matchmakerOverview(req.user)
    : require('../services/todos').seekerOverview(req.user.id)))
router.put('/profile', authRequired, asyncHandler((req, res) => res.json({ user: users.updateAccount(req.user.id, req.body || {}) })))
router.get('/invite-code', optionalAuth, (req, res) => {
  // 匿名放行：分享兜底链路会触发，绝不能 401 踢人
  res.json({ code: req.user ? users.inviteCode(req.user.id) : '', origin: requestOrigin(req) })
})
router.get('/matchmakers', (req, res) => res.json({ items: profile.matchmakerList() }))
router.get('/matchmaker-by-code', optionalAuth, (req, res) => {
  const m = commissions.lookupMatchmakerByCode(req.query.code)
  if (!m) return res.status(404).json({ error: '红娘码无效，请核对后重新输入' })
  res.json({ matchmaker: m })
})
router.post('/signin', authRequired, (req, res) => res.json(users.signin(req.user.id)))
router.get('/point-logs', authRequired, (req, res) => res.json({ items: users.pointLogs(req.user.id) }))

// 红娘结业凭证：合作机构查询、结业编号实时核验与唯一核销（编号即凭证）
router.get('/credentials/institutions', optionalAuth, (req, res) =>
  res.json({ items: require('../services/credentials').listInstitutions(true) }))
router.get('/credentials/mine', authRequired, (req, res) => {
  const c = require('../services/credentials')
  res.json({ latest: c.latestOf(req.user.id), approved: c.approvedOf(req.user.id) })
})
router.get('/credentials/lookup', optionalAuth, (req, res) =>
  res.json(require('../services/credentials').lookupCertificate(req.query.code)))
router.post('/credentials/verify', authRequired, asyncHandler((req, res) =>
  res.json(require('../services/credentials').verifyByCode(req.user.id, (req.body || {}).code))))

// 成为红娘：先凭机构结业编号取得准入资格，再支付入驻费或使用种子入驻费抵扣码
router.post('/become-matchmaker/cdk', authRequired, asyncHandler((req, res) =>
  res.json(commissions.redeemCdk(req.user.id, req.body.code, (req.body || {}).inviter_code))))
router.post('/become-matchmaker/pay', authRequired, asyncHandler((req, res) =>
  res.status(201).json(membership.createMatchmakerOrder(req.user.id, req.body || {}))))
router.get('/distribution', authRequired, (req, res) => {
  if (req.user.role !== 'matchmaker' && !settings.flag('seeker_distribution_enabled')) {
    return res.status(403).json({ error: '分销未开放' })
  }
  res.json(commissions.myDistribution(req.user.id))
})

module.exports = router
