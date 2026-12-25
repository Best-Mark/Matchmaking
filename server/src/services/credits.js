'use strict'
// 权益值体系：充值/订阅赠送入账、查看相亲者资料按次消耗，全量写流水
const { get, all, run, tx } = require('../db')
const { now, uid } = require('../utils/helpers')
const settings = require('./settings')

function packs() {
  const p = settings.json('credit_recharge_packs', [])
  return Array.isArray(p) ? p.filter(x => x && x.code && Number(x.credits) > 0 && Number(x.amount_cents) > 0) : []
}

function viewCost() {
  return settings.num('credit_view_cost', 20)
}

function balanceOf(userId) {
  const u = get('SELECT credit_balance FROM users WHERE id=?', [userId])
  return u ? (Number(u.credit_balance) || 0) : 0
}

// 原子增减（须在事务内调用，tx 可重入）；余额不足抛 400
function change(userId, delta, reason, refId = '', { allowNegative = false } = {}) {
  if (!Number.isInteger(delta) || delta === 0) throw Object.assign(new Error('权益值变动无效'), { status: 400 })
  const u = get('SELECT credit_balance FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const next = (Number(u.credit_balance) || 0) + delta
  if (next < 0 && !allowNegative) throw Object.assign(new Error('权益值不足，请先充值'), { status: 400, code: 'CREDIT_NOT_ENOUGH' })
  run('UPDATE users SET credit_balance=?, updated_at=? WHERE id=?', [next, now(), userId])
  run('INSERT INTO credit_logs(id,user_id,delta,balance_after,reason,ref_id,created_at) VALUES(?,?,?,?,?,?,?)',
    [uid('cl_'), userId, delta, next, String(reason || '').slice(0, 100), String(refId || '').slice(0, 80), now()])
  return next
}

function myCredits(userId) {
  const items = all('SELECT * FROM credit_logs WHERE user_id=? ORDER BY created_at DESC LIMIT 100', [userId])
  return {
    balance: balanceOf(userId),
    view_cost: viewCost(),
    vip_grant: settings.num('credit_vip_grant', 100),
    svip_grant: settings.num('credit_svip_grant', 300),
    packs: packs(),
    items
  }
}

module.exports = { packs, viewCost, balanceOf, change, myCredits }
