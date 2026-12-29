'use strict'
// 付费查看资料（永不含联系信息）+ 中意 + 单/双红娘组织面约见
const { get, all, run, tx } = require('../db')
const { now, uid, isVipActive, jsonParse } = require('../utils/helpers')
const { publicProfile, badgesOf } = require('./profile')
const credits = require('./credits')
const notifications = require('./notifications')
const blur = require('./blur')
const fusion = require('./fusion')
const gifts = require('./gifts')

// 深度档案字段：付费解锁可看基础清晰资料；深度档案由礼物递进权益逐级开放（运营/红娘始终可见）
const DEEP_FIELDS = ['most_highlight', 'most_embarrassing', 'values_tags', 'lifestyle_tags',
  'partner_expect', 'marriage_view', 'family_bg', 'future_plan']

function splitProfile(full, deepUnlocked) {
  if (!full) return { profile: full, deep_profile: null }
  const profile = Object.assign({}, full)
  const deep = {}
  for (const k of DEEP_FIELDS) {
    if (profile[k] !== undefined) {
      deep[k] = profile[k]
      delete profile[k]
    }
  }
  return { profile, deep_profile: deepUnlocked ? deep : null }
}

function canViewFullInfo(viewer, targetId) {
  if (!viewer) return false
  if (viewer.id === targetId) return true
  if (viewer.role === 'matchmaker' || viewer.is_admin) return true
  // 仅有效约见中的「被约方」可免费查看「约方」资料；已拒绝/超时/关闭的旧记录不授予查看权
  if (get("SELECT 1 FROM direct_dates WHERE from_user=? AND to_user=? AND status IN ('pending','locked','completed','disputed')",
    [targetId, viewer.id])) return true
  // 订阅用户同样按次消耗礼遇值查看资料，订阅赠送礼遇值但不免除查看消耗
  return !!get('SELECT 1 FROM view_unlocks WHERE viewer_id=? AND target_id=?', [viewer.id, targetId])
}

// 脱敏摘要：未解锁仅展示基础条件 + 认证勋章；头像/相册只给服务端模糊图地址，原图 URL 绝不下发
function briefProfile(targetId, viewerId) {
  const u = get('SELECT id,nickname,avatar FROM users WHERE id=? AND status=?', [targetId, 'active'])
  if (!u) return null
  const p = get('SELECT gender,birth_year,height,city,education,occupation,marital,photos FROM profiles WHERE user_id=?', [targetId])
  const rawPhotos = p ? p.photos : []
  const photos = Array.isArray(rawPhotos) ? rawPhotos : jsonParse(rawPhotos, [])
  return {
    user_id: u.id, nickname: u.nickname,
    avatar: u.avatar ? blur.blurUrl(u.avatar, { size: 160, blur: 14 }) : '',
    gender: p ? p.gender : 0, age: p && p.birth_year ? new Date().getFullYear() - p.birth_year : null,
    city: p ? p.city : '', height: p ? p.height : null,
    education: p ? p.education : '', occupation: p ? p.occupation : '', marital: p ? p.marital : '',
    badges: badgesOf(targetId),
    photo_count: photos.length,
    photos: photos.slice(0, 3).map(src => blur.blurUrl(src, { size: 240, blur: 14 })),
    locked: true
  }
}

function viewProfile(viewer, targetId) {
  const target = get('SELECT id,role,status FROM users WHERE id=?', [targetId])
  if (!target || target.status !== 'active') throw Object.assign(new Error('用户不存在'), { status: 404 })
  const gift_catalog = gifts.enabled() ? gifts.activeCatalog() : []
  // 游客统一走脱敏摘要：不计算融合度、不下发原图与联系方式，登录引导由前端弹层承接
  if (!viewer || !viewer.id) {
    return {
      locked: true, guest: true, brief: briefProfile(targetId, null),
      gift_catalog, gift_progress: null, deep_profile: null, can_request_date: false,
      fusion: null, vip_active: false, view_cost: credits.viewCost(), credit_balance: 0,
      tip: '登录后开通会员并消耗礼遇值可查看清晰照片与资料（不含联系方式）'
    }
  }
  const gift_progress = gifts.progressOf(viewer.id, targetId)
  const gift_eligible = gifts.checkEligibility(viewer, targetId)
  if (!canViewFullInfo(viewer, targetId)) {
    const vipActive = isVipActive(viewer)
    return {
      locked: true, brief: briefProfile(targetId, viewer.id),
      gift_catalog, gift_progress, deep_profile: null, can_request_date: false, gift_eligible,
      fusion: fusion.brief(viewer.id, targetId),
      vip_active: vipActive, view_cost: credits.viewCost(), credit_balance: credits.balanceOf(viewer.id),
      tip: vipActive ? '消耗礼遇值后可查看清晰照片与资料（不含联系方式）' : '开通会员后可用礼遇值查看清晰照片与资料（不含联系方式）'
    }
  }
  const full = publicProfile(targetId, viewer.id)
  if (full) full.locked = false
  const privileged = viewer.id === targetId || viewer.role === 'matchmaker' || viewer.is_admin ||
    gift_progress.privileges.includes('deep_profile')
  const split = splitProfile(full, privileged)
  return {
    locked: false, profile: split.profile, deep_profile: split.deep_profile,
    brief: briefProfile(targetId, viewer.id), gift_catalog, gift_progress, gift_eligible,
    can_request_date: gift_progress.privileges.includes('date_request')
  }
}

// 消耗礼遇值解锁查看一位相亲者资料（不含联系信息）：须有效订阅 + 礼遇值充足；已解锁幂等不重复扣
function unlockWithCredits(viewer, targetId) {
  if (!targetId || targetId === viewer.id) throw Object.assign(new Error('解锁对象无效'), { status: 400 })
  const target = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [targetId])
  if (!target) throw Object.assign(new Error('用户不存在'), { status: 404 })
  const cost = credits.viewCost()
  if (canViewFullInfo(viewer, targetId)) {
    return { unlocked: true, already: true, cost: 0, balance: credits.balanceOf(viewer.id) }
  }
  const me = get('SELECT * FROM users WHERE id=?', [viewer.id])
  if (!isVipActive(me)) {
    throw Object.assign(new Error('请先开通会员，会员有效期内可用礼遇值查看对方资料'), { status: 403, code: 'MEMBERSHIP_REQUIRED' })
  }
  let balance = 0
  tx(() => {
    if (get('SELECT 1 FROM view_unlocks WHERE viewer_id=? AND target_id=?', [viewer.id, targetId])) return
    balance = credits.change(viewer.id, -cost, '查看相亲者资料', targetId)
    run('INSERT OR IGNORE INTO view_unlocks(id,viewer_id,target_id,order_id,created_at) VALUES(?,?,?,?,?)',
      [uid('vu_'), viewer.id, targetId, '', now()])
  })
  return { unlocked: true, already: false, cost, balance: balance || credits.balanceOf(viewer.id) }
}

function myUnlocks(userId) {
  return all('SELECT target_id, created_at FROM view_unlocks WHERE viewer_id=? ORDER BY created_at DESC LIMIT 100', [userId])
    .map(r => Object.assign({}, r, { user: publicProfile(r.target_id, userId) }))
}

function agentOf(userId) {
  const u = get('SELECT agent_matchmaker_id FROM users WHERE id=?', [userId])
  return u ? u.agent_matchmaker_id : null
}

function agentName(agentId) {
  if (!agentId) return ''
  const a = get('SELECT nickname FROM users WHERE id=?', [agentId])
  return a ? a.nickname : ''
}

// 中意：须先付费解锁查看对方资料；中意后交由双方归属红娘组织面约见
function expressInterest(fromUser, { to_user, note }) {
  if (!to_user || to_user === fromUser.id) throw Object.assign(new Error('中意对象无效'), { status: 400 })
  const target = get('SELECT id,role,status FROM users WHERE id=?', [to_user])
  if (!target || target.status !== 'active' || target.role !== 'seeker') throw Object.assign(new Error('只能中意已注册的相亲者'), { status: 400 })
  if (!canViewFullInfo(fromUser, to_user)) {
    throw Object.assign(new Error('请先消耗礼遇值查看对方资料'), { status: 403, code: 'VIEW_LOCKED' })
  }
  const dup = get('SELECT * FROM interests WHERE from_user=? AND to_user=?', [fromUser.id, to_user])
  if (dup && dup.status !== 'declined') throw Object.assign(new Error('已表达中意，等待红娘安排'), { status: 409 })
  const id = dup ? dup.id : uid('it_')
  const ts = now()
  tx(() => {
    if (dup) {
      run('UPDATE interests SET status=?, note=?, updated_at=? WHERE id=?', ['pending', String(note || '').slice(0, 300), ts, id])
    } else {
      run('INSERT INTO interests(id,from_user,to_user,status,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
        [id, fromUser.id, to_user, 'pending', String(note || '').slice(0, 300), ts, ts])
    }
  })
  const result = Object.assign(get('SELECT * FROM interests WHERE id=?', [id]), {
    matchmaker_a: agentOf(fromUser.id), matchmaker_b: agentOf(to_user)
  })
  notifications.pushMany([to_user, result.matchmaker_a, result.matchmaker_b], {
    type: 'interest_received', title: '收到中意',
    body: '有相亲者表达了中意，可由归属红娘组织面约见',
    link: '/arrangements', ref_id: id
  })
  return result
}

function myInterests(userId) {
  return all('SELECT * FROM interests WHERE from_user=? OR to_user=? ORDER BY created_at DESC LIMIT 50', [userId, userId])
    .map(i => Object.assign({}, i, {
      peer: publicProfile(i.from_user === userId ? i.to_user : i.from_user, userId),
      matchmaker_a: agentOf(i.from_user), matchmaker_b: agentOf(i.to_user),
      matchmaker_a_name: agentName(agentOf(i.from_user)), matchmaker_b_name: agentName(agentOf(i.to_user))
    }))
}

function matchmakerInterests(matchmakerId) {
  return all(`SELECT i.* FROM interests i
              JOIN users ua ON ua.id=i.from_user JOIN users ub ON ub.id=i.to_user
              WHERE ua.agent_matchmaker_id=? OR ub.agent_matchmaker_id=?
              ORDER BY i.created_at DESC LIMIT 100`, [matchmakerId, matchmakerId])
    .map(i => Object.assign({}, i, {
      from_user_info: publicProfile(i.from_user, matchmakerId),
      to_user_info: publicProfile(i.to_user, matchmakerId),
      matchmaker_a: agentOf(i.from_user), matchmaker_b: agentOf(i.to_user),
      matchmaker_a_name: agentName(agentOf(i.from_user)), matchmaker_b_name: agentName(agentOf(i.to_user))
    }))
}

// 发起面约见：自动识别双方归属红娘，可能同一红娘，也可能两位红娘协作
function createArrangement(matchmakerId, { interest_id, meeting_at = '', meeting_place = '', note = '' } = {}) {
  const it = get('SELECT * FROM interests WHERE id=?', [interest_id])
  if (!it) throw Object.assign(new Error('中意记录不存在'), { status: 404 })
  const ma = agentOf(it.from_user), mb = agentOf(it.to_user)
  if (!ma && !mb) throw Object.assign(new Error('双方尚未归属红娘'), { status: 400 })
  if (matchmakerId !== ma && matchmakerId !== mb && !get('SELECT is_admin FROM users WHERE id=?', [matchmakerId])?.is_admin) {
    throw Object.assign(new Error('只有双方归属红娘可发起约见'), { status: 403 })
  }
  const sameAgent = ma && ma === mb
  const aConfirmed = (matchmakerId === ma || sameAgent) ? 'confirmed' : 'pending'
  const bConfirmed = (matchmakerId === mb || sameAgent) ? 'confirmed' : 'pending'
  const status = (aConfirmed === 'confirmed' && bConfirmed === 'confirmed') ? 'confirmed' : 'pending'
  const id = uid('ar_'), ts = now()
  tx(() => {
    run(`INSERT INTO date_arrangements(id,interest_id,user_a,user_b,matchmaker_a,matchmaker_b,status,ma_status,mb_status,meeting_at,meeting_place,note,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, it.id, it.from_user, it.to_user, ma || '', mb || '', status, aConfirmed, bConfirmed,
        String(meeting_at).slice(0, 60), String(meeting_place).slice(0, 200), String(note).slice(0, 300), ts, ts])
    run("UPDATE interests SET status='arranging', updated_at=? WHERE id=?", [ts, it.id])
  })
  return decorateArrangement(get('SELECT * FROM date_arrangements WHERE id=?', [id]))
}

function confirmArrangement(matchmakerId, id, decision = 'confirmed') {
  if (!['confirmed', 'declined'].includes(decision)) throw Object.assign(new Error('操作无效'), { status: 400 })
  const a = get('SELECT * FROM date_arrangements WHERE id=?', [id])
  if (!a) throw Object.assign(new Error('约见不存在'), { status: 404 })
  if (matchmakerId !== a.matchmaker_a && matchmakerId !== a.matchmaker_b) throw Object.assign(new Error('无权处理该约见'), { status: 403 })
  const maStatus = matchmakerId === a.matchmaker_a ? decision : a.ma_status
  const mbStatus = matchmakerId === a.matchmaker_b ? decision : a.mb_status
  let status = a.status
  if (decision === 'declined' || maStatus === 'declined' || mbStatus === 'declined') status = 'cancelled'
  else if (maStatus === 'confirmed' && mbStatus === 'confirmed') status = 'confirmed'
  run('UPDATE date_arrangements SET ma_status=?, mb_status=?, status=?, updated_at=? WHERE id=?',
    [maStatus, mbStatus, status, now(), id])
  if (status === 'cancelled') run("UPDATE interests SET status='declined', updated_at=? WHERE id=?", [now(), a.interest_id])
  if (status === 'confirmed' && a.status !== 'confirmed') {
    notifications.pushMany([a.user_a, a.user_b, a.matchmaker_a, a.matchmaker_b], {
      type: 'arrangement_confirmed', title: '红娘面约见已确认',
      body: '双方归属红娘已确认，等待排定时间地点',
      link: '/arrangements', ref_id: id
    })
  }
  return decorateArrangement(get('SELECT * FROM date_arrangements WHERE id=?', [id]))
}

function scheduleArrangement(matchmakerId, id, { meeting_at, meeting_place }) {
  const a = get('SELECT * FROM date_arrangements WHERE id=?', [id])
  if (!a) throw Object.assign(new Error('约见不存在'), { status: 404 })
  if (matchmakerId !== a.matchmaker_a && matchmakerId !== a.matchmaker_b) throw Object.assign(new Error('无权安排该约见'), { status: 403 })
  if (a.status !== 'confirmed' && a.status !== 'scheduled') throw Object.assign(new Error('需双方红娘确认后再排定时间地点'), { status: 409 })
  run("UPDATE date_arrangements SET status='scheduled', meeting_at=?, meeting_place=?, updated_at=? WHERE id=?",
    [String(meeting_at || '').slice(0, 60), String(meeting_place || '').slice(0, 200), now(), id])
  notifications.pushMany([a.user_a, a.user_b], {
    type: 'arrangement_scheduled', title: '红娘面约见已排期',
    body: [meeting_at, meeting_place].filter(Boolean).join(' · ') || '红娘已排定面约见时间地点',
    link: '/arrangements', ref_id: id
  })
  return decorateArrangement(get('SELECT * FROM date_arrangements WHERE id=?', [id]))
}

function finishArrangement(matchmakerId, id, { feedback = '' } = {}) {
  const a = get('SELECT * FROM date_arrangements WHERE id=?', [id])
  if (!a) throw Object.assign(new Error('约见不存在'), { status: 404 })
  if (matchmakerId !== a.matchmaker_a && matchmakerId !== a.matchmaker_b) throw Object.assign(new Error('无权记录反馈'), { status: 403 })
  const field = matchmakerId === a.matchmaker_a ? 'feedback_a' : 'feedback_b'
  tx(() => {
    run(`UPDATE date_arrangements SET ${field}=?, status='met', updated_at=? WHERE id=?`, [String(feedback).slice(0, 500), now(), id])
    run("UPDATE interests SET status='met', updated_at=? WHERE id=?", [now(), a.interest_id])
    run("UPDATE crm_profiles SET stage='met', updated_at=? WHERE user_id=? OR user_id=?", [now(), a.user_a, a.user_b])
  })
  return decorateArrangement(get('SELECT * FROM date_arrangements WHERE id=?', [id]))
}

function decorateArrangement(a) {
  if (!a) return null
  return Object.assign({}, a, {
    user_a_info: publicProfile(a.user_a, null),
    user_b_info: publicProfile(a.user_b, null),
    matchmaker_a_name: agentName(a.matchmaker_a),
    matchmaker_b_name: agentName(a.matchmaker_b),
    two_matchmakers: !!(a.matchmaker_a && a.matchmaker_b && a.matchmaker_a !== a.matchmaker_b)
  })
}

function matchmakerArrangements(matchmakerId) {
  return all('SELECT * FROM date_arrangements WHERE matchmaker_a=? OR matchmaker_b=? ORDER BY created_at DESC LIMIT 100',
    [matchmakerId, matchmakerId]).map(decorateArrangement)
}

function myArrangements(userId) {
  return all('SELECT * FROM date_arrangements WHERE user_a=? OR user_b=? ORDER BY created_at DESC LIMIT 50',
    [userId, userId]).map(decorateArrangement)
}

module.exports = {
  canViewFullInfo, briefProfile, viewProfile, unlockWithCredits, myUnlocks, expressInterest, myInterests, matchmakerInterests,
  createArrangement, confirmArrangement, scheduleArrangement, finishArrangement,
  matchmakerArrangements, myArrangements
}
