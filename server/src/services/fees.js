'use strict'
// 平台抽佣与提现手续费唯一口径：配置中心参数 + 向下取整 + 全量台账
const { all, run } = require('../db')
const { clamp, now, uid } = require('../utils/helpers')
const settings = require('./settings')

function rate(key, max, fallback) { return clamp(settings.num(key, fallback), 0, max, fallback) }
// 礼物赠送抽佣：专用参数、后台可配，默认 10% 开启；0=关闭，上限 50%
function giftTipRate() { return rate('gift_tip_commission_rate', 0.5, 0.1) }
// gift_settle_commission_rate 仅用于存量预扣赠礼约见结算抽佣
function giftSettleRate() { return rate('gift_settle_commission_rate', 0.5, 0) }
function commissionSettleRate() { return rate('commission_settle_fee_rate', 0.5, 0) }
function withdrawFeeRate() { return rate('withdraw_fee_rate', 1, 0.01) }
function withdrawFeeFixed() { return Math.max(0, Math.round(settings.num('withdraw_fee_fixed_cents', 0))) }

function calcGiftTipFee(credits) { return Math.floor(Math.max(0, Number(credits) || 0) * giftTipRate()) }
function calcGiftFee(credits) { return Math.floor(Math.max(0, Number(credits) || 0) * giftSettleRate()) }
function calcCommissionFee(cents) { return Math.floor(Math.max(0, Number(cents) || 0) * commissionSettleRate()) }
// 手续费从提现金额内扣，最多不超过申请额，避免实到为负
function calcWithdrawFee(cents) {
  const n = Math.max(0, Number(cents) || 0)
  return Math.min(n, Math.floor(n * withdrawFeeRate()) + withdrawFeeFixed())
}

function ledger({ userId = null, kind, refId = '', amount, unit = 'cent', rate: r = 0, note = '' } = {}) {
  if (!amount || !kind) return
  run(`INSERT INTO platform_fees(id,user_id,kind,ref_id,amount,unit,rate,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
    [uid('pf_'), userId, kind, String(refId), amount, unit, r, String(note || '').slice(0, 200), now()])
}

function list({ kind } = {}) {
  const rows = kind ? all('SELECT * FROM platform_fees WHERE kind=? ORDER BY created_at DESC LIMIT 100', [kind])
    : all('SELECT * FROM platform_fees ORDER BY created_at DESC LIMIT 100')
  return rows.map(r => Object.assign({}, r, { rate: Number(r.rate), fee_label: (r.unit === 'credit' ? (r.amount + ' 权益值') : ('¥' + (r.amount / 100).toFixed(2))) }))
}

module.exports = {
  giftTipRate, giftSettleRate, commissionSettleRate, withdrawFeeRate, withdrawFeeFixed,
  calcGiftTipFee, calcGiftFee, calcCommissionFee, calcWithdrawFee, ledger, list
}
