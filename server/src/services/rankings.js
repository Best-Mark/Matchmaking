'use strict'
// 红娘榜单与等级唯一真相源：综合分（面约完成 + 互选 + 完成率）按后台权重合成，等级按后台阈值自动评定
// 只做荣誉激励，绝不改变分销层级、分佣比例或任何资金结算；对外仅暴露昵称/城市/等级/成功数等非敏感聚合
const { get, all, run, cfg, tx } = require('../db')
const { now } = require('../utils/helpers')
const settings = require('../services/settings')
const geo = require('../services/geo')

const DEFAULT_TIERS = [
  { min: 0, name: '初级红娘' },
  { min: 20, name: '银牌红娘' },
  { min: 45, name: '金牌红娘' },
  { min: 70, name: '钻石红娘' }
]

function config() {
  const w = {
    met: settings.num('rank_weight_met', 0.5),
    mutual: settings.num('rank_weight_mutual', 0.3),
    rate: settings.num('rank_weight_rate', 0.2)
  }
  const sum = w.met + w.mutual + w.rate
  if (!(sum > 0)) Object.assign(w, { met: 0.5, mutual: 0.3, rate: 0.2 })
  const tiers = [1, 2, 3, 4].map((i, idx) => ({
    min: Math.max(0, Math.min(100, settings.num('rank_level' + i + '_min', DEFAULT_TIERS[idx].min))),
    name: String(cfg('rank_level' + i + '_name', '') || DEFAULT_TIERS[idx].name).trim().slice(0, 20) || DEFAULT_TIERS[idx].name
  })).sort((a, b) => a.min - b.min)
  return {
    enabled: cfg('rank_enabled', '') === '' ? true : cfg('rank_enabled') === '1',
    weights: w, tiers, syncMinutes: settings.num('rank_sync_minutes', 30)
  }
}

function levelOf(score, tiers) {
  let hit = tiers[0] || DEFAULT_TIERS[0]
  for (const t of tiers) if (score >= t.min) hit = t
  return hit
}

// 归属口径与 match.isOwnedBy 一致：注册绑定归属或 CRM 归属均算该红娘相亲团成员
const OWNER_JOIN = `FROM users u LEFT JOIN crm_profiles c ON c.user_id=u.id`

function ownerMap(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))]
  const map = new Map()
  if (!ids.length) return map
  // 分批查询，避免老库参数上限
  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300)
    const rows = all(`SELECT u.id AS user_id, u.agent_matchmaker_id AS agent, c.matchmaker_id AS crm
      ${OWNER_JOIN} WHERE u.id IN (${chunk.map(() => '?').join(',')})`, chunk)
    for (const r of rows) {
      const owners = [...new Set([r.agent, r.crm].filter(Boolean))]
      if (owners.length) map.set(r.user_id, owners)
    }
  }
  return map
}

// 互选对数：双向中意（双方各有有效中意单）+ 线下活动双向心动互选，按无序用户对去重
function mutualPairs() {
  const pairs = new Set()
  const interests = all(`SELECT i1.from_user AS a, i1.to_user AS b FROM interests i1
    JOIN interests i2 ON i2.from_user=i1.to_user AND i2.to_user=i1.from_user
    WHERE i1.from_user<i1.to_user
      AND i1.status IN ('pending','arranging','met') AND i2.status IN ('pending','arranging','met')`)
  for (const r of interests) pairs.add(r.a + '|' + r.b)
  const activities = all(`SELECT s1.user_id AS a, s2.user_id AS b FROM activity_signups s1
    JOIN activity_signups s2 ON s2.activity_id=s1.activity_id AND s2.user_id=s1.heart_user_id
    WHERE s1.heart_user_id<>'' AND s2.heart_user_id=s1.user_id AND s1.user_id<s2.user_id
      AND s1.checked_in=1 AND s2.checked_in=1`)
  for (const r of activities) pairs.add(r.a + '|' + r.b)
  return [...pairs].map(p => p.split('|'))
}

function computeAll() {
  const conf = config()
  const matchmakers = all(`SELECT u.id, COALESCE(p.city,'') AS city FROM users u
    LEFT JOIN profiles p ON p.user_id=u.id
    WHERE u.role='matchmaker' AND u.status='active' ORDER BY u.created_at ASC`)
  const activeIds = new Set(matchmakers.map(m => m.id))
  const metMap = new Map(), totalMap = new Map()
  for (const a of all("SELECT matchmaker_a, matchmaker_b, status FROM date_arrangements WHERE status IN ('met','cancelled')")) {
    const owners = [...new Set([a.matchmaker_a, a.matchmaker_b].filter(x => activeIds.has(x)))]
    for (const id of owners) {
      totalMap.set(id, (totalMap.get(id) || 0) + 1)
      if (a.status === 'met') metMap.set(id, (metMap.get(id) || 0) + 1)
    }
  }
  const mutualMap = new Map()
  const pairs = mutualPairs()
  const owners = ownerMap(pairs.reduce((acc, p) => acc.concat(p), []))
  for (const [a, b] of pairs) {
    const hits = new Set([...(owners.get(a) || []), ...(owners.get(b) || [])].filter(x => activeIds.has(x)))
    for (const id of hits) mutualMap.set(id, (mutualMap.get(id) || 0) + 1)
  }
  const circleMap = new Map()
  const allUsers = all('SELECT id FROM users')
  const allOwners = ownerMap(allUsers.map(u => u.id))
  for (const list of allOwners.values()) {
    for (const id of list) if (activeIds.has(id)) circleMap.set(id, (circleMap.get(id) || 0) + 1)
  }
  const wSum = conf.weights.met + conf.weights.mutual + conf.weights.rate
  const ts = now()
  return matchmakers.map(m => {
    const met_count = metMap.get(m.id) || 0
    const mutual_count = mutualMap.get(m.id) || 0
    const arrangement_total = totalMap.get(m.id) || 0
    const completion_rate = arrangement_total > 0 ? Math.round((met_count / arrangement_total) * 1000) / 10 : 0
    const score = Math.round(Math.max(0, Math.min(100,
      (conf.weights.met * Math.min(met_count, 100) + conf.weights.mutual * Math.min(mutual_count, 100) + conf.weights.rate * completion_rate) / wSum)) * 10) / 10
    const tier = levelOf(score, conf.tiers)
    return {
      user_id: m.id, city: geo.canonicalCity(m.city) || '', met_count, mutual_count, arrangement_total,
      completion_rate, score, level_index: conf.tiers.indexOf(tier) + 1, level_name: tier.name,
      circle_size: circleMap.get(m.id) || 0, updated_at: ts
    }
  })
}

let syncing = false
function syncAll() {
  if (syncing) return { count: 0, skipped: true }
  syncing = true
  try {
    const rows = computeAll()
    const ids = rows.map(r => r.user_id)
    tx(() => {
      run('DELETE FROM matchmaker_rankings')
      for (const r of rows) {
        run(`INSERT INTO matchmaker_rankings(user_id,city,met_count,mutual_count,arrangement_total,completion_rate,score,level_index,level_name,circle_size,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [r.user_id, r.city, r.met_count, r.mutual_count, r.arrangement_total, r.completion_rate, r.score,
          r.level_index, r.level_name, r.circle_size, r.updated_at])
      }
      run(`INSERT INTO config(key,value,updated_at) VALUES('rank_last_sync',?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`, [now(), now()])
    })
    return { count: ids.length, skipped: false }
  } finally { syncing = false }
}

function ensureFresh() {
  const conf = config()
  const last = cfg('rank_last_sync', '')
  const hasRows = get('SELECT 1 FROM matchmaker_rankings LIMIT 1')
  if (!hasRows || conf.syncMinutes <= 0 || !last) return syncAll()
  const age = Date.now() - Date.parse(last)
  if (!Number.isFinite(age) || age >= conf.syncMinutes * 60000) return syncAll()
  return { count: 0, skipped: true }
}

// 外部变更（约见结单、互选建立）后的自愈重算，绝不阻断主流程
function syncQuiet() {
  try { return syncAll() } catch (e) { console.warn('[rankings] sync failed:', e.message); return { count: 0, skipped: true } }
}

function safeRow(r, rank, cityRank) {
  return {
    rank, city_rank: cityRank || null, user_id: r.user_id, nickname: r.nickname || '红娘',
    avatar: r.avatar || '', city: r.city || '', level_index: r.level_index, level_name: r.level_name,
    score: r.score, met_count: r.met_count, mutual_count: r.mutual_count,
    completion_rate: r.completion_rate, circle_size: r.circle_size
  }
}

function list({ city = '', limit = 50 } = {}) {
  const conf = config()
  ensureFresh()
  const take = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)))
  const wantCity = city ? (geo.canonicalCity(city) || '') : ''
  if (city && !wantCity) return { enabled: conf.enabled, items: [], cities: [], tiers: conf.tiers, weights: conf.weights, updated_at: cfg('rank_last_sync', '') }
  const rows = all(`SELECT r.*, u.nickname, u.avatar FROM matchmaker_rankings r
    JOIN users u ON u.id=r.user_id WHERE u.role='matchmaker' AND u.status='active'
    ${wantCity ? 'AND r.city=?' : ''}
    ORDER BY r.score DESC, r.met_count DESC, r.mutual_count DESC, r.completion_rate DESC, r.updated_at ASC LIMIT ?`,
  wantCity ? [wantCity, take] : [take])
  const cityOrder = all(`SELECT r.city, COUNT(*) AS n FROM matchmaker_rankings r
    JOIN users u ON u.id=r.user_id WHERE u.role='matchmaker' AND u.status='active' AND r.city<>''
    GROUP BY r.city ORDER BY n DESC, r.city ASC`).map(r => r.city)
  // 同城名次按全量同城榜单计算，避免受 limit 截断影响
  const cityRanks = new Map()
  if (wantCity) {
    const full = all(`SELECT user_id FROM matchmaker_rankings WHERE city=?
      ORDER BY score DESC, met_count DESC, mutual_count DESC, completion_rate DESC, updated_at ASC`, [wantCity])
    full.forEach((r, i) => cityRanks.set(r.user_id, i + 1))
  }
  const items = conf.enabled ? rows.map((r, i) => safeRow(r, i + 1, cityRanks.get(r.user_id))) : []
  return {
    enabled: conf.enabled, items, cities: cityOrder, tiers: conf.tiers, weights: conf.weights,
    city: wantCity, total: get(`SELECT COUNT(*) AS n FROM matchmaker_rankings`).n,
    updated_at: cfg('rank_last_sync', '')
  }
}

function ofUser(userId) {
  if (!userId) return null
  const conf = config()
  ensureFresh()
  const ordered = all(`SELECT r.*, u.nickname, u.avatar FROM matchmaker_rankings r
    JOIN users u ON u.id=r.user_id WHERE u.role='matchmaker' AND u.status='active'
    ORDER BY r.score DESC, r.met_count DESC, r.mutual_count DESC, r.completion_rate DESC, r.updated_at ASC`)
  const idx = ordered.findIndex(r => r.user_id === userId)
  if (idx < 0) return null
  const cityRank = ordered.filter(r => r.city && r.city === ordered[idx].city).findIndex(r => r.user_id === userId) + 1
  return Object.assign(safeRow(ordered[idx], idx + 1, cityRank || null), {
    enabled: conf.enabled, total: ordered.length, tiers: conf.tiers
  })
}

module.exports = { config, syncAll, syncQuiet, ensureFresh, list, ofUser }
