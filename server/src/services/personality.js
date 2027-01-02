'use strict'
// 性格测试唯一真相源：多主题题库轮换上线 + 用户结果留档 + 双方对照与融合度辅助维度
// 边界：只测日常相处偏好，不做心理诊断/人格优劣判定；单题答案仅本人可读；
// 仅双方完成同一主题且已解锁时才在契合分析中展示对照，不绕过付费解锁。
const { get, all, run, tx } = require('../db')
const { now } = require('../utils/helpers')
const settings = require('./settings')
const notifications = require('./notifications')

function safeJson(s, fallback) {
  try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : fallback } catch (e) { return fallback }
}
function parseArr(s) {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : [] } catch (e) { return [] }
}
function clamp100(n) { return Math.max(0, Math.min(100, Math.round(Number(n) || 0))) }

function rowToTheme(r) {
  if (!r) return null
  const axes = parseArr(r.axes), questions = parseArr(r.questions)
  return {
    id: r.id, code: r.code, title: r.title, subtitle: r.subtitle || '', description: r.description || '',
    active: !!r.active, notified_at: r.notified_at || '', sort: Number(r.sort) || 0,
    axes, questions, question_count: questions.length
  }
}
function publicTheme(r) {
  const t = rowToTheme(r)
  if (!t) return null
  delete t.questions // 单题内容仅在答题接口下发，列表不冗余
  return t
}
function themeOf(idOrCode) {
  const key = String(idOrCode || '').trim()
  if (!key) return null
  const r = get('SELECT * FROM personality_themes WHERE id=? OR code=? LIMIT 1', [key, key])
  return rowToTheme(r)
}
function activeTheme() {
  const r = get('SELECT * FROM personality_themes WHERE active=1 ORDER BY sort LIMIT 1')
  return rowToTheme(r)
}
function completionCount(themeId) {
  return get('SELECT COUNT(*) AS n FROM personality_results WHERE theme_id=?', [themeId]).n
}

function themes({ includeInactive = true } = {}) {
  const rows = includeInactive
    ? all('SELECT * FROM personality_themes ORDER BY active DESC, sort, created_at')
    : all('SELECT * FROM personality_themes WHERE active=1 ORDER BY sort LIMIT 1')
  return rows.map(r => Object.assign(publicTheme(r), { completion_count: completionCount(r.id) }))
}

function poleOf(axis, value) {
  return value < 40 ? (axis.low || '偏左') : (value > 60 ? (axis.high || '偏右') : '居中')
}

function summarize(profile, axes) {
  return axes.map(ax => ax.label + '偏' + poleOf(ax, Number(profile[ax.key] || 50))).join('，') || '已完成'
}

function myResult(userId, themeId) {
  const r = get('SELECT * FROM personality_results WHERE user_id=? AND theme_id=?', [userId, themeId])
  if (!r) return null
  const t = themeOf(themeId)
  if (!t) return null
  return {
    theme_id: t.id, theme_code: t.code, title: t.title, subtitle: t.subtitle,
    answers: safeJson(r.answers, {}), profile: safeJson(r.profile, {}),
    summary: r.summary || '', axes: t.axes, completed_at: r.completed_at
  }
}

function myResults(userId) {
  return all('SELECT * FROM personality_results WHERE user_id=? ORDER BY completed_at DESC', [userId])
    .map(r => {
      const t = themeOf(r.theme_id)
      if (!t) return null
      return {
        theme_id: t.id, theme_code: t.code, title: t.title, subtitle: t.subtitle,
        profile: safeJson(r.profile, {}), summary: r.summary || '',
        axes: t.axes, completed_at: r.completed_at
      }
    }).filter(Boolean)
}

// 提交/重测：严格校验题目与选项，服务端按轴均值计算画像，单题答案只回给本人
function submit(userId, themeId, rawAnswers) {
  if (!settings.flag('personality_enabled')) {
    throw Object.assign(new Error('性格测试未启用'), { status: 403, code: 'PERSONALITY_DISABLED' })
  }
  const t = themeOf(themeId)
  if (!t || !t.questions.length) throw Object.assign(new Error('测试主题不存在'), { status: 404 })
  const ans = rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers) ? rawAnswers : {}
  const clean = {}
  const perAxis = {}
  for (const q of t.questions) {
    const key = String(ans[q.id] || '')
    const opt = (q.options || []).find(o => o.key === key)
    if (!opt) throw Object.assign(new Error('请完成全部题目后再提交'), { status: 400 })
    clean[q.id] = opt.key
    for (const [axis, score] of Object.entries(opt.scores || {})) {
      if (!perAxis[axis]) perAxis[axis] = []
      perAxis[axis].push(Number(score) || 50)
    }
  }
  const profile = {}
  for (const ax of t.axes) {
    const vals = perAxis[ax.key] || []
    profile[ax.key] = vals.length ? clamp100(vals.reduce((a, b) => a + b, 0) / vals.length) : 50
  }
  const summary = summarize(profile, t.axes)
  const ts = now()
  run(`INSERT INTO personality_results(user_id,theme_id,answers,profile,summary,completed_at) VALUES(?,?,?,?,?,?)
       ON CONFLICT(user_id,theme_id) DO UPDATE SET answers=excluded.answers,profile=excluded.profile,summary=excluded.summary,completed_at=excluded.completed_at`,
    [userId, t.id, JSON.stringify(clean), JSON.stringify(profile), summary, ts])
  return myResult(userId, t.id)
}

// 双方对照：仅当两人完成同一主题时才有结果；未指定主题优先取当前上线主题，否则取最近共同完成主题
function comparison(userA, userB, themeId = '') {
  if (!userA || !userB || userA === userB) return null
  if (!settings.flag('personality_enabled')) return null
  let tid = themeId ? (themeOf(themeId) || {}).id : ''
  if (!tid) {
    const active = activeTheme()
    if (active && get('SELECT 1 FROM personality_results WHERE user_id=? AND theme_id=?', [userA, active.id])
      && get('SELECT 1 FROM personality_results WHERE user_id=? AND theme_id=?', [userB, active.id])) {
      tid = active.id
    } else {
      const common = get(`SELECT a.theme_id FROM personality_results a JOIN personality_results b
        ON a.theme_id=b.theme_id WHERE a.user_id=? AND b.user_id=? ORDER BY a.completed_at DESC LIMIT 1`, [userA, userB])
      tid = common ? common.theme_id : ''
    }
  }
  if (!tid) return null
  const ra = get('SELECT profile FROM personality_results WHERE user_id=? AND theme_id=?', [userA, tid])
  const rb = get('SELECT profile FROM personality_results WHERE user_id=? AND theme_id=?', [userB, tid])
  if (!ra || !rb) return null
  const t = themeOf(tid)
  if (!t || !t.axes.length) return null
  const pa = safeJson(ra.profile, {}), pb = safeJson(rb.profile, {})
  const common_points = [], differences = [], axes = []
  let totalSim = 0
  for (const ax of t.axes) {
    const va = clamp100(pa[ax.key] == null ? 50 : pa[ax.key])
    const vb = clamp100(pb[ax.key] == null ? 50 : pb[ax.key])
    const diff = Math.abs(va - vb)
    const similarity = 100 - diff
    totalSim += similarity
    const poleA = poleOf(ax, va), poleB = poleOf(ax, vb)
    let relation = 'neutral'
    if (diff <= 20) {
      relation = 'common'
      common_points.push('「' + ax.label + '」相近：都偏' + poleB)
    } else if (diff >= 35) {
      relation = 'different'
      differences.push({
        dimension: ax.label,
        text: '「' + ax.label + '」偏好不同：一方偏' + poleA + '，另一方偏' + poleB + '，可提前交流'
      })
    }
    axes.push({ key: ax.key, label: ax.label, a: va, b: vb, diff, similarity, pole_a: poleA, pole_b: poleB, relation })
  }
  return {
    theme: { id: t.id, code: t.code, title: t.title },
    similarity: Math.round(totalSim / t.axes.length),
    axes, common_points, differences
  }
}

// 融合度第六维：归一化时由 fusion.js 按后台权重处理；未双测返回 null，不拉低原五维分数
function fusionDimension(userA, userB) {
  if (!settings.flag('personality_enabled') || settings.num('personality_fusion_weight', 0.10) <= 0) return null
  const c = comparison(userA, userB)
  if (!c) return null
  return Object.assign({ score: c.similarity, shared: [], common: c.common_points, gaps: c.differences }, { theme: c.theme })
}

// 后台轮换上线：同一时刻只保留一个上线主题；新主题对「已完成过任一测试」的用户轻提醒一次
function activate(themeId) {
  const t = themeOf(themeId)
  if (!t) throw Object.assign(new Error('主题不存在'), { status: 404 })
  const cur = get('SELECT id FROM personality_themes WHERE active=1')
  if (cur && cur.id === t.id) return { notified: 0, theme: t.title, already: true }
  tx(() => {
    run('UPDATE personality_themes SET active=0, updated_at=?', [now()])
    run('UPDATE personality_themes SET active=1, notified_at=NULL, updated_at=? WHERE id=?', [now(), t.id])
  })
  return notifyNewTheme(t.id)
}

function adminThemes() {
  return all('SELECT * FROM personality_themes ORDER BY active DESC, sort, created_at').map(r =>
    Object.assign(publicTheme(r), { completion_count: completionCount(r.id) }))
}

function notifyNewTheme(themeId, { force = false } = {}) {
  const t = themeOf(themeId)
  if (!t) throw Object.assign(new Error('主题不存在'), { status: 404 })
  const row = get('SELECT notified_at FROM personality_themes WHERE id=?', [t.id])
  if (!force && row && row.notified_at) return { notified: 0, theme: t.title, already: true }
  // 已完成过旧主题的用户才提醒，刚测过本主题的不重复打扰
  const users = all(`SELECT DISTINCT r.user_id FROM personality_results r
    JOIN users u ON u.id=r.user_id AND u.status='active'
    WHERE r.theme_id<>? AND NOT EXISTS (SELECT 1 FROM personality_results x WHERE x.user_id=r.user_id AND x.theme_id=?)`,
    [t.id, t.id]).map(x => x.user_id)
  let notified = 0
  tx(() => {
    for (const uid of users) {
      const ok = notifications.push(uid, {
        type: 'personality_new_theme',
        title: '新性格测试主题上线：' + t.title,
        body: t.subtitle || '了解彼此相处偏好，自愿参与，结果仅用于交流参考',
        link: '/me/personality',
        ref_id: t.id
      })
      if (ok) notified++
    }
    run('UPDATE personality_themes SET notified_at=? WHERE id=?', [now(), t.id])
  })
  return { notified, theme: t.title, eligible: users.length }
}

module.exports = {
  themes, themeOf, activeTheme, adminThemes, completionCount, myResult, myResults, submit,
  comparison, fusionDimension, activate, notifyNewTheme, summarize, poleOf
}
