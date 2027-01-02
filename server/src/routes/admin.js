'use strict'
const express = require('express')
const router = express.Router()
const { get, all, run } = require('../db')
const { authRequired, roleRequired } = require('../utils/auth')
const { now, asyncHandler } = require('../utils/helpers')
const { requestOrigin } = require('../utils/origin')
const settings = require('../services/settings')
const commissions = require('../services/commissions')
const localAudit = require('../services/local-audit')
const withdrawals = require('../services/withdrawals')
const riskLog = require('../services/risk-log')
const directDates = require('../services/direct-dates')
const fees = require('../services/fees')
const updater = require('../services/updater')
const geo = require('../services/geo')
const oss = require('../services/oss')
const sms = require('../services/sms')

router.use(authRequired, roleRequired('admin'))

// 配置中心唯一真相源：GROUPS schema 自动渲染 + 第三方服务接入状态；改 OSS/地图/短信参数即时失效客户端缓存
router.get('/config', (req, res) => res.json(Object.assign(settings.list(), { origin: requestOrigin(req) })))
router.put('/config/:key', asyncHandler((req, res) => {
  const key = String(req.params.key || '')
  const r = settings.set(key, req.body.value, { clear: req.body.clear === true })
  if (key.startsWith('oss_') || key.startsWith('provider_sms_') || key.startsWith('tencent_map_key') || key === 'map_provider' || key === 'amap_key') {
    oss.clearCache()
    if (key.startsWith('oss_') && key !== 'oss_sync_state') oss.clearOssSynced()
  }
  if (key.startsWith('rank_')) require('../services/rankings').syncQuiet()
  res.json(r)
}))
router.post('/config/bulk', asyncHandler((req, res) => {
  const r = settings.bulkSave(req.body.items)
  oss.clearCache()
  if ((req.body.items || []).some(it => it && String(it.key || '').startsWith('rank_'))) require('../services/rankings').syncQuiet()
  return res.json(r)
}))
router.get('/rank', (req, res) => res.json(require('../services/rankings').list({ limit: 100 })))
router.post('/rank/recalc', (req, res) => res.json(require('../services/rankings').syncAll()))
// 认证有效期与原地更新：到期名单 + 一键幂等提醒（绝不改订单、礼遇值或会员）
router.get('/verify-expiry', (req, res) => {
  const ve = require('../services/verify-expiry')
  res.json({
    enabled: ve.enabled(), advance_days: ve.advanceDays(), grace_days: ve.graceDays(),
    items: ve.expiryList({ state: req.query.state, type: req.query.type })
  })
})
router.post('/verify-expiry/remind', (req, res) => res.json(require('../services/verify-expiry').scan()))
// 支付参数与第三方登录：状态/诊断/证书上传（证书仅服务端落盘 0600，绝不回显私钥内容）
router.get('/payment/status', (req, res) => res.json(require('../services/payment').status()))
router.post('/payment/probe', (req, res) => res.json(require('../services/payment').probe()))
router.post('/payment/cert/upload', asyncHandler((req, res) => {
  const b = req.body || {}
  const buf = Buffer.from(String(b.content || ''), 'base64')
  res.json(require('../services/payment').uploadCert(b.type, buf, b.filename))
}))
router.get('/oauth/status', (req, res) => res.json({ items: require('../services/oauth').status() }))
// 性格测试题库：轮换上线与一键提醒（只通知已完成过旧主题的用户，按主题幂等）
router.get('/personality/themes', (req, res) => res.json({ items: require('../services/personality').adminThemes() }))
router.post('/personality/activate', asyncHandler((req, res) =>
  res.json(require('../services/personality').activate((req.body || {}).theme_id))))
router.post('/personality/notify', asyncHandler((req, res) =>
  res.json(require('../services/personality').notifyNewTheme((req.body || {}).theme_id, { force: true }))))
router.get('/providers', (req, res) => res.json({ items: settings.providerStatus(), oss: oss.status() }))
router.post('/providers/probe/:key', asyncHandler(async (req, res) => {
  const key = String(req.params.key || '')
  if (key === 'oss') return res.json(await oss.probe())
  if (key === 'sms') return res.json(await sms.probe())
  if (key === 'map') return res.json(Object.assign({ ok: true }, await geo.testConnectivity()))
  const p = settings.providerStatus().find(x => x.key === key)
  if (!p) return res.status(404).json({ error: '第三方服务不存在' })
  return res.json({ ok: p.ready, provider: p.provider, missing: p.missing || [],
    message: p.ready ? '参数已配齐，连通结果在业务调用时体现' : ('缺少参数：' + (p.missing || []).join('、')) })
}))
router.get('/oss/status', (req, res) => res.json(oss.status()))
router.post('/oss/probe', asyncHandler(async (req, res) => res.json(await oss.probe())))
router.post('/oss/sync', asyncHandler(async (req, res) => res.json(await oss.syncLocal())))
router.post('/oss/sync/stop', (req, res) => res.json(oss.stopSync()))
router.get('/cdks', (req, res) => res.json({ items: commissions.listCdks() }))
// 合作培训机构、机构管理员与时段配额发放记录（结业编号即凭证，无人工审核环节）
router.get('/credentials/institutions', (req, res) => res.json({ items: require('../services/credentials').listInstitutions(false) }))
router.post('/credentials/institutions', asyncHandler((req, res) =>
  res.status(201).json(require('../services/credentials').createInstitution(req.body || {}))))
router.put('/credentials/institutions/:id', asyncHandler((req, res) =>
  res.json(require('../services/credentials').updateInstitution(req.params.id, req.body || {}))))
router.get('/credentials/admins', (req, res) => res.json({ items: require('../services/credentials').listInstitutionAdmins() }))
router.post('/credentials/admins', asyncHandler((req, res) =>
  res.status(201).json(require('../services/credentials').createInstitutionAdmin(req.body || {}))))
router.put('/credentials/admins/:id/status', asyncHandler((req, res) =>
  res.json(require('../services/credentials').setInstitutionAdminStatus(req.params.id, req.body.enabled))))
router.get('/credentials/quotas', (req, res) => res.json({
  items: require('../services/credentials').listInstitutions(false).map(i =>
    Object.assign({ institution_id: i.id, institution_name: i.name }, require('../services/credentials').quotaOf(i.id)))
}))
router.get('/credentials/certificates', (req, res) => res.json({
  items: require('../services/credentials').listCertificates({ institution_id: req.query.institution_id, status: req.query.status })
}))
router.post('/cdks', asyncHandler((req, res) => res.status(201).json(commissions.issueCdk(Object.assign({}, req.body, { issuer_id: req.user.id })))))
router.get('/audit-logs', (req, res) => res.json({ items: localAudit.allAuditLogs(100) }))
router.get('/moments', (req, res) => res.json({ items: require('../services/feed').adminList() }))
router.post('/moments/:id/moderate', asyncHandler((req, res) =>
  res.json(require('../services/feed').moderateMoment(req.params.id, req.body.status))))
router.get('/withdrawals', (req, res) => res.json(withdrawals.allList()))
router.post('/withdrawals/:id/review', asyncHandler((req, res) =>
  res.json(withdrawals.review(req.params.id, req.body || {}, req.user.id))))
router.post('/withdrawals/:id/pay', asyncHandler((req, res) =>
  res.json(withdrawals.pay(req.params.id, req.body || {}, req.user.id))))

router.get('/risk-logs', (req, res) => res.json({ items: all('SELECT * FROM risk_logs ORDER BY created_at DESC LIMIT 100') }))
router.get('/audit/self-check', (req, res) => res.json(riskLog.selfCheck()))
router.get('/platform-fees', (req, res) => res.json({ items: fees.list(req.query) }))
router.get('/disputes', (req, res) => res.json({ items: directDates.listDisputes(req.query) }))
router.get('/arrangements', (req, res) => res.json({ items: require('../services/access').adminArrangements() }))
router.post('/disputes/:id/resolve', asyncHandler((req, res) =>
  res.json(directDates.resolveDispute(req.params.id, req.body || {}, req.user.id))))
router.get('/stats', (req, res) => {
  const count = t => get('SELECT COUNT(*) AS n FROM ' + t).n
  // 近 7 日趋势：按自然日聚合，空缺日补 0，供后台动态看板直接渲染
  const dayKeys = []
  for (let i = 6; i >= 0; i--) dayKeys.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10))
  const trend = dayKeys.map(d => ({ date: d, day: d.slice(5), users: 0, new_subscribers: 0, paid_cents: 0, arrangements: 0 }))
  const byDay = new Map(trend.map(t => [t.date, t]))
  const from = dayKeys[0] + 'T00:00:00.000Z'
  const addSeries = (sql, field, valueField = '') => {
    for (const r of all(sql, [from])) {
      const t = byDay.get(r.d)
      if (t) { if (field) t[field] = Number(r.n || 0); if (valueField) t[valueField] = Number(r.v || 0) }
    }
  }
  addSeries("SELECT substr(created_at,1,10) AS d, COUNT(*) AS n FROM users WHERE created_at>=? GROUP BY d", 'users')
  addSeries("SELECT substr(created_at,1,10) AS d, COUNT(*) AS n, COALESCE(SUM(amount_cents),0) AS v FROM orders WHERE status='paid' AND created_at>=? GROUP BY d", '', 'paid_cents')
  addSeries("SELECT substr(created_at,1,10) AS d, COUNT(*) AS n FROM date_arrangements WHERE created_at>=? GROUP BY d", 'arrangements')
  // 近 7 日新增正式订阅者：按每位相亲者首笔会员订阅支付日去重计数
  addSeries(`SELECT d, COUNT(*) AS n FROM (
    SELECT u.id AS id, substr(MIN(o.paid_at),1,10) AS d
    FROM users u JOIN orders o ON o.user_id=u.id
    WHERE u.role='seeker' AND o.status='paid' AND o.order_type='membership'
    GROUP BY u.id
  ) WHERE d>=? GROUP BY d`, 'new_subscribers')
  const newSubscribers = trend.reduce((a, d) => a + d.new_subscribers, 0)
  // 当前有效订阅的相亲者人数（去重、订阅期内），与 helpers.isVipActive 同口径
  const activeSubscribers = get("SELECT COUNT(*) AS n FROM users WHERE role='seeker' AND vip_level>0 AND (vip_expires_at IS NULL OR vip_expires_at='' OR vip_expires_at>?)", [now()]).n
  const verificationsPending = get("SELECT COUNT(*) AS n FROM verifications WHERE status='pending'").n
  const withdrawalsPending = get("SELECT COUNT(*) AS n FROM withdrawals WHERE status='pending'").n
  const disputesOpen = get("SELECT COUNT(*) AS n FROM direct_dates WHERE status='disputed'").n
  const verifyExpired = require('../services/verify-expiry').expiryList().filter(x =>
    x.state === 'expiring' || x.state === 'grace' || x.state === 'blocked').length
  // 严格现金口径：实收 = 服务成交 + 礼遇值充值（储值）；礼物打赏走礼遇值扣减，不重复计入订单实收
  const paidCents = get("SELECT COALESCE(SUM(amount_cents),0) AS n FROM orders WHERE status='paid'").n
  const rechargeCents = get("SELECT COALESCE(SUM(amount_cents),0) AS n FROM orders WHERE status='paid' AND order_type='credit_recharge'").n
  res.json({
    users: count('users'), profiles: count('profiles'), verifications_pending: verificationsPending,
    active_subscribers: activeSubscribers, new_subscribers: newSubscribers,
    arrangements: count('date_arrangements'), interests: count('interests'), cdks_unused: get("SELECT COUNT(*) AS n FROM cdks WHERE status='unused'").n,
    moments: count('moments'), activities: count('activities'),
    paid_cents: paidCents, recharge_cents: rechargeCents, service_cents: paidCents - rechargeCents,
    withdrawals_pending: withdrawalsPending, disputes_open: disputesOpen,
    todos: [
      ...(verificationsPending ? [{ key: 'verifications', label: '待审核认证', count: verificationsPending, tab: 'audit' }] : []),
      ...(withdrawalsPending ? [{ key: 'withdrawals', label: '待审提现', count: withdrawalsPending, tab: 'withdrawals' }] : []),
      ...(disputesOpen ? [{ key: 'disputes', label: '待裁决纠纷', count: disputesOpen, tab: 'disputes' }] : []),
      ...(verifyExpired ? [{ key: 'verify_expiry', label: '认证到期/待更新', count: verifyExpired, tab: 'verify_expiry' }] : [])
    ],
    trend
  })
})
router.post('/users/:id/role', (req, res) => {
  const role = req.body.role
  if (!['seeker', 'matchmaker'].includes(role)) return res.status(400).json({ error: '角色无效，业务角色仅有相亲者与红娘' })
  const is_admin = req.body.is_admin ? 1 : 0
  run('UPDATE users SET role=?, is_admin=?, updated_at=? WHERE id=?', [role, is_admin, now(), req.params.id])
  res.json({ ok: true })
})
router.post('/users/:id/status', (req, res) => {
  const status = req.body.status
  if (!['active', 'disabled'].includes(status)) return res.status(400).json({ error: '状态无效' })
  run('UPDATE users SET status=?, updated_at=? WHERE id=?', [status, now(), req.params.id])
  res.json({ ok: true })
})

// 自动更新与自愈：异步启动并轮询进度，避免长任务超时误判
router.get('/update/status', (req, res) => res.json({
  current: updater.currentVersion(), commit: updater.currentCommit(),
  runningCommit: updater.runningCommit(), needsRestart: updater.needsRestart(),
  config: updater.getConfig(), busy: updater.isBusy(), progress: updater.getProgress()
}))
router.post('/update/check', (req, res) => res.json(updater.startCheck()))
router.post('/update/apply', (req, res) => res.json(updater.startApply()))
router.post('/update/restart', (req, res) => {
  const scheduled = updater.scheduleRestart()
  res.json({ scheduled: true, message: '服务将在 1 秒后重启，页面会短暂断连后自动恢复' })
})
router.put('/update/config', (req, res) => res.json(updater.updateConfig(req.body || {})))

// LBS 地图定位管理：城市区划 CRUD 与定位链路连通自检
router.get('/geo/cities', (req, res) => {
  const q = String(req.query.q || '')
  const items = q ? geo.cityList(q) : all('SELECT code,name,province,lat,lng,py,level,sort,enabled FROM geo_cities ORDER BY sort LIMIT 400')
  res.json({ items, default_city: settings.mapConfig().defaultCity })
})
router.post('/geo/cities', asyncHandler((req, res) => res.status(201).json(geo.saveCity(req.body || {}))))
router.put('/geo/cities/:code', asyncHandler((req, res) => res.json(geo.saveCity(Object.assign({}, req.body, { code: req.params.code })))))
router.delete('/geo/cities/:code', asyncHandler((req, res) => res.json(geo.deleteCity(req.params.code))))
router.get('/geo/test', asyncHandler(async (req, res) => res.json(await geo.testConnectivity())))

module.exports = router
