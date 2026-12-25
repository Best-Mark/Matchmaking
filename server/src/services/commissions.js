'use strict'
// 红娘分销体系：归属红娘绑定（归因零丢失）、CDK 兑换、付费入驻、订单分佣
const { get, all, run, tx } = require('../db')
const { now, uid, clamp, jsonParse } = require('../utils/helpers')
const withdrawals = require('./withdrawals')
const settings = require('./settings')
const fees = require('./fees')
const riskLog = require('./risk-log')

function genInviteCode() {
  const prefix = String(settings.cfg('cdk_prefix', 'MM') || 'MM').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'MM'
  for (let i = 0; i < 10; i++) {
    const code = prefix + uid().slice(0, 8).toUpperCase()
    if (!get('SELECT id FROM users WHERE invite_code=?', [code])) return code
  }
  return prefix + Date.now().toString(36).toUpperCase()
}

function genCdkCode() {
  const prefix = String(settings.cfg('cdk_prefix', 'MM') || 'MM').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'MM'
  for (let i = 0; i < 10; i++) {
    const code = prefix + '-CDK-' + uid().slice(0, 4).toUpperCase() + uid().slice(0, 4).toUpperCase()
    if (!get('SELECT id FROM cdks WHERE code=?', [code])) return code
  }
  return prefix + '-CDK-' + Date.now().toString(36).toUpperCase()
}

// 相亲者注册必须归属红娘：通过红娘邀请码绑定，首次绑定后不可改（邀请归因零丢失）
function bindAgentByCode(seekerId, code) {
  if (!code) return null
  const agent = get("SELECT id FROM users WHERE invite_code=? AND role='matchmaker' AND status='active'", [String(code).trim()])
  if (!agent) throw Object.assign(new Error('红娘邀请码无效'), { status: 400 })
  const u = get('SELECT agent_matchmaker_id FROM users WHERE id=?', [seekerId])
  if (u && u.agent_matchmaker_id) return u.agent_matchmaker_id // 已有归属，绝不覆盖
  tx(() => {
    run('UPDATE users SET agent_matchmaker_id=?, invited_by=?, updated_at=? WHERE id=?', [agent.id, agent.id, now(), seekerId])
    run('UPDATE crm_profiles SET matchmaker_id=?, updated_at=? WHERE user_id=?', [agent.id, now(), seekerId])
  })
  return agent.id
}

// 幂等升级为红娘角色（付费或 CDK 兑换的共同落点）
function activateMatchmaker(userId, inviterId) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') return { user_id: userId, invite_code: u.invite_code, already: true }
  tx(() => {
    const code = u.invite_code || genInviteCode()
    // 邀请归因零丢失：已有归属红娘时绝不覆盖（平台 CDK 的签发人可能是管理员，不能当分销上级）
    const parent = u.invited_by || inviterId || null
    run("UPDATE users SET role='matchmaker', invite_code=?, invited_by=?, updated_at=? WHERE id=?", [code, parent, now(), userId])
    run('UPDATE crm_profiles SET matchmaker_id=?, updated_at=? WHERE user_id=?', [userId, now(), userId])
    if (parent && parent !== userId) {
      const p = get('SELECT role FROM users WHERE id=?', [parent])
      if (p && p.role === 'matchmaker') {
        run('INSERT INTO commissions(id,agent_id,from_user_id,order_id,amount_cents,rate,kind,created_at) VALUES(?,?,?,?,?,?,?,?)',
          [uid('cm_'), parent, userId, '', 0, settings.num('commission_rate_subagent', 0.1), 'subagent_join', now()])
      }
    }
  })
  return { user_id: userId, invite_code: get('SELECT invite_code FROM users WHERE id=?', [userId]).invite_code }
}

// CDK 生成（平台后台或红娘分销发放）
function issueCdk({ issuer_id, count = 1, batch = '', expires_at = '', max_uses = 1 } = {}) {
  const n = clamp(count, 1, 100, 1)
  const uses = clamp(max_uses, 1, 100, 1)
  const created = []
  tx(() => {
    for (let i = 0; i < n; i++) {
      const id = uid('cdk_'), code = genCdkCode()
      run('INSERT INTO cdks(id,code,batch,role_target,status,max_uses,used_count,expires_at,issuer_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
        [id, code, String(batch || '').slice(0, 50), 'matchmaker', 'unused', uses, 0, expires_at || null, issuer_id || null, now()])
      created.push(code)
    }
  })
  return { count: n, codes: created }
}

function redeemCdk(userId, code) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') throw Object.assign(new Error('已是红娘角色'), { status: 409 })
  const c = get('SELECT * FROM cdks WHERE code=?', [String(code || '').trim()])
  if (!c) throw Object.assign(new Error('CDK 兑换码不存在'), { status: 404 })
  if (c.status === 'used' || c.used_count >= c.max_uses) throw Object.assign(new Error('CDK 已使用'), { status: 409 })
  if (c.expires_at && c.expires_at < now()) throw Object.assign(new Error('CDK 已过期'), { status: 409 })
  tx(() => {
    const used = c.used_count + 1
    run('UPDATE cdks SET used_count=?, status=?, used_by=?, used_at=? WHERE id=?',
      [used, used >= c.max_uses ? 'used' : 'unused', userId, now(), c.id])
    run('UPDATE cdks SET status=? WHERE id=? AND used_count >= max_uses', ['used', c.id])
    // 签发人是分销上级；若签发人未填则沿用注册归属红娘
    activateMatchmaker(userId, c.issuer_id || u.agent_matchmaker_id)
  })
  return { ok: true, role: 'matchmaker', invite_code: get('SELECT invite_code FROM users WHERE id=?', [userId]).invite_code }
}

// 每笔佣金结算按可配比例抽平台佣金，净额计入红娘可提现余额，写台账与风控日志（幂等）
function insertCommission({ agentId, fromUserId, orderId, amount, rate, kind }) {
  if (amount <= 0) return
  const fee = fees.calcCommissionFee(amount)
  const net = amount - fee
  const feeRate = fees.commissionSettleRate()
  tx(() => {
    run(`INSERT INTO commissions(id,agent_id,from_user_id,order_id,amount_cents,platform_fee_cents,net_cents,rate,kind,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
      [uid('cm_'), agentId, fromUserId, orderId, amount, fee, net, rate, kind, now()])
    fees.ledger({ userId: agentId, kind: 'commission_settle', refId: orderId, amount: fee, unit: 'cent', rate: feeRate, note: kind })
  })
  if (fee > 0) riskLog.log(agentId, 'commission_settle_fee', '订单 ' + orderId + ' 佣金 ' + amount + ' 分，抽佣 ' + fee + ' 分，净额 ' + net + ' 分')
}

// 订单支付成功后结算分销佣金（幂等：同订单同获利人只结算一次）
function settleForOrder(order) {
  const buyer = get('SELECT id, role, agent_matchmaker_id, invited_by FROM users WHERE id=?', [order.user_id])
  if (!buyer || !order.amount_cents) return
  if (order.order_type === 'matchmaker') {
    // 新红娘入驻付费 -> 邀请其入驻的上级红娘拿分销佣金
    const parent = buyer.invited_by
    if (!parent) return
    const p = get('SELECT id, role FROM users WHERE id=?', [parent])
    if (!p || p.role !== 'matchmaker') return
    const rate = clamp(settings.num('commission_rate_subagent', 0.1), 0, 1, 0.1)
    const amount = Math.round(order.amount_cents * rate)
    if (amount <= 0) return
    const dup = get('SELECT id FROM commissions WHERE order_id=? AND agent_id=? AND kind=?', [order.id, parent, 'subagent_pay'])
    if (dup) return
    insertCommission({ agentId: parent, fromUserId: order.user_id, orderId: order.id, amount, rate, kind: 'subagent_pay' })
    return
  }
  // 相亲者的会员/单次查看付费 -> 归属红娘拿佣金，归属红娘的上级再拿二级分销佣金
  const agentId = buyer.agent_matchmaker_id
  if (!agentId) return
  const agent = get('SELECT id, role, invited_by FROM users WHERE id=?', [agentId])
  if (!agent || agent.role !== 'matchmaker') return
  const rate1 = clamp(settings.num('commission_rate_seeker', 0.2), 0, 1, 0.2)
  const amt1 = Math.round(order.amount_cents * rate1)
  const dup1 = get('SELECT id FROM commissions WHERE order_id=? AND agent_id=? AND kind=?', [order.id, agentId, 'seeker_pay'])
  if (!dup1 && amt1 > 0) {
    insertCommission({ agentId, fromUserId: order.user_id, orderId: order.id, amount: amt1, rate: rate1, kind: 'seeker_pay' })
  }
  if (agent.invited_by && agent.invited_by !== agentId) {
    const up = get('SELECT id, role FROM users WHERE id=?', [agent.invited_by])
    if (up && up.role === 'matchmaker') {
      const rate2 = clamp(settings.num('commission_rate_subagent', 0.1), 0, 1, 0.1)
      const amt2 = Math.round(order.amount_cents * rate2)
      const dup2 = get('SELECT id FROM commissions WHERE order_id=? AND agent_id=? AND kind=?', [order.id, up.id, 'subagent_pay'])
      if (!dup2 && amt2 > 0) {
        insertCommission({ agentId: up.id, fromUserId: order.user_id, orderId: order.id, amount: amt2, rate: rate2, kind: 'subagent_pay' })
      }
    }
  }
}

function myDistribution(agentId) {
  const u = get('SELECT invite_code, invited_by FROM users WHERE id=?', [agentId])
  const seekers = get("SELECT COUNT(*) AS n FROM users WHERE agent_matchmaker_id=? AND role='seeker'", [agentId]).n
  const subagents = get("SELECT COUNT(*) AS n FROM users WHERE invited_by=? AND role='matchmaker'", [agentId]).n
  const totalCents = get("SELECT COALESCE(SUM(net_cents),0) AS n FROM commissions WHERE agent_id=? AND status='settled'", [agentId]).n
  const orders = all('SELECT * FROM commissions WHERE agent_id=? ORDER BY created_at DESC LIMIT 50', [agentId])
  return Object.assign({
    invite_code: u ? u.invite_code : '',
    parent_id: u ? u.invited_by : null,
    seekers, subagents, total_cents: totalCents,
    items: orders.map(c => Object.assign({}, c, {
      from_user: (get('SELECT nickname FROM users WHERE id=?', [c.from_user_id]) || {}).nickname || c.from_user_id
    }))
  }, withdrawals.balanceOf(agentId))
}

// 邀请相亲者名单 + 注册/资料/认证/付费/中意/约见进度跟踪（按归属红娘）
const PROGRESS_STAGES = ['registered', 'profile', 'verified', 'paid', 'interested', 'arranged', 'met']
const PROGRESS_LABELS = {
  registered: '已注册', profile: '已填资料', verified: '已实名', paid: '已付费',
  interested: '已表达中意', arranged: '已安排约见', met: '已面约'
}

function progressOf(r, threshold) {
  if (r.met_cnt > 0) return 'met'
  if (r.arr_cnt > 0) return 'arranged'
  if (r.interest_cnt > 0) return 'interested'
  if (r.paid_cnt > 0) return 'paid'
  if (r.verified_cnt > 0) return 'verified'
  if ((r.completeness || 0) > 0) return 'profile'
  return 'registered'
}

function inviteesOf(agentId, { stage, keyword, page = 1, size = 30 } = {}) {
  const threshold = settings.num('point_complete_threshold', 80)
  let sql = `SELECT u.id AS user_id, u.nickname, u.phone, u.status, u.created_at AS reg_at, u.vip_level,
       p.completeness, p.city, p.gender, p.birth_year,
       c.stage AS crm_stage, c.internal_tags,
       (SELECT COUNT(*) FROM verifications v WHERE v.user_id=u.id AND v.status='approved') AS verified_cnt,
       (SELECT COUNT(*) FROM verifications v WHERE v.user_id=u.id AND v.status='pending') AS pending_verify_cnt,
       (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND o.status='paid') AS paid_cnt,
       (SELECT COALESCE(SUM(o.amount_cents),0) FROM orders o WHERE o.user_id=u.id AND o.status='paid') AS paid_cents,
       (SELECT COUNT(*) FROM interests i WHERE i.from_user=u.id OR i.to_user=u.id) AS interest_cnt,
       (SELECT COUNT(*) FROM date_arrangements da WHERE da.user_a=u.id OR da.user_b=u.id) AS arr_cnt,
       (SELECT COUNT(*) FROM date_arrangements da WHERE (da.user_a=u.id OR da.user_b=u.id) AND da.status='met') AS met_cnt,
       (SELECT da.status FROM date_arrangements da WHERE da.user_a=u.id OR da.user_b=u.id ORDER BY da.created_at DESC LIMIT 1) AS arr_status
       FROM users u
       LEFT JOIN profiles p ON p.user_id=u.id
       LEFT JOIN crm_profiles c ON c.user_id=u.id
       WHERE u.agent_matchmaker_id=? AND u.role='seeker'`
  const params = [agentId]
  if (keyword) {
    sql += ' AND (u.nickname LIKE ? OR u.phone LIKE ?)'
    const k = '%' + String(keyword).trim() + '%'
    params.push(k, k)
  }
  sql += ' ORDER BY u.created_at DESC'
  const rows = all(sql, params).map(r => {
    const progress = progressOf(r, threshold)
    return Object.assign({}, r, {
      age: r.birth_year ? new Date().getFullYear() - r.birth_year : null,
      internal_tags: jsonParse(r.internal_tags, []),
      progress,
      progress_label: PROGRESS_LABELS[progress],
      profile_complete: (r.completeness || 0) >= threshold,
      steps: {
        registered: true,
        profile: (r.completeness || 0) > 0,
        verified: r.verified_cnt > 0,
        paid: r.paid_cnt > 0,
        interested: r.interest_cnt > 0,
        arranged: r.arr_cnt > 0,
        met: r.met_cnt > 0
      }
    })
  })
  const stats = {}
  for (const s of PROGRESS_STAGES) stats[s] = rows.filter(r => r.progress === s).length
  const filtered = stage && PROGRESS_STAGES.includes(stage) ? rows.filter(r => r.progress === stage) : rows
  const n = Math.max(1, Number(page) || 1), sz = clamp(Number(size) || 30, 1, 100, 30)
  return {
    items: filtered.slice((n - 1) * sz, n * sz),
    total: filtered.length,
    stats: Object.assign({ total: rows.length }, stats),
    stages: PROGRESS_STAGES.map(s => ({ value: s, label: PROGRESS_LABELS[s] }))
  }
}

function myAgent(userId) {
  const u = get('SELECT agent_matchmaker_id FROM users WHERE id=?', [userId])
  if (!u || !u.agent_matchmaker_id) return null
  const a = get('SELECT id,nickname,avatar,invite_code FROM users WHERE id=?', [u.agent_matchmaker_id])
  return a || null
}

function listCdks({ issuer_id } = {}) {
  let sql = 'SELECT c.*, u.nickname AS used_by_nickname FROM cdks c LEFT JOIN users u ON u.id=c.used_by WHERE 1=1'
  const params = []
  if (issuer_id) { sql += ' AND c.issuer_id=?'; params.push(issuer_id) }
  sql += ' ORDER BY c.created_at DESC LIMIT 100'
  return all(sql, params)
}

module.exports = {
  genInviteCode, bindAgentByCode, activateMatchmaker, issueCdk, redeemCdk,
  settleForOrder, myDistribution, myAgent, listCdks, inviteesOf, PROGRESS_STAGES, PROGRESS_LABELS
}
