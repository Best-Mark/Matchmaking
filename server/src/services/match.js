'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, jsonParse, safeArray } = require('../utils/helpers')
const { publicProfile } = require('./profile')
const settings = require('./settings')
const fusion = require('./fusion')
const notifications = require('./notifications')

const STAGES = ['registered', 'active', 'paid', 'matched', 'met', 'deal', 'lost']
const STAGE_LABELS = {
  registered: '注册', active: '活跃', paid: '付费', matched: '已匹配', met: '已见面', deal: '成交', lost: '流失'
}

function ensureCrm(userId) {
  run('INSERT OR IGNORE INTO crm_profiles(user_id,stage,internal_tags,note,updated_at) VALUES(?,?,?,?,?)',
    [userId, 'registered', '[]', '', now()])
}

// 数据归属隔离：红娘仅可操作名下相亲者（归属红娘/CRM 负责人），平台管理员可全站管理
function scopeOf(operator, aliasU = 'u', aliasC = 'c') {
  if (operator && operator.is_admin) return { sql: '', params: [] }
  const id = (operator && operator.id) || ''
  return {
    sql: ` AND (${aliasU}.agent_matchmaker_id=? OR ${aliasC}.matchmaker_id=?)`,
    params: [id, id]
  }
}

function assertOwner(operator, userId) {
  if (operator && operator.is_admin) return
  const u = get('SELECT id,agent_matchmaker_id FROM users WHERE id=?', [userId])
  const c = get('SELECT matchmaker_id FROM crm_profiles WHERE user_id=?', [userId])
  if (!u || (u.agent_matchmaker_id !== operator.id && (!c || c.matchmaker_id !== operator.id))) {
    throw Object.assign(new Error('无权操作非名下相亲者'), { status: 403 })
  }
}

// 跟进提醒口径：预约时间已到 / 超阈值天数未留跟进小计（0=不按闲置提醒）
function dueClause(operator, due) {
  const days = settings.num('crm_followup_overdue_days', 3)
  const cutoff = new Date(Date.now() - days * 86400000).toISOString()
  const endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999)
  const scope = scopeOf(operator)
  if (due === 'today') {
    return {
      sql: scope.sql + (days > 0
        ? " AND (c.next_followup_at<>'' AND c.next_followup_at<=? OR (c.next_followup_at='' AND COALESCE(NULLIF(c.last_followup_at,''),u.created_at)<=?))"
        : " AND c.next_followup_at<>'' AND c.next_followup_at<=?"),
      params: scope.params.concat(days > 0 ? [endOfToday.toISOString(), cutoff] : [endOfToday.toISOString()])
    }
  }
  if (due === 'overdue') return { sql: scope.sql + " AND c.next_followup_at<>'' AND c.next_followup_at<?", params: scope.params.concat([now()]) }
  if (due === 'idle' && days > 0) {
    return { sql: scope.sql + " AND COALESCE(NULLIF(c.last_followup_at,''),u.created_at)<?", params: scope.params.concat([cutoff]) }
  }
  return scope
}

function crmList({ stage, keyword, due, page = 1, size = 20 } = {}, operator) {
  let sql = 'SELECT c.*, u.nickname, u.phone, u.vip_level, u.created_at AS reg_at FROM crm_profiles c JOIN users u ON u.id=c.user_id WHERE 1=1'
  const cond = dueClause(operator, due)
  sql += cond.sql
  const params = cond.params.slice()
  if (stage && STAGES.includes(stage)) { sql += ' AND c.stage=?'; params.push(stage) }
  if (keyword) { sql += ' AND (u.nickname LIKE ? OR u.phone LIKE ? OR c.internal_tags LIKE ?)'; const k = '%' + keyword + '%'; params.push(k, k, k) }
  sql += " ORDER BY CASE WHEN c.next_followup_at<>'' THEN 0 ELSE 1 END, c.next_followup_at ASC, c.updated_at DESC LIMIT ? OFFSET ?"
  params.push(Math.min(100, Math.max(1, Number(size) || 20)), Math.max(0, (Number(page) - 1) * Math.min(100, Math.max(1, Number(size) || 20))))
  const rows = all(sql, params)
  return rows.map(r => Object.assign({}, r, {
    internal_tags: jsonParse(r.internal_tags, []), stage_label: STAGE_LABELS[r.stage] || r.stage,
    profile: publicProfile(r.user_id, null),
    followups: all('SELECT id,summary,next_at,created_at FROM crm_followups WHERE user_id=? ORDER BY created_at DESC LIMIT 6', [r.user_id])
  }))
}

function pendingFollowups(operator) {
  const cond = dueClause(operator, 'today')
  return get('SELECT COUNT(*) AS n FROM crm_profiles c JOIN users u ON u.id=c.user_id WHERE 1=1' + cond.sql, cond.params).n
}

// 每次跟进留小计与下次跟进时间：过程可交接、可筛选，避免只靠红娘记忆
function addFollowup(userId, { summary = '', next_at = '' }, operator) {
  assertOwner(operator, userId)
  const text = String(summary || '').trim().slice(0, 300)
  if (text.length < 2) throw Object.assign(new Error('请填写至少 2 个字的跟进小计'), { status: 400 })
  const next = String(next_at || '').trim().slice(0, 30)
  const ts = now(), id = uid('fu_')
  ensureCrm(userId)
  tx(() => {
    run('INSERT INTO crm_followups(id,user_id,matchmaker_id,summary,next_at,created_at) VALUES(?,?,?,?,?,?)',
      [id, userId, operator.id, text, next, ts])
    run('UPDATE crm_profiles SET last_followup_at=?, next_followup_at=?, updated_at=? WHERE user_id=?', [ts, next, ts, userId])
  })
  return get('SELECT * FROM crm_followups WHERE id=?', [id])
}

function updateCrm(userId, { stage, internal_tags, note, matchmaker_id, next_followup_at }, operator) {
  assertOwner(operator, userId)
  if (matchmaker_id !== undefined && !operator.is_admin && matchmaker_id !== operator.id) {
    throw Object.assign(new Error('无权将相亲者转派给其他红娘'), { status: 403 })
  }
  ensureCrm(userId)
  if (stage && !STAGES.includes(stage)) throw Object.assign(new Error('生命周期状态无效'), { status: 400 })
  const sets = [], params = []
  if (stage !== undefined) { sets.push('stage=?'); params.push(stage) }
  if (internal_tags !== undefined) { sets.push('internal_tags=?'); params.push(JSON.stringify(safeArray(internal_tags, 20, 30))) }
  if (note !== undefined) { sets.push('note=?'); params.push(String(note).slice(0, 1000)) }
  if (matchmaker_id !== undefined) { sets.push('matchmaker_id=?'); params.push(matchmaker_id) }
  if (next_followup_at !== undefined) { sets.push('next_followup_at=?'); params.push(String(next_followup_at || '').trim().slice(0, 30)) }
  sets.push('updated_at=?'); params.push(now(), userId)
  run('UPDATE crm_profiles SET ' + sets.join(',') + ' WHERE user_id=?', params)
  return get('SELECT * FROM crm_profiles WHERE user_id=?', [userId])
}

function recommendCandidates(matchmakerId, { city, gender, min_age, max_age, education, stage, for_user, limit = 30 } = {}) {
  const operator = get('SELECT id,is_admin FROM users WHERE id=?', [matchmakerId]) || { id: matchmakerId }
  const year = new Date().getFullYear()
  let sql = `SELECT p.user_id, p.gender, p.birth_year, p.city, p.education, p.occupation, p.income, p.about,
             p.completeness, c.stage, c.internal_tags, u.vip_level, u.nickname
             FROM profiles p JOIN users u ON u.id=p.user_id
             LEFT JOIN crm_profiles c ON c.user_id=p.user_id WHERE u.status='active'`
  const scope = scopeOf(operator)
  sql += scope.sql
  const params = scope.params.slice()
  if (city) { sql += ' AND p.city=?'; params.push(city) }
  if (gender) { sql += ' AND p.gender=?'; params.push(Number(gender)) }
  if (education) { sql += ' AND p.education=?'; params.push(education) }
  if (stage) { sql += ' AND c.stage=?'; params.push(stage) }
  sql += ' ORDER BY u.vip_level DESC, p.completeness DESC LIMIT 200'
  const ref = for_user ? get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [for_user]) : null
  const items = all(sql, params).map(r => {
    const age = r.birth_year ? year - r.birth_year : null
    if (min_age && (age == null || age < Number(min_age))) return null
    if (max_age && (age == null || age > Number(max_age))) return null
    if (ref && r.user_id === ref.id) return null
    return Object.assign(r, { age, internal_tags: jsonParse(r.internal_tags, []), fusion: ref ? fusion.full(ref.id, r.user_id) : null })
  }).filter(Boolean)
  if (ref) items.sort((a, b) => b.fusion.score - a.fusion.score || (b.completeness || 0) - (a.completeness || 0))
  return items.slice(0, Math.min(100, Math.max(1, Number(limit) || 30)))
}

// 红娘精确融合度明细：两位相亲者之间计算，含逐项得分与共同标签
function fusionDetail(userA, userB, operator) {
  assertOwner(operator, userA)
  assertOwner(operator, userB)
  const a = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [userA])
  const b = get("SELECT id FROM users WHERE id=? AND role='seeker' AND status='active'", [userB])
  if (!a || !b || a.id === b.id) throw Object.assign(new Error('请选择两位不同的有效相亲者'), { status: 400 })
  return Object.assign({ user_a: a.id, user_b: b.id }, fusion.full(a.id, b.id))
}

function createIntro(matchmakerId, { user_a, user_b, card_text }) {
  if (!user_a || !user_b || user_a === user_b) throw Object.assign(new Error('牵线对象无效'), { status: 400 })
  if (!get('SELECT 1 FROM users WHERE id=?', [user_a]) || !get('SELECT 1 FROM users WHERE id=?', [user_b])) {
    throw Object.assign(new Error('用户不存在'), { status: 404 })
  }
  const id = uid('i_'), ts = now()
  tx(() => {
    run('INSERT INTO matchmaker_intros(id,matchmaker_id,user_a,user_b,status,card_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      [id, matchmakerId, user_a, user_b, 'sent', String(card_text || '红娘觉得你们很契合，先互相认识一下吧').slice(0, 300), ts, ts])
    updateCrm(user_a, { stage: 'matched', matchmaker_id: matchmakerId })
    updateCrm(user_b, { stage: 'matched', matchmaker_id: matchmakerId })
  })
  return get('SELECT * FROM matchmaker_intros WHERE id=?', [id])
}

function respondIntro(userId, id, decision) {
  if (!['accepted', 'declined'].includes(decision)) throw Object.assign(new Error('操作无效'), { status: 400 })
  const intro = get('SELECT * FROM matchmaker_intros WHERE id=?', [id])
  if (!intro || (intro.user_a !== userId && intro.user_b !== userId)) throw Object.assign(new Error('牵线不存在'), { status: 404 })
  // 状态机：双方均 accepted 即建三方群（群号占位）
  const old = get('SELECT * FROM matchmaker_intros WHERE id=?', [id])
  const aYes = decision === 'accepted' && intro.user_a === userId ? 1 : (old.a_yes || 0)
  const bYes = decision === 'accepted' && intro.user_b === userId ? 1 : (old.b_yes || 0)
  const both = aYes && bYes
  tx(() => {
    run('UPDATE matchmaker_intros SET a_yes=?, b_yes=?, status=?, group_id=?, updated_at=? WHERE id=?',
      [aYes, bYes, decision === 'declined' ? 'declined' : (both ? 'grouped' : 'sent'), both ? ('GRP_' + id) : '', now(), id])
    if (both) {
      const { ensureConversation } = require('./interaction')
      ensureConversation(intro.user_a, intro.user_b)
      updateCrm(intro.user_a, { stage: 'met' })
      updateCrm(intro.user_b, { stage: 'met' })
    }
  })
  return get('SELECT * FROM matchmaker_intros WHERE id=?', [id])
}

function myIntros(userId) {
  return all('SELECT * FROM matchmaker_intros WHERE user_a=? OR user_b=? ORDER BY created_at DESC LIMIT 30', [userId, userId])
    .map(i => Object.assign({}, i, {
      peer: publicProfile(i.user_a === userId ? i.user_b : i.user_a, userId)
    }))
}

function allIntros() {
  return all('SELECT * FROM matchmaker_intros ORDER BY created_at DESC LIMIT 50')
}

function pendingVerifications(operator) {
  let sql = `SELECT v.id,v.user_id,v.type,v.status,v.real_name,v.id_no_mask,v.material_url,v.provider,v.provider_result,v.review_note,v.ocr_engine,v.ocr_status,v.created_at
             FROM verifications v JOIN users u ON u.id=v.user_id
             LEFT JOIN crm_profiles c ON c.user_id=v.user_id
             WHERE v.status='pending'`
  const scope = scopeOf(operator, 'u', 'c')
  sql += scope.sql + ' ORDER BY v.created_at ASC LIMIT 100'
  return all(sql, scope.params).map(v => Object.assign({}, v, { user: publicProfile(v.user_id, null) }))
}

// ===== 线下活动闭环：报名 → 现场签到 → 心动互选 → 红娘建联回访 =====
function mutualPairs(activityId, onlyPending = false) {
  const sql = `SELECT s1.activity_id, s1.user_id AS user_a, s2.user_id AS user_b,
               s1.heart_at AS heart_a_at, s2.heart_at AS heart_b_at, s1.followed_up AS followed_up, a.title AS activity_title
               FROM activity_signups s1
               JOIN activity_signups s2 ON s2.activity_id=s1.activity_id AND s2.user_id=s1.heart_user_id
               JOIN activities a ON a.id=s1.activity_id
               WHERE s1.activity_id=? AND s1.heart_user_id<>'' AND s2.heart_user_id=s1.user_id
                 AND s1.user_id<s2.user_id AND s1.checked_in=1 AND s2.checked_in=1
                 ${onlyPending ? 'AND s1.followed_up=0 AND s2.followed_up=0' : ''}
               ORDER BY s1.heart_at DESC LIMIT 100`
  return all(sql, [activityId])
}
function isOwnedBy(operator, userId) {
  if (operator.is_admin) return true
  return !!get(`SELECT 1 FROM users u LEFT JOIN crm_profiles c ON c.user_id=u.id
    WHERE u.id=? AND (u.agent_matchmaker_id=? OR c.matchmaker_id=?)`, [userId, operator.id, operator.id])
}

function listActivities(viewerId = '') {
  return all('SELECT * FROM activities ORDER BY start_at ASC LIMIT 50').map(a => {
    const signup = viewerId ? get('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=?', [a.id, viewerId]) : null
    return Object.assign({}, a, {
      signed: !!signup, checked_in: !!(signup && signup.checked_in),
      heart_user_id: (signup && signup.heart_user_id) || '',
      signup_count: get('SELECT COUNT(*) AS n FROM activity_signups WHERE activity_id=?', [a.id]).n,
      checkin_count: get('SELECT COUNT(*) AS n FROM activity_signups WHERE activity_id=? AND checked_in=1', [a.id]).n,
      mutual_count: mutualPairs(a.id).length
    })
  })
}
function createActivity({ title, city, address, start_at, capacity, fee_cents }) {
  if (!title) throw Object.assign(new Error('活动标题必填'), { status: 400 })
  const id = uid('a_')
  run('INSERT INTO activities(id,title,city,address,start_at,capacity,fee_cents,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    [id, String(title).slice(0, 100), String(city || '').slice(0, 40), String(address || '').slice(0, 200),
      String(start_at || ''), Math.max(1, Number(capacity) || settings.num('activity_default_capacity', 20)), Math.max(0, Number(fee_cents) || 0), 'open', now()])
  return get('SELECT * FROM activities WHERE id=?', [id])
}
function signupActivity(userId, activityId) {
  require('./verify-expiry').assertRealnameUsable(userId, '报名线下活动')
  const a = get('SELECT * FROM activities WHERE id=?', [activityId])
  if (!a) throw Object.assign(new Error('活动不存在'), { status: 404 })
  const n = get('SELECT COUNT(*) AS n FROM activity_signups WHERE activity_id=?', [activityId]).n
  if (n >= a.capacity) throw Object.assign(new Error('活动名额已满'), { status: 409 })
  run('INSERT OR IGNORE INTO activity_signups(activity_id,user_id,status,created_at) VALUES(?,?,?,?)', [activityId, userId, 'signed', now()])
  return { ok: true }
}
function activityDetail(activityId, viewerId = '') {
  const a = get('SELECT * FROM activities WHERE id=?', [activityId])
  if (!a) throw Object.assign(new Error('活动不存在'), { status: 404 })
  const signups = all(`SELECT s.*, u.nickname, u.avatar, p.gender, p.birth_year, p.city, p.education
    FROM activity_signups s JOIN users u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=s.user_id
    WHERE s.activity_id=? ORDER BY s.checked_in DESC, s.created_at ASC`, [activityId]).map(s => ({
      user_id: s.user_id, nickname: s.nickname, avatar: s.avatar, gender: s.gender,
      age: s.birth_year ? new Date().getFullYear() - s.birth_year : null, city: s.city, education: s.education,
      checked_in: !!s.checked_in, heart_user_id: s.heart_user_id, followed_up: !!s.followed_up
    }))
  const mutual = mutualPairs(activityId).map(m => Object.assign({}, m, { followed_up: !!m.followed_up,
    user_a_name: (get('SELECT nickname FROM users WHERE id=?', [m.user_a]) || {}).nickname || '',
    user_b_name: (get('SELECT nickname FROM users WHERE id=?', [m.user_b]) || {}).nickname || ''
  }))
  return {
    activity: Object.assign({}, a, { signup_count: signups.length, checkin_count: signups.filter(s => s.checked_in).length, mutual_count: mutual.length }),
    signups, mutual,
    my_signup: signups.find(s => s.user_id === viewerId) || null
  }
}
function checkinActivity(userId, activityId, { heart_user_id = '' } = {}) {
  const signup = get('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=?', [activityId, userId])
  if (!signup) throw Object.assign(new Error('请先报名该活动'), { status: 403 })
  const ts = now()
  if (heart_user_id && heart_user_id !== userId) {
    const target = get('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=? AND checked_in=1', [activityId, heart_user_id])
    if (!target) throw Object.assign(new Error('心动对象须为已签到的现场嘉宾'), { status: 400 })
    run('UPDATE activity_signups SET checked_in=1, checked_in_at=?, heart_user_id=?, heart_at=? WHERE activity_id=? AND user_id=?',
      [ts, heart_user_id, ts, activityId, userId])
  } else {
    run('UPDATE activity_signups SET checked_in=1, checked_in_at=? WHERE activity_id=? AND user_id=?', [ts, activityId, userId])
  }
  return activityDetail(activityId, userId)
}
function heartActivity(userId, activityId, { target_id } = {}) {
  const signup = get('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=?', [activityId, userId])
  if (!signup || !signup.checked_in) throw Object.assign(new Error('现场签到后才可填写心动意向'), { status: 403 })
  if (!target_id || target_id === userId) throw Object.assign(new Error('心动对象无效'), { status: 400 })
  const target = get('SELECT * FROM activity_signups WHERE activity_id=? AND user_id=? AND checked_in=1', [activityId, target_id])
  if (!target) throw Object.assign(new Error('心动对象须为已签到的现场嘉宾'), { status: 400 })
  run('UPDATE activity_signups SET heart_user_id=?, heart_at=? WHERE activity_id=? AND user_id=?', [target_id, now(), activityId, userId])
  return activityDetail(activityId, userId)
}
// 互选成功后由红娘建中意单并标记回访，直接衔接现有约见链路；不产生额外资金
function followupMutual(operator, activityId, { user_a, user_b }) {
  const pair = mutualPairs(activityId, true).find(m =>
    (m.user_a === user_a && m.user_b === user_b) || (m.user_a === user_b && m.user_b === user_a))
  if (!pair) throw Object.assign(new Error('互选记录不存在或已回访'), { status: 404 })
  if (!isOwnedBy(operator, user_a) && !isOwnedBy(operator, user_b)) throw Object.assign(new Error('无权跟进该互选嘉宾'), { status: 403 })
  const ts = now()
  tx(() => {
    const dup = get('SELECT * FROM interests WHERE from_user=? AND to_user=?', [user_a, user_b])
    if (!dup) run("INSERT INTO interests(id,from_user,to_user,status,note,created_at,updated_at) VALUES(?,?,?,'pending','线下活动心动互选',?,?)",
      [uid('it_'), user_a, user_b, ts, ts])
    else if (dup.status === 'declined') run("UPDATE interests SET status='pending', updated_at=? WHERE id=?", [ts, dup.id])
    run('UPDATE activity_signups SET followed_up=1, followed_up_at=? WHERE activity_id=? AND user_id IN (?,?)', [ts, activityId, user_a, user_b])
  })
  notifications.pushMany([user_a, user_b], {
    type: 'activity_mutual', title: '线下活动心动互选成功',
    body: '双方互选成功，已为中意建立联系，红娘将协助组织面约见', link: '/arrangements', ref_id: activityId
  })
  require('./rankings').syncQuiet()
  return activityDetail(activityId, operator.id)
}
function pendingActivityFollowups(operator) {
  const hours = settings.num('activity_followup_hours', 48)
  const dueTs = hours > 0 ? new Date(Date.now() - hours * 3600000).toISOString() : '9999-12-31T00:00:00.000Z'
  return all(`SELECT s1.activity_id, s1.user_id AS user_a, s2.user_id AS user_b, a.title, a.start_at
    FROM activity_signups s1
    JOIN activity_signups s2 ON s2.activity_id=s1.activity_id AND s2.user_id=s1.heart_user_id
    JOIN activities a ON a.id=s1.activity_id
    WHERE s1.heart_user_id<>'' AND s2.heart_user_id=s1.user_id AND s1.user_id<s2.user_id
      AND s1.checked_in=1 AND s2.checked_in=1 AND s1.followed_up=0 AND s2.followed_up=0
      AND a.start_at<>'' AND a.start_at<=?
    ORDER BY s1.heart_at DESC LIMIT 100`, [dueTs])
    .filter(m => isOwnedBy(operator, m.user_a) || isOwnedBy(operator, m.user_b))
}

module.exports = {
  STAGES, STAGE_LABELS, ensureCrm, crmList, pendingFollowups, addFollowup, updateCrm, recommendCandidates, fusionDetail,
  createIntro, respondIntro, myIntros, allIntros, pendingVerifications,
  listActivities, activityDetail, createActivity, signupActivity, checkinActivity, heartActivity, followupMutual, pendingActivityFollowups
}
