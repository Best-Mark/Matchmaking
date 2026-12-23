'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, isVipActive, vipLevel } = require('../utils/helpers')
const { withProvider } = require('../utils/http')
const settings = require('./settings')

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
    redeem_days: settings.num('point_redeem_days', 1)
  }
}

function createOrder(userId, { plan_code, pay_channel = 'mock' }) {
  const plan = plans().find(p => p.code === plan_code)
  if (!plan) throw Object.assign(new Error('套餐不存在'), { status: 400 })
  const id = uid('o_')
  run(`INSERT INTO orders(id,user_id,plan_code,plan_name,days,amount_cents,status,pay_channel,created_at)
       VALUES(?,?,?,?,?,?,?,?,?)`, [id, userId, plan.code, plan.name, plan.days, plan.amount_cents, 'pending', pay_channel, now()])
  return { id, plan_code: plan.code, amount_cents: plan.amount_cents, status: 'pending', pay_channel }
}

// 支付回调/桩确认：幂等，重复确认不重复延长时长
function activateOrder(orderId, trade_no = '') {
  const o = get('SELECT * FROM orders WHERE id=?', [orderId])
  if (!o) throw Object.assign(new Error('订单不存在'), { status: 404 })
  if (o.status === 'paid') return o
  const plan = plans().find(p => p.code === o.plan_code)
  const level = plan && plan.level ? Number(plan.level) : 1
  tx(() => {
    run('UPDATE orders SET status=?, trade_no=?, paid_at=? WHERE id=? AND status=?',
      ['paid', trade_no || ('MOCK' + Date.now()), now(), orderId, 'pending'])
    const u = get('SELECT vip_level, vip_expires_at FROM users WHERE id=?', [o.user_id])
    const base = u.vip_expires_at && u.vip_expires_at > now() ? new Date(u.vip_expires_at).getTime() : Date.now()
    const expires = new Date(base + o.days * 86400000).toISOString()
    run('UPDATE users SET vip_level=?, vip_expires_at=?, updated_at=? WHERE id=?',
      [Math.max(level, Number(u.vip_level) || 0), expires, now(), o.user_id])
    if (level >= 2) run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [o.user_id, 'svip', now()])
    // 商业化闭环：生命周期状态推进到 paid
    run('UPDATE crm_profiles SET stage=?, updated_at=? WHERE user_id=?', ['paid', now(), o.user_id])
  })
  return get('SELECT * FROM orders WHERE id=?', [orderId])
}

async function payOrder(userId, orderId, { pay_channel = 'mock' } = {}) {
  const o = get('SELECT * FROM orders WHERE id=? AND user_id=?', [orderId, userId])
  if (!o) throw Object.assign(new Error('订单不存在'), { status: 404 })
  if (o.status === 'paid') return activateOrder(o.id)
  const payUrl = settings.flag('provider_pay_enabled', 'PROVIDER_PAY_ENABLED')
    ? settings.providerUrl('provider_pay_url', 'PAY_PROVIDER_URL') : ''
  if (payUrl) {
    const key = settings.cfg('provider_pay_key', '')
    const r = await withProvider(payUrl, '/pay/create', {
      method: 'POST',
      headers: key ? { 'X-Api-Key': key } : {},
      body: { order_id: o.id, amount_cents: o.amount_cents, channel: pay_channel, notify_url: require('../utils/origin').requestUrl({ headers: {} }, '/api/membership/notify') }
    })
    if (r.error) throw Object.assign(new Error('支付服务暂时不可用：' + r.error), { status: 502 })
    return Object.assign(o, { payment: r.data })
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

module.exports = { plans, myMembership, createOrder, activateOrder, payOrder, redeemPoints, myOrders }
