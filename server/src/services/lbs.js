'use strict'
const { get, all, run } = require('../db')
const { now, clamp, distanceKm, fuzzyDistance } = require('../utils/helpers')
const { publicProfile, isBlockedEither, inPrivacyZone } = require('./profile')
const access = require('./access')
const settings = require('./settings')
const fusion = require('./fusion')
const geo = require('./geo')
const geoCoord = require('../utils/geoCoord')

// GeoHash 编码（空间索引 & 相遇轨迹用）
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'
function geohash(lat, lng, precision = 7) {
  let idx = 0, bit = 0, even = true, hash = ''
  let latMin = -90, latMax = 90, lngMin = -180, lngMax = 180
  while (hash.length < precision) {
    if (even) {
      const mid = (lngMin + lngMax) / 2
      if (lng >= mid) { idx |= 1 << (4 - bit); lngMin = mid } else lngMax = mid
    } else {
      const mid = (latMin + latMax) / 2
      if (lat >= mid) { idx |= 1 << (4 - bit); latMin = mid } else latMax = mid
    }
    even = !even
    if (bit < 4) { bit++ } else { hash += BASE32[idx]; bit = 0; idx = 0 }
  }
  return hash
}

// 虚拟定位风控：短时位移超过物理可能速度则拦截并记录（防作弊）
function checkVirtualLocation(userId, lat, lng, prev) {
  if (!prev || prev.lat == null || prev.lng == null || !prev.at) return true
  const hours = Math.max(1 / 60, (Date.now() - new Date(prev.at).getTime()) / 3600000)
  const km = distanceKm(prev.lat, prev.lng, lat, lng)
  if (km / hours > settings.num('virtual_location_max_kmh', 900)) {
    run('INSERT INTO risk_logs(id,user_id,kind,detail,created_at) VALUES(?,?,?,?,?)',
      ['rk_' + Math.random().toString(36).slice(2, 10), userId, 'virtual_location', `位移 ${km.toFixed(1)}km / ${(hours * 60).toFixed(1)}min`, now()])
    return false
  }
  return true
}

// 浏览器 GPS 上报 WGS84 → 服务端归一 GCJ-02 落库；城市名尽力逆编码，失败不阻断主流程
async function updateLocation(userId, lat, lng, source = 'gps') {
  if (!geo.validCoords(lat, lng)) return { ok: false }
  const c = geoCoord.toGcj02(lat, lng, source === 'gps' ? 'wgs84' : 'gcj02')
  const p = get('SELECT lat,lng,updated_at FROM profiles WHERE user_id=?', [userId])
  if (!p || !checkVirtualLocation(userId, c.lat, c.lng, { lat: p.lat, lng: p.lng, at: p.updated_at })) {
    throw Object.assign(new Error('定位异常，已拦截疑似虚拟定位'), { status: 400 })
  }
  const ts = now()
  run('UPDATE profiles SET lat=?, lng=?, updated_at=? WHERE user_id=?', [c.lat, c.lng, ts, userId])
  const day = ts.slice(0, 10)
  const precision = clamp(settings.num('geohash_precision', 5), 4, 8, 5)
  const gh = geohash(c.lat, c.lng, precision)
  run('INSERT OR REPLACE INTO tracks(user_id,day,geohash,lat,lng,created_at) VALUES(?,?,?,?,?,?)', [userId, day, gh, c.lat, c.lng, ts])
  let city = ''
  if (settings.mapConfig().geoEnabled) {
    try {
      const r = await geo.reverseGeocode(c.lat, c.lng)
      if (r && r.city) {
        city = r.city
        run('UPDATE profiles SET city=?, updated_at=? WHERE user_id=?', [city, now(), userId])
      }
    } catch (e) {} // 逆地理编码失败不影响定位写入
  }
  return { ok: true, geohash: gh, city }
}

// 游客概览：不依赖游客定位，可按所选城市筛选，只输出脱敏摘要（零原图、零联系方式、无融合度）
function guestNearby({ city, gender, limit = 30 } = {}) {
  let sql = `SELECT p.user_id FROM profiles p JOIN users u ON u.id=p.user_id
             WHERE u.role='seeker' AND u.status='active' AND p.invisible=0`
  const params = []
  if (city) { sql += ' AND REPLACE(p.city,\'市\',\'\')=?'; params.push(geo.normCity(city)) }
  if (gender) { sql += ' AND p.gender=?'; params.push(Number(gender)) }
  sql += ' ORDER BY (u.vip_level * 10 + p.completeness + (SELECT COUNT(*) FROM badges b WHERE b.user_id=p.user_id) * 5) DESC, p.updated_at DESC LIMIT ?'
  params.push(Math.min(50, Math.max(1, Number(limit) || 30)))
  const items = all(sql, params).map(r => Object.assign(access.briefProfile(r.user_id, null) || {}, { guest: true, fusion: null }))
    .filter(x => x.user_id)
  return {
    items, total: items.length, guest: true,
    origin: { city: geo.normCity(city) || '', source: city ? 'city' : 'guest', quality: 'default' },
    radius_options: settings.radiusOptions(),
    tip: '游客可浏览脱敏概览；登录后按距离与契合度筛选，并查看清晰照片与完整资料'
  }
}

// 四级降级原点：请求城市 → 已上报精确位置 → IP 定位 → 后台兜底城市中心
async function resolveOrigin(userId, { lat, lng, city } = {}) {
  const wantCity = geo.normCity(city)
  if (geo.validCoords(lat, lng)) {
    const c = geoCoord.toGcj02(lat, lng, 'gcj02')
    return { lat: c.lat, lng: c.lng, city: wantCity || '', source: 'city', quality: 'precise' }
  }
  const me = userId ? get('SELECT lat,lng,city FROM profiles WHERE user_id=?', [userId]) : null
  if (me && geo.validCoords(me.lat, me.lng)) {
    return { lat: me.lat, lng: me.lng, city: wantCity || geo.normCity(me.city), source: 'profile', quality: 'precise' }
  }
  const located = await geo.ipLocate(null)
  return Object.assign({}, located, { city: wantCity || located.city })
}

async function nearby(userId, { lat, lng, city, radius_km, gender, min_age, max_age, education, page = 1, size = 20 } = {}) {
  if (!userId) return guestNearby({ city, gender, limit: size })
  const maxKm = settings.num('nearby_max_km', 50)
  const radius = clamp(radius_km, 0.5, maxKm, settings.num('nearby_default_km', 5))
  const radius_options = settings.radiusOptions()
  const origin = await resolveOrigin(userId, { lat, lng, city })
  const pubOrigin = { city: origin.city, source: origin.source, quality: origin.quality }
  const me = get('SELECT * FROM profiles WHERE user_id=?', [userId])
  if (!me) return { items: [], total: 0, radius_km: radius, radius_options, origin: pubOrigin }
  lat = origin.lat
  lng = origin.lng
  if (!geo.validCoords(lat, lng)) return { items: [], total: 0, radius_km: radius, radius_options, origin: pubOrigin, tip: '暂无可用城市坐标，请在后台配置定位兜底城市' }

  const rows = all('SELECT user_id, gender, birth_year, education, income, occupation_type, lat, lng, visible_nearby, invisible, privacy_zones FROM profiles WHERE user_id != ?', [userId])
  const year = new Date().getFullYear()
  const fusionWeight = settings.flag('fusion_enabled') ? Math.min(0.8, settings.num('fusion_weight', 0.25)) : 0
  const candidates = []
  for (const r of rows) {
    if (r.invisible || !r.visible_nearby) continue
    if (isBlockedEither(userId, r.user_id)) continue
    if (inPrivacyZone(me, r.lat, r.lng) || inPrivacyZone(r, lat, lng)) continue
    if (r.lat == null || r.lng == null) continue
    const km = distanceKm(lat, lng, r.lat, r.lng)
    if (km > radius) continue
    const age = r.birth_year ? year - r.birth_year : null
    if (gender && r.gender && r.gender !== Number(gender)) continue
    if (min_age && (age == null || age < Number(min_age))) continue
    if (max_age && (age == null || age > Number(max_age))) continue
    if (education && r.education !== education) continue
    // 智能加权：距离+基础画像与结构化融合度按后台权重合成（非付费买排序）
    const ageFit = age && me.birth_year ? Math.max(0, 1 - Math.abs(age - (year - me.birth_year)) / 15) : 0.3
    const eduFit = education && me.education ? (r.education === me.education ? 1 : 0.4) : 0.3
    const incFit = r.income && me.income ? (r.income === me.income ? 1 : 0.5) : 0.3
    const base = (1 - km / radius) * 50 + (ageFit * 0.4 + eduFit * 0.3 + incFit * 0.3) * 50
    const fusionScore = fusionWeight > 0 ? fusion.full(userId, r.user_id).score : 0
    const score = base * (1 - fusionWeight) + fusionScore * fusionWeight
    candidates.push({ user_id: r.user_id, km, fuzzy: fuzzyDistance(km), score: Math.round(score * 10) / 10 })
  }
  candidates.sort((a, b) => b.score - a.score)
  const total = candidates.length
  const slice = candidates.slice((page - 1) * size, page * size)
  const viewer = get('SELECT * FROM users WHERE id=?', [userId])
  const items = slice.map(c => {
    const u = get('SELECT role FROM users WHERE id=?', [c.user_id])
    if (!u || u.role !== 'seeker') return null
    const unlocked = access.canViewFullInfo(viewer, c.user_id)
    const p = unlocked ? publicProfile(c.user_id, userId) : access.briefProfile(c.user_id, userId)
    if (!p) return null
    delete p.lat; delete p.lng
    return Object.assign(p, {
      distance_label: c.fuzzy, match_score: c.score,
      fusion: fusion.brief(userId, c.user_id)
    })
  }).filter(Boolean)
  return { items, total, radius_km: radius, radius_options, origin: pubOrigin }
}

// 相遇轨迹：近 7 天生活轨迹有交集（同日同 GeoHash 网格）
function encounters(userId, days) {
  if (!userId) return { items: [], guest: true, tip: '登录后记录轨迹即可查看相遇的人' }
  days = days || settings.num('encounter_days', 7)
  const mine = all('SELECT day, geohash FROM tracks WHERE user_id=? AND created_at >= ?', [userId, new Date(Date.now() - days * 86400000).toISOString()])
  if (!mine.length) return { items: [], tip: '开启定位并记录几天生活轨迹后，可看到相遇的人' }
  const map = new Map()
  for (const t of mine) { if (!map.has(t.day)) map.set(t.day, new Set()); map.get(t.day).add(t.geohash) }
  const rows = all('SELECT user_id, day, geohash, created_at FROM tracks WHERE user_id != ? AND created_at >= ?', [userId, new Date(Date.now() - days * 86400000).toISOString()])
  const hits = new Map()
  for (const r of rows) {
    if (map.get(r.day) && map.get(r.day).has(r.geohash)) {
      if (!hits.has(r.user_id)) hits.set(r.user_id, { user_id: r.user_id, day: r.day, count: 0 })
      hits.get(r.user_id).count++
    }
  }
  const items = [...hits.values()].sort((a, b) => b.count - a.count).slice(0, 20)
    .map(h => Object.assign((access.canViewFullInfo({ id: userId }, h.user_id) ? publicProfile(h.user_id, userId) : access.briefProfile(h.user_id, userId)) || {},
      { overlap_day: h.day, overlap_count: h.count, fusion: fusion.brief(userId, h.user_id) }))
    .filter(x => x.user_id)
  return { items }
}

module.exports = { geohash, checkVirtualLocation, updateLocation, nearby, encounters, guestNearby }
