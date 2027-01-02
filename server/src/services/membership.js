'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, isVipActive, vipLevel } = require('../utils/helpers')
const { withProvider } = require('../utils/http')
const settings = require('./settings')
const commissions = require('./commissions')
const credits = require('./credits')
const payment = require('./payment')

function plans() {
  const p = settings.json('plans', [])
  return Array.isArray(p) ? p : []
}

function myMembership(userId) {
  const u = get('SELECT vip_level, vip_expires_at, points FROM users WHERE id=?', [userId])
  return {
    vip_level: vipLevel(u), vip_expires_at: u.vip_expires_at,
    active: isVipActive(u), points: u.points, plans: plans(),
    redeem_cost: settings.num('point_redeem_cost', 500),
    redeem_days: settings.num('point_redeem_days', 1),
    view_unlock_cents: settings.num('view_unlock_cents', 1990),
    matchmaker_fee_cents: settings.num('matchmaker_fee_cents', 19900),
    seed_cdk_enabled: settings.flag('seed_cdk_enabled'),
    credit_balance: credits.balanceOf(userId),
    credit_view_cost: credits.viewCost(),
    credit_packs: credits.packs(),
    credit_vip_grant: settings.num('credit_vip_grant', 100),
    credit_svip_grant: settings.num('credit_svip_grant', 300)
  }
}

// 同用户同档位 30 分钟内的待支付订单直接复用，避免网络重试/连点生成重复 pending 单
function reusablePending(userId, orderType, planCode) {
  const since = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  return get("SELECT * FROM orders WHERE user_id=? AND order_type=? AND plan_code=? AND status='pending' AND created_at>=? ORDER BY created_at DESC LIMIT 1",
    [userId, orderType, planCode, since])
}

// 充值获得礼遇值：下单金额与礼遇值数量均来自后台配置档位
function createCreditOrder(userId, { pack_code, pay_channel = 'mock' } = {}) {
  payment.assertChannel(pay_channel)
  const pack = credits.packs().find(p => p.code === pack_code)
  if (!pack) throw Object.assign(new Error('充值档位不存在'), { status: 400 })
  let out = null
  tx(() => {
    const old = reusablePending(userId, 'credit_recharge', pack.code)
    if (old) {
      out = { id: old.id, order_type: 'credit_recharge', pack_code: pack.code,
        credits: Number(old.credit_amount), amount_cents: Number(old.amount_cents), status: 'pending', reused: true }
      return
    }
    const id = uid('o_')
    run(`INSERT INTO orders(id,user_id,plan_code,plan_name,days,amount_cents,status,pay_channel,order_type,credit_amount,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [id, userId, pack.code, pack.name, 0, Number(pack.amount_cents), 'pending', 'mock', 'credit_recharge', Number(pack.credits), now()])
    out = { id, order_type: 'credit_recharge', pack_code: pack.code, credits: Number(pack.credits), amount_cents: Number(pack.amount_cents), status: 'pending', reused: false }
  })
  return out
}

function createOrder(userId, { plan_code, pay_channel = 'mock' }) {
  payment.assertChannel(pay_channel)
  const plan = plans().find(p => p.code === plan_code)
  if (!plan) throw Object.assign(new Error('套餐不存在'), { status: 400 })
  let out = null
  tx(() => {
    const old = reusablePending(userId, 'membership', plan.code)
    if (old) {
      out = { id: old.id, order_type: 'membership', plan_code: plan.code,
        amount_cents: Number(old.amount_cents), status: 'pending', pay_channel: old.pay_channel, reused: true }
      return
    }
    const id = uid('o_')
    run(`INSERT INTO orders(id,user_id,plan_code,plan_name,days,amount_cents,status,pay_channel,order_type,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`, [id, userId, plan.code, plan.name, plan.days, plan.amount_cents, 'pending', pay_channel, 'membership', now()])
    out = { id, order_type: 'membership', plan_code: plan.code, amount_cents: plan.amount_cents, status: 'pending', pay_channel, reused: false }
  })
  return out
}

// 单次付费解锁查看某位相亲者的资料（不含任何联系信息）
function createViewUnlockOrder(userId, targetId, { pay_channel = 'mock' } = {}) {
  payment.assertChannel(pay_channel)
  if (!targetId || targetId === userId) throw Object.assign(new Error('解锁对象无效'), { status: 400 })
  const target = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [targetId])
  if (!target) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const id = uid('o_')
  const price = settings.num('view_unlock_cents', 1990)
  run(`INSERT INTO orders(id,user_id,plan_code,plan_name,days,amount_cents,status,pay_channel,order_type,target_id,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [id, userId, 'view_unlock', '单次查看资料', 0, price, 'pending', pay_channel, 'view_unlock', targetId, now()])
  return { id, order_type: 'view_unlock', target_id: targetId, amount_cents: price, status: 'pending' }
}

// 红娘入驻付费订单（前期种子红娘可使用平台发放的入驻费抵扣码抵付）
function createMatchmakerOrder(userId, { pay_channel = 'mock' } = {}) {
  payment.assertChannel(pay_channel)
  const u = get('SELECT role FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') throw Object.assign(new Error('已是红娘角色'), { status: 409 })
  const fee = settings.num('matchmaker_fee_cents', 19900)
  if (fee <= 0) throw Object.assign(new Error('当前免收红娘入驻费，无需支付'), { status: 400 })
  if (!require('./credentials').approvedOf(userId)) {
    throw Object.assign(new Error('请先提交结业资质并通过审核，再付费入驻'), { status: 403 })
  }
  const id = uid('o_')
  run(`INSERT INTO orders(id,user_id,plan_code,plan_name,days,amount_cents,status,pay_channel,order_type,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`, [id, userId, 'matchmaker', '红娘入驻', 0, fee, 'pending', pay_channel, 'matchmaker', now()])
  return { id, order_type: 'matchmaker', amount_cents: fee, status: 'pending' }
}

// 支付回调/桩确认：幂等，重复确认不重复生效
function activateOrder(orderId, trade_no = '') {
  const o = get('SELECT * FROM orders WHERE id=?', [orderId])
  if (!o) throw Object.assign(new Error('订单不存在'), { status: 404 })
  if (o.status === 'paid') return o
  if (o.status !== 'pending') throw Object.assign(new Error('订单状态不允许激活'), { status: 409 })
  tx(() => {
    const updated = run('UPDATE orders SET status=?, trade_no=?, paid_at=? WHERE id=? AND status=?',
      ['paid', trade_no || ('MOCK' + Date.now()), now(), orderId, 'pending'])
    if (updated.changes === 0) return
    if (o.order_type === 'matchmaker') {
      commissions.activateMatchmaker(o.user_id, null)
    } else if (o.order_type === 'credit_recharge') {
      credits.change(o.user_id, Number(o.credit_amount) || 0, '充值获得礼遇值', o.id)
    } else if (o.order_type === 'view_unlock') {
      // 兼容历史现金单次解锁订单；当前查看资料由礼遇值扣费
      run('INSERT OR IGNORE INTO view_unlocks(id,viewer_id,target_id,order_id,created_at) VALUES(?,?,?,?,?)',
        [uid('vu_'), o.user_id, o.target_id, o.id, now()])
    } else {
      const plan = plans().find(p => p.code === o.plan_code)
      const level = plan && plan.level ? Number(plan.level) : 1
      const u = get('SELECT vip_level, vip_expires_at FROM users WHERE id=?', [o.user_id])
      const base = u.vip_expires_at && u.vip_expires_at > now() ? new Date(u.vip_expires_at).getTime() : Date.now()
      const expires = new Date(base + o.days * 86400000).toISOString()
      run('UPDATE users SET vip_level=?, vip_expires_at=?, updated_at=? WHERE id=?',
        [Math.max(level, Number(u.vip_level) || 0), expires, now(), o.user_id])
      if (level >= 2) run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [o.user_id, 'svip', now()])
      const grant = level >= 2 ? settings.num('credit_svip_grant', 300) : settings.num('credit_vip_grant', 100)
      if (grant > 0) credits.change(o.user_id, grant, '会员订阅赠送礼遇值', o.id)
    }
    run("UPDATE crm_profiles SET stage='paid', updated_at=? WHERE user_id=?", [now(), o.user_id])
  })
  // 佣金结算在主事务外，异常不拖垮支付主流程
  try { commissions.settleForOrder(get('SELECT * FROM orders WHERE id=?', [orderId])) } catch (e) { console.error('[commission error]', e.message) }
  require('./notifications').push(o.user_id, {
    type: 'order_activated', title: '订单已生效',
    body: o.plan_name + (o.order_type === 'credit_recharge' ? ('，已到账 ' + o.credit_amount + ' 礼遇值') : ''),
    link: o.order_type === 'credit_recharge' ? '/me/credits' : '/me/membership', ref_id: o.id
  })
  return get('SELECT * FROM orders WHERE id=?', [orderId])
}

async function payOrder(userId, orderId, { pay_channel = 'mock' } = {}, req = null) {
  const o = get('SELECT * FROM orders WHERE id=? AND user_id=?', [orderId, userId])
  if (!o) throw Object.assign(new Error('订单不存在'), { status: 404 })
  if (o.status === 'paid') return activateOrder(o.id)
  if (o.status !== 'pending') throw Object.assign(new Error('订单状态不允许支付'), { status: 409 })
  const gate = payment.assertChannel(pay_channel)
  if (gate.mode === 'real') {
    // 真实商户参数已配置：严禁降级演示免单；正式下单签名待服务商签约后开启
    throw Object.assign(new Error('已配置真实支付参数，演示免单已关闭；' + gate.channel + ' 正式下单签名待服务商签约后接入，请勿以演示方式支付'),
      { status: 501, code: 'PAY_GATEWAY_PENDING' })
  }
  if (gate.mode === 'custom') {
    const conf = payment.loadConfig()
    const r = await withProvider(conf.custom.url, '/pay/create', {
      method: 'POST',
      headers: conf.custom.key ? { 'X-Api-Key': conf.custom.key } : {},
      body: { order_id: o.id, amount_cents: o.amount_cents, channel: 'custom', notify_url: require('../utils/origin').requestUrl(req || { headers: {} }, '/api/membership/notify') }
    })
    if (r.error) throw Object.assign(new Error('支付服务暂时不可用：' + r.error), { status: 502 })
    // 真实网关下单后订单仍为待支付：必须显式标记，前端绝不误提示成功
    return Object.assign({}, o, { status: 'pending', payment_required: true, payment: r.data || null })
  }
  return activateOrder(o.id, 'MOCK' + Date.now())
}

function redeemPoints(userId) {
  const u = get('SELECT points FROM users WHERE id=?', [userId])
  const cost = settings.num('point_redeem_cost', 500)
  const days = settings.num('point_redeem_days', 1)
  if (u.points < cost) throw Object.assign(new Error('积分不足'), { status: 400 })
  tx(() => {
    run('UPDATE users SET points=points-? WHERE id=?', [cost, userId])
    run('INSERT INTO point_logs(id,user_id,delta,reason,created_at) VALUES(?,?,?,?,?)', [uid('p_'), userId, -cost, '积分兑换会员时长', now()])
    const cur = get('SELECT vip_level, vip_expires_at FROM users WHERE id=?', [userId])
    const base = cur.vip_expires_at && cur.vip_expires_at > now() ? new Date(cur.vip_expires_at).getTime() : Date.now()
    const expires = new Date(base + days * 86400000).toISOString()
    run('UPDATE users SET vip_level=MAX(1,vip_level), vip_expires_at=?, updated_at=? WHERE id=?', [expires, now(), userId])
  })
  return myMembership(userId)
}

function myOrders(userId) {
  return all('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 30', [userId])
}

module.exports = { plans, myMembership, createOrder, createCreditOrder, createViewUnlockOrder, createMatchmakerOrder, activateOrder, payOrder, redeemPoints, myOrders, creditsOf: credits.myCredits }
