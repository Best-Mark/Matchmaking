'use strict'
const crypto = require('crypto')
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

// 第三方登录（MShop 范式）：配置驱动，未配齐的渠道不出现在列表、也不允许发起授权
const oauth = require('../services/oauth')
const { signToken } = require('../utils/auth')
function safeRedirect(raw) {
  const s = String(raw || '')
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') && s.length < 200 ? s : '/discover'
}
router.get('/oauth/channels', (req, res) => res.json({ items: oauth.available() }))
router.get('/oauth/:provider/url', (req, res) => {
  const provider = String(req.params.provider || '')
  if (!oauth.PROVIDER_META.some(p => p.key === provider)) return res.status(404).json({ error: '第三方登录渠道不存在' })
  const st = oauth.resolveProvider(provider)
  if (!st.ok) return res.status(400).json({ error: '该第三方登录方式未启用或未配齐：' + st.missing.join('、') })
  const rt = safeRedirect(req.query.redirect)
  const state = oauth.signTicket('oauth_state', { provider, rt, nonce: crypto.randomBytes(6).toString('hex') })
  try {
    const url = oauth.buildAuthorizeUrl(provider, { req, state })
    res.json({ url, provider })
  } catch (e) { res.status(e.status || 400).json({ error: e.message }) }
})
router.get('/oauth/:provider/callback', asyncHandler(async (req, res) => {
  const provider = String(req.params.provider || '')
  const st = oauth.verifyTicket(String(req.query.state || ''), 'oauth_state')
  if (!st || st.provider !== provider || !req.query.code) {
    return res.status(400).send('第三方授权凭证无效或已过期，请返回登录页重新授权')
  }
  const profile = await oauth.fetchProfile(provider, String(req.query.code), { req })
  const found = oauth.resolveAccount(provider, profile)
  const origin = requestOrigin(req)
  const rt = safeRedirect(st.rt)
  if (found.user) {
    const token = signToken({ uid: found.user.id })
    return res.redirect(origin + rt + '#token=' + encodeURIComponent(token))
  }
  const q = 'oauth_ticket=' + encodeURIComponent(found.bind_ticket) + '&provider=' + encodeURIComponent(provider) +
    '&redirect=' + encodeURIComponent(rt)
  return res.redirect(origin + '/login?' + q)
}))
router.post('/oauth/bind', authRequired, (req, res) => {
  const u = oauth.bindToUser((req.body || {}).ticket, req.user.id)
  res.json({ ok: true, user: users.publicUser(u) })
})

module.exports = router
