'use strict'
// 红娘佣金提现：可提现余额 = 已结算佣金 - 待审/待打款/已打款提现（pending 预占，避免重复提现）
const { get, all, run, tx } = require('../db')
const { now, uid, clamp } = require('../utils/helpers')
const settings = require('./settings')
const notifications = require('./notifications')
const riskLog = require('./risk-log')
const fees = require('./fees')

const CHANNELS = ['wechat', 'alipay', 'bank']
const CHANNEL_LABELS = { wechat: '微信', alipay: '支付宝', bank: '银行卡' }
const STATUS_LABELS = { pending: '待审核', approved: '待打款', rejected: '已驳回', paid: '已打款' }

function maskAccount(s) {
  const v = String(s || '')
  if (v.length <= 7) return v.replace(/.(?=.{2})/g, '*')
  return v.slice(0, 3) + '****' + v.slice(-4)
}

function balanceOf(agentId) {
  const earned = get("SELECT COALESCE(SUM(net_cents),0) AS n FROM commissions WHERE agent_id=? AND status='settled'", [agentId]).n
  const pending = get("SELECT COALESCE(SUM(amount_cents),0) AS n FROM withdrawals WHERE agent_id=? AND status IN ('pending','approved')", [agentId]).n
  const paid = get("SELECT COALESCE(SUM(amount_cents),0) AS n FROM withdrawals WHERE agent_id=? AND status='paid'", [agentId]).n
  return {
    earned_cents: earned,
    pending_cents: pending,
    paid_cents: paid,
    available_cents: Math.max(0, earned - pending - paid),
    min_cents: settings.num('withdraw_min_cents', 10000),
    fee_rate: fees.withdrawFeeRate(),
    fee_fixed_cents: fees.withdrawFeeFixed()
  }
}

function decorate(row, { mask = true, agent = false } = {}) {
  const out = Object.assign({}, row, {
    channel_label: CHANNEL_LABELS[row.channel] || row.channel,
    status_label: STATUS_LABELS[row.status] || row.status,
    account: mask ? maskAccount(row.account) : row.account
  })
  if (agent) out.agent_nickname = (get('SELECT nickname FROM users WHERE id=?', [row.agent_id]) || {}).nickname || row.agent_id
  return out
}

function myList(agentId) {
  const rows = all('SELECT * FROM withdrawals WHERE agent_id=? ORDER BY created_at DESC LIMIT 100', [agentId])
  return Object.assign({ items: rows.map(r => decorate(r)) }, balanceOf(agentId))
}

function allList() {
  const rows = all('SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 200')
  return {
    items: rows.map(r => decorate(r, { mask: false, agent: true })),
    pending_count: rows.filter(r => r.status === 'pending').length
  }
}

// 申请提现：事务内重算余额，防并发超额提现
function apply(agentId, { amount_cents, channel, account, real_name } = {}) {
  const amount = Number(amount_cents)
  if (!Number.isInteger(amount) || amount <= 0) throw Object.assign(new Error('提现金额须为正整数（分）'), { status: 400 })
  const min = settings.num('withdraw_min_cents', 10000)
  if (amount < min) throw Object.assign(new Error('低于最低提现额 ¥' + (min / 100).toFixed(2)), { status: 400 })
  const ch = String(channel || 'wechat')
  if (!CHANNELS.includes(ch)) throw Object.assign(new Error('收款方式无效'), { status: 400 })
  const acc = String(account || '').trim().slice(0, 100)
  const name = String(real_name || '').trim().slice(0, 30)
  if (!acc || !name) throw Object.assign(new Error('请填写收款账号与真实姓名'), { status: 400 })
  const id = uid('wd_'), ts = now()
  const fee = fees.calcWithdrawFee(amount)
  const actual = amount - fee
  tx(() => {
    const b = balanceOf(agentId)
    if (amount > b.available_cents) throw Object.assign(new Error('可提现余额不足'), { status: 400 })
    run(`INSERT INTO withdrawals(id,agent_id,amount_cents,fee_cents,actual_cents,channel,account,real_name,status,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [id, agentId, amount, fee, actual, ch, acc, name, 'pending', ts, ts])
    fees.ledger({ userId: agentId, kind: 'withdraw_fee', refId: id, amount: fee, unit: 'cent', rate: fees.withdrawFeeRate(), note: '提现手续费' })
  })
  if (fee > 0) riskLog.log(agentId, 'withdraw_fee', '提现 ' + id + ' 申请 ' + amount + ' 分，手续费 ' + fee + ' 分，实到 ' + actual + ' 分')
  return decorate(get('SELECT * FROM withdrawals WHERE id=?', [id]))
}

// 后台审核：pending -> approved / rejected；驳回自动释放预占余额
function review(id, { decision, note } = {}, reviewerId) {
  if (!['approved', 'rejected'].includes(decision)) throw Object.assign(new Error('审核结论无效'), { status: 400 })
  const row = get('SELECT * FROM withdrawals WHERE id=?', [id])
  if (!row) throw Object.assign(new Error('提现申请不存在'), { status: 404 })
  if (row.status !== 'pending') throw Object.assign(new Error('该申请已处理'), { status: 409 })
  let changed
  tx(() => {
    changed = run('UPDATE withdrawals SET status=?, review_note=?, reviewer_id=?, updated_at=? WHERE id=? AND status=?',
      [decision, String(note || '').slice(0, 300), reviewerId, now(), id, 'pending'])
    // 驳回释放预占金额时同步冲正手续费台账，保证 cent 台账与申请/审核状态守恒
    if (changed.changes > 0 && decision === 'rejected' && (row.fee_cents || 0) > 0) {
      fees.ledger({ userId: row.agent_id, kind: 'withdraw_fee', refId: id + ':revert', amount: -row.fee_cents, unit: 'cent', rate: 0, note: '提现驳回·手续费冲正' })
    }
  })
  if (changed.changes > 0) {
    riskLog.log(row.agent_id, 'withdraw_review', '提现 ' + id + ' 审核 ' + decision + ' 金额 ' + row.amount_cents + ' 分' + (decision === 'rejected' && row.fee_cents ? ('，冲正手续费 ' + row.fee_cents + ' 分') : ''))
    notifications.push(row.agent_id, {
      type: 'withdrawal_reviewed', title: decision === 'approved' ? '提现审核通过' : '提现申请已驳回',
      body: '金额 ¥' + (row.amount_cents / 100).toFixed(2) + (note ? ('；备注：' + String(note).slice(0, 100)) : ''),
      link: '/distribution', ref_id: id
    })
  }
  return decorate(get('SELECT * FROM withdrawals WHERE id=?', [id]), { mask: false, agent: true })
}

// 后台打款：approved -> paid，幂等
function pay(id, { trade_no } = {}, reviewerId) {
  const row = get('SELECT * FROM withdrawals WHERE id=?', [id])
  if (!row) throw Object.assign(new Error('提现申请不存在'), { status: 404 })
  if (row.status === 'paid') return decorate(row, { mask: false, agent: true })
  if (row.status !== 'approved') throw Object.assign(new Error('仅待打款申请可标记已打款'), { status: 409 })
  const ts = now()
  const changed = run('UPDATE withdrawals SET status=?, trade_no=?, reviewer_id=?, paid_at=?, updated_at=? WHERE id=? AND status=?',
    ['paid', String(trade_no || '').slice(0, 100), reviewerId, ts, ts, id, 'approved'])
  if (changed.changes > 0) {
    riskLog.log(row.agent_id, 'withdraw_pay', '提现 ' + id + ' 标记已打款 ' + row.amount_cents + ' 分')
    notifications.push(row.agent_id, {
      type: 'withdrawal_paid', title: '提现已打款',
      body: '提现 ¥' + (row.amount_cents / 100).toFixed(2) + ' 已完成打款，手续费 ¥' + ((row.fee_cents || 0) / 100).toFixed(2) + '，实到 ¥' + ((row.actual_cents || row.amount_cents) / 100).toFixed(2),
      link: '/distribution', ref_id: id
    })
  }
  return decorate(get('SELECT * FROM withdrawals WHERE id=?', [id]), { mask: false, agent: true })
}

module.exports = { CHANNELS, CHANNEL_LABELS, STATUS_LABELS, balanceOf, myList, allList, apply, review, pay, maskAccount }
