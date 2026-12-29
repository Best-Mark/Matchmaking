'use strict'
// 资金类关键操作留痕 + 只读账目守恒自检（发现不一致只记录/告警，绝不自动改账）
const { get, all, run } = require('../db')
const { now, uid } = require('../utils/helpers')

function log(userId, kind, detail = '') {
  try {
    run('INSERT INTO risk_logs(id,user_id,kind,detail,created_at) VALUES(?,?,?,?,?)',
      [uid('rk_'), userId || null, String(kind || '').slice(0, 80), String(detail || '').slice(0, 1000), now()])
    return true
  } catch (e) {
    console.error('[risk-log] write failed', kind, e.message)
    return false
  }
}

// 只读自检：礼遇值余额 = 礼遇值流水累计；拒绝/超时退款与退款标记一致
function selfCheck() {
  const issues = []
  const rows = all('SELECT id, credit_balance FROM users')
  for (const u of rows) {
    const sum = all('SELECT COALESCE(SUM(delta),0) AS n FROM credit_logs WHERE user_id=?', [u.id])[0].n
    if ((Number(u.credit_balance) || 0) !== sum) {
      issues.push({ kind: 'credit_balance_mismatch', user_id: u.id, balance: u.credit_balance, ledger_sum: sum })
      log(u.id, 'self_check_mismatch', '礼遇值余额=' + u.credit_balance + ' 流水累计=' + sum)
    }
  }
  // 仅存量预扣赠礼约见需校验退款标记；新约见无预扣资金，refunded 恒为 0
  const badRefunds = all("SELECT id,from_user,gift_credits,status FROM direct_dates WHERE gift_credits>0 AND ((status IN ('declined','expired') AND refunded=0) OR (status IN ('pending','locked','disputed') AND refunded=1))")
  for (const d of badRefunds) {
    issues.push({ kind: 'direct_date_refund_mismatch', ref_id: d.id, user_id: d.from_user })
    log(d.from_user, 'self_check_refund_mismatch', '赠礼约见退款标记不一致 ' + d.id)
  }
  const badSettles = all("SELECT id,from_user,gift_credits,settled_credits,refunded_credits,platform_fee_credits FROM direct_dates WHERE status IN ('completed','arbitrated') AND settled_credits + refunded_credits + platform_fee_credits <> gift_credits")
  for (const d of badSettles) {
    issues.push({ kind: 'direct_date_settle_mismatch', ref_id: d.id, user_id: d.from_user })
    log(d.from_user, 'self_check_settle_mismatch', '赠礼约见结算总额不一致 ' + d.id)
  }
  const badCommissions = all('SELECT id,agent_id,amount_cents,platform_fee_cents,net_cents FROM commissions WHERE amount_cents <> platform_fee_cents + net_cents')
  for (const c of badCommissions) {
    issues.push({ kind: 'commission_settle_mismatch', ref_id: c.id, user_id: c.agent_id })
    log(c.agent_id, 'self_check_commission_mismatch', '佣金结算净额与抽佣之和不一致 ' + c.id)
  }
  const badWithdrawals = all('SELECT id,agent_id,amount_cents,fee_cents,actual_cents FROM withdrawals WHERE amount_cents <> fee_cents + actual_cents')
  for (const w of badWithdrawals) {
    issues.push({ kind: 'withdraw_fee_mismatch', ref_id: w.id, user_id: w.agent_id })
    log(w.agent_id, 'self_check_withdraw_fee_mismatch', '提现金额与手续费/实到之和不一致 ' + w.id)
  }
  const badGifts = all('SELECT id,from_user,credits,net_credits,platform_fee_credits FROM gift_sends WHERE credits <> net_credits + platform_fee_credits')
  for (const g of badGifts) {
    issues.push({ kind: 'gift_settle_mismatch', ref_id: g.id, user_id: g.from_user })
    log(g.from_user, 'self_check_gift_settle_mismatch', '礼物打赏结算总额不一致 ' + g.id)
  }
  const feeLedger = get("SELECT COALESCE(SUM(amount),0) AS n FROM platform_fees WHERE unit='credit' AND kind IN ('gift_settle','gift_tip')").n
  const feeOnDates = get('SELECT COALESCE(SUM(platform_fee_credits),0) AS n FROM direct_dates').n
  const feeOnGifts = get('SELECT COALESCE(SUM(platform_fee_credits),0) AS n FROM gift_sends').n
  if (feeLedger !== feeOnDates + feeOnGifts) {
    issues.push({ kind: 'platform_fee_ledger_mismatch', ledger: feeLedger, rows: feeOnDates + feeOnGifts })
    log(null, 'self_check_platform_fee_mismatch', '礼物抽佣台账=' + feeLedger + ' 业务表=' + (feeOnDates + feeOnGifts))
  }
  const centLedger = get("SELECT COALESCE(SUM(amount),0) AS n FROM platform_fees WHERE unit='cent' AND kind IN ('commission_settle','withdraw_fee')").n
  const centOnCommissions = get('SELECT COALESCE(SUM(platform_fee_cents),0) AS n FROM commissions').n
  const centOnWithdrawals = get('SELECT COALESCE(SUM(fee_cents),0) AS n FROM withdrawals').n
  if (centLedger !== centOnCommissions + centOnWithdrawals) {
    issues.push({ kind: 'platform_fee_cent_ledger_mismatch', ledger: centLedger, rows: centOnCommissions + centOnWithdrawals })
    log(null, 'self_check_platform_fee_cent_mismatch', '分单位抽佣/手续费台账=' + centLedger + ' 业务表=' + (centOnCommissions + centOnWithdrawals))
  }
  const openDp = all("SELECT id,direct_date_id FROM direct_date_disputes WHERE status='open'")
  for (const dp of openDp) {
    const d = get('SELECT status FROM direct_dates WHERE id=?', [dp.direct_date_id])
    if (!d || d.status !== 'disputed') {
      issues.push({ kind: 'direct_date_dispute_mismatch', ref_id: dp.id })
      log(null, 'self_check_dispute_mismatch', '纠纷与约见冻结状态不一致 ' + dp.id)
    }
  }
  return { ok: issues.length === 0, issues, checked_at: now(), users_checked: rows.length }
}

module.exports = { log, selfCheck }
