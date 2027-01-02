'use strict'
// 个人中心与红娘工作台「今日待办 + 收益概览」唯一真相源：只给可行动项，不堆后台运营职能
const { get, all } = require('../db')
const { isVipActive } = require('../utils/helpers')
const settings = require('./settings')
const credits = require('./credits')
const commissions = require('./commissions')
const match = require('./match')

function item(key, label, detail, link, cta, level = 'normal', count = 0) {
  return { key, label, detail, link, cta, level, count }
}

// 相亲者：待认证 / 资料完善 / 中意与约见进展 / 会员与礼遇值 / 签到与通知；礼遇值换算为「可查看几位」
function seekerOverview(userId) {
  const u = get('SELECT * FROM users WHERE id=?', [userId])
  if (!u) return { todos: [], credits: null, earnings: null, signin: { done: true, points: 0 } }
  const viewCost = credits.viewCost()
  const balance = credits.balanceOf(userId)
  const canView = viewCost > 0 ? Math.floor(balance / viewCost) : 0
  const vipActive = isVipActive(u)
  const vipDays = u.vip_expires_at ? Math.ceil((Date.parse(String(u.vip_expires_at).replace(' ', 'T')) - Date.now()) / 86400000) : 0
  const p = get('SELECT completeness FROM profiles WHERE user_id=?', [userId])
  const completeness = (p && Number(p.completeness)) || 0
  const pendingVerify = get("SELECT COUNT(*) AS n FROM verifications WHERE user_id=? AND status IN ('pending','manual')", [userId]).n
  const rejectedVerify = get("SELECT COUNT(*) AS n FROM verifications WHERE user_id=? AND status='rejected'", [userId]).n
  const unread = get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL', [userId]).n
  const interestCnt = get("SELECT COUNT(*) AS n FROM interests WHERE (from_user=? OR to_user=?) AND status IN ('pending','arranging')", [userId, userId]).n
  const arrangeCnt = get("SELECT COUNT(*) AS n FROM date_arrangements WHERE (user_a=? OR user_b=?) AND status IN ('pending','confirmed','scheduled')", [userId, userId]).n
  const incomingCnt = get("SELECT COUNT(*) AS n FROM direct_dates WHERE to_user=? AND status='pending'", [userId]).n
  const toConfirmCnt = get("SELECT COUNT(*) AS n FROM direct_dates WHERE from_user=? AND status='locked'", [userId]).n
  const today = new Date().toISOString().slice(0, 10)
  const signed = !!get("SELECT 1 FROM point_logs WHERE user_id=? AND reason LIKE ? AND created_at>=?", [userId, '每日签到%', today + 'T00:00:00'])

  const todos = []
  if (incomingCnt > 0) todos.push(item('direct_incoming', '收到约见申请，等待回应', '对方已凭累计礼物获得约见资格，可查看对方资料后选择同意或拒绝', '/arrangements?tab=direct', '去回应', 'high', incomingCnt))
  if (toConfirmCnt > 0) todos.push(item('direct_confirm', '约见已锁约，等待确认完成', '见面后确认完成；超时未确认将按约定时限自动视为完成', '/arrangements?tab=direct', '去确认', 'high', toConfirmCnt))
  if (arrangeCnt > 0) todos.push(item('arrangements', '面约见有新的进展', '红娘已发起或排定时间地点，点击查看流程节点与当前卡点', '/arrangements?tab=arrangements', '查看进展', 'high', arrangeCnt))
  if (interestCnt > 0) todos.push(item('interests', '中意等待红娘安排', '表达中意后由双方归属红娘组织面约见', '/arrangements?tab=interests', '查看中意', 'normal', interestCnt))
  if (pendingVerify > 0) todos.push(item('verify_pending', '实名材料审核中', '认证材料已提交，通过后会点亮认证勋章', '/me/profile', '查看认证', 'normal', pendingVerify))
  if (rejectedVerify > 0) todos.push(item('verify_rejected', '认证材料需重新提交', '请按审核意见补充清晰的证件照片', '/me/profile', '重新提交', 'high', rejectedVerify))
  const ve = require('./verify-expiry')
  const trust = require('./profile').trustProfile(userId)
  if (trust.expired_count > 0) {
    const blocked = ve.effectiveOf(userId, 'realname')
    todos.push(item('verify_expired', '认证已到期·需更新材料', blocked && blocked.state === 'blocked'
      ? '实名认证已超过宽限期，发起直接约见、报名线下活动与红娘入驻核验已暂停；更新认证材料后自动恢复'
      : '到期认证标识已暂不可展示，已购会员、礼遇值与进行中的约见不受影响；原地提交新认证材料即可恢复',
    '/me/profile', '去更新材料', 'high', trust.expired_count))
  } else if (trust.expiring_count > 0) {
    todos.push(item('verify_expiring', '认证即将到期', '可提前更新认证材料，避免到期后认证标识灰显', '/me/profile', '去更新材料', 'normal', trust.expiring_count))
  }
  if (!vipActive) todos.push(item('vip_expired', u.vip_expires_at ? '会员已到期' : '尚未开通会员', '开通会员后可用礼遇值查看清晰照片与完整资料（不含联系方式）', '/me/membership', '开通会员', 'high'))
  else if (vipDays > 0 && vipDays <= 7) todos.push(item('vip_soon', `会员将在 ${vipDays} 天后到期`, '及时续费可继续查看清晰资料并获赠礼遇值', '/me/membership', '去续费', 'normal'))
  if (vipActive && canView < 1 && u.vip_expires_at) todos.push(item('credits_low', '礼遇值不足，暂不能查看新资料', `查看一位相亲者资料需 ${viewCost} 礼遇值，充值后立即继续`, '/me?recharge=1', '去充值', 'normal'))
  if (completeness < 60) todos.push(item('profile', `资料完善度 ${completeness}%`, '补充基础条件、价值观与趣味问答，让红娘与对方更快了解你', '/me/profile', '完善资料', 'normal'))
  if (!signed) todos.push(item('signin', '今日签到可领积分', `签到可得 ${settings.num('point_signin', 5)} 积分，积分可兑换会员时长`, '/me', '立即签到', 'normal'))
  if (unread > 0) todos.push(item('notifications', '有新的通知消息', '包含约见进展、认证结果与礼遇值变动', '/notifications', '去查看', 'normal', unread))
  // 高优先级优先，同级按业务先后展示
  const rank = { high: 0, normal: 1 }
  todos.sort((a, b) => rank[a.level] - rank[b.level])

  let earnings = null
  if (settings.flag('seeker_distribution_enabled')) {
    const dist = commissions.myDistribution(userId)
    earnings = {
      available_cents: dist.available_cents || 0, total_cents: dist.total_cents || 0,
      pending_cents: dist.pending_cents || 0, paid_cents: dist.paid_cents || 0
    }
  }
  return {
    todos,
    credits: {
      balance, view_cost: viewCost, can_view: canView,
      vip_active: vipActive, vip_expires_at: u.vip_expires_at || '', vip_days: vipDays,
      points: u.points || 0
    },
    earnings,
    signin: { done: signed, points: settings.num('point_signin', 5) }
  }
}

// 红娘：首屏聚合日常作业待办 + 收益/相亲团摘要；后台职能（CDK/审核日志/活动发布）不进入工作台
function matchmakerOverview(user) {
  const id = user.id
  const unread = get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL', [id]).n
  const verifyCnt = match.pendingVerifications(user).length
  const interestCnt = get(`SELECT COUNT(*) AS n FROM interests i
    JOIN users ua ON ua.id=i.from_user JOIN users ub ON ub.id=i.to_user
    WHERE (ua.agent_matchmaker_id=? OR ub.agent_matchmaker_id=?) AND i.status='pending'`, [id, id]).n
  const toConfirm = get(`SELECT COUNT(*) AS n FROM date_arrangements
    WHERE status='pending' AND ((matchmaker_a=? AND ma_status='pending') OR (matchmaker_b=? AND mb_status='pending'))`, [id, id]).n
  const toSchedule = get(`SELECT COUNT(*) AS n FROM date_arrangements
    WHERE status='confirmed' AND (matchmaker_a=? OR matchmaker_b=?)`, [id, id]).n
  const toFeedback = get(`SELECT COUNT(*) AS n FROM date_arrangements
    WHERE status='scheduled' AND (matchmaker_a=? OR matchmaker_b=?)`, [id, id]).n
  const toFollow = get(`SELECT COUNT(*) AS n FROM users u LEFT JOIN profiles p ON p.user_id=u.id
    WHERE u.agent_matchmaker_id=? AND u.role='seeker'
      AND (COALESCE(p.completeness,0) < 60 OR NOT EXISTS(SELECT 1 FROM verifications v WHERE v.user_id=u.id AND v.status='approved'))`, [id]).n
  const followupCnt = match.pendingFollowups(user)
  const activityMutualCnt = settings.num('activity_followup_hours', 48) > 0 ? match.pendingActivityFollowups(user).length : 0
  const ve = require('./verify-expiry')
  const circleExpired = all("SELECT id FROM users WHERE agent_matchmaker_id=? AND role='seeker'", [id])
    .filter(s => {
      const e = ve.effectiveOf(s.id, 'realname')
      return e && e.expired
    }).length

  const todos = []
  if (activityMutualCnt > 0) todos.push(item('activity_mutual', '活动心动互选待建联回访', '双方现场互选成功，建立中意单后可组织面约见', '/activities', '去建联', 'high', activityMutualCnt))
  if (followupCnt > 0) todos.push(item('crm_followup', '今日需跟进相亲者', '按预约时间或跟进间隔筛选，记录每次沟通与下次联系时间', '/workbench?tab=crm&due=today', '去跟进', 'high', followupCnt))
  if (verifyCnt > 0) todos.push(item('verifications', '认证材料待人工复核', '查看证件照与 OCR 结果，通过后点亮认证勋章', '/workbench?tab=verifications', '去复核', 'high', verifyCnt))
  if (toConfirm > 0) todos.push(item('arr_confirm', '面约见待确认接单', '双方归属红娘确认后即可排定时间地点', '/workbench?tab=arrangements', '去确认', 'high', toConfirm))
  if (toSchedule > 0) todos.push(item('arr_schedule', '已确认的面约见待排期', '排定时间地点后自动通知双方，超时未排期将自动关闭', '/workbench?tab=arrangements', '去排期', 'high', toSchedule))
  if (toFeedback > 0) todos.push(item('arr_feedback', '面约见待记录反馈', '见面后记录双方印象；超时未记录将自动结单', '/workbench?tab=arrangements', '去记录', 'normal', toFeedback))
  if (interestCnt > 0) todos.push(item('interests', '中意单待发起约见', '为达成中意的两位相亲者发起面约见', '/workbench?tab=interests', '去安排', 'normal', interestCnt))
  if (toFollow > 0) todos.push(item('circle_follow', '相亲团成员待跟进', '有成员尚未完善资料或未完成实名，可针对性引导', '/circle', '查看相亲团', 'normal', toFollow))
  if (circleExpired > 0) todos.push(item('circle_verify_expired', '相亲团成员实名认证已到期', '可提醒成员在「婚恋资料」原地更新材料，恢复认证标识与相关能力', '/circle', '查看相亲团', 'high', circleExpired))
  if (unread > 0) todos.push(item('notifications', '有新的通知消息', '包含约见节点、认证与收益变动', '/notifications', '去查看', 'normal', unread))
  const rank = { high: 0, normal: 1 }
  todos.sort((a, b) => rank[a.level] - rank[b.level])

  const dist = commissions.myDistribution(id)
  return {
    todos,
    earnings: {
      available_cents: dist.available_cents || 0, total_cents: dist.total_cents || 0,
      pending_cents: dist.pending_cents || 0, paid_cents: dist.paid_cents || 0,
      min_cents: dist.min_cents || 10000
    },
    circle: {
      seekers: dist.seekers || 0, subagents: dist.subagents || 0, invite_code: dist.invite_code || ''
    }
  }
}

module.exports = { seekerOverview, matchmakerOverview }
