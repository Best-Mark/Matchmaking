'use strict'
// 资金类关键操作留痕 + 只读账目守恒自检（发现不一致只记录/告警，绝不自动改账）
const { all, run } = require('../db')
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

// 只读自检：权益值余额 = 权益值流水累计；拒绝/超时退款与退款标记一致
function selfCheck() {
  const issues = []
  const rows = all('SELECT id, credit_balance FROM users')
  for (const u of rows) {
    const sum = all('SELECT COALESCE(SUM(delta),0) AS n FROM credit_logs WHERE user_id=?', [u.id])[0].n
    if ((Number(u.credit_balance) || 0) !== sum) {
      issues.push({ kind: 'credit_balance_mismatch', user_id: u.id, balance: u.credit_balance, ledger_sum: sum })
      log(u.id, 'self_check_mismatch', '权益值余额=' + u.credit_balance + ' 流水累计=' + sum)
    }
  }
  const badRefunds = all("SELECT id,from_user,gift_credits FROM direct_dates WHERE (status IN ('declined','expired') AND refunded=0) OR (status NOT IN ('declined','expired') AND refunded=1)")
  for (const d of badRefunds) {
    issues.push({ kind: 'direct_date_refund_mismatch', ref_id: d.id, user_id: d.from_user })
    log(d.from_user, 'self_check_refund_mismatch', '赠礼约见退款标记不一致 ' + d.id)
  }
  return { ok: issues.length === 0, issues, checked_at: now(), users_checked: rows.length }
}

module.exports = { log, selfCheck }
