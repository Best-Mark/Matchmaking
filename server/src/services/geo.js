'use strict'
// LBS 地图定位唯一真相源：高德 Web 服务 Key 可插拔 + 免费 IP API / 城市中心坐标兜底
// 约定：落库与计算坐标统一 GCJ-02；Key 仅服务端持有绝不下发前端；外部调用恒带超时与 try/catch
const { get, all, run } = require('../db')
const { now } = require('../utils/helpers')
const { wgs84ToGcj02, gcj02ToWgs84 } = require('../utils/geoCoord')
const settings = require('./settings')

const DEFAULT_CENTER = { lat: 30.5728, lng: 104.0668 } // 成都中心 GCJ-02 近似值，仅极端兜底
const FREE_IP_APIS = [
  { url: 'https://ipapi.co/json/', city: d => d.city, province: d => d.region, lat: d => d.latitude, lng: d => d.longitude },
  { url: 'https://ip-api.com/json/?fields=status,country,regionName,city,lat,lon', city: d => d.city, province: d => d.regionName, lat: d => d.lat, lng: d => d.lon },
  { url: 'https://api.ip.sb/geoip', city: d => d.city, province: d => d.region, lat: d => d.latitude, lng: d => d.longitude }
]

function validCoords(lat, lng) {
  const la = Number(lat), ln = Number(lng)
  return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && !(la === 0 && ln === 0)
}

const PRIVATE_IP_RE = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|fc00:|fd[0-9a-f]{2}:|fe80:|localhost$)/i

// 从请求推导公网客户端 IP；多项 X-Forwarded-For 取最右侧公网 IP，防首项伪造，私网一律返回空串
function clientIp(req) {
  const h = (req && req.headers) || {}
  const chain = [String(h['x-forwarded-for'] || '').split(','), String(h['x-real-ip'] || ''),
    String((req && req.socket && req.socket.remoteAddress) || '')].flat()
  const publics = chain.map(s => String(s || '').trim().replace(/^::ffff:/, '').replace(/^\[|\]$/g, ''))
    .filter(ip => ip && ip.length <= 64 && !PRIVATE_IP_RE.test(ip) && /^[0-9a-f.:]+$/i.test(ip))
  return publics.length ? publics[publics.length - 1] : ''
}

function httpGetJson(url, timeoutMs = 3500) {
  const ctrl = new AbortController()
  let timer
  // 硬超时兜底：即便代理/DNS 下 fetch 未响应 abort 也不拖垮主链路
  const work = fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Matchmaking-LBS/1.0', 'Accept': 'application/json' } })
    .then(r => r.ok ? r.json() : null)
    .catch(() => null)
  const guard = new Promise(resolve => { timer = setTimeout(() => { ctrl.abort(); resolve(null) }, timeoutMs) })
  return Promise.race([work, guard]).finally(() => clearTimeout(timer))
}

// 并发竞速：返回首个有效结果，全部失败回落 null；任务以 thunk 传入
function firstValid(tasks) {
  return new Promise(resolve => {
    let left = tasks.length, done = false
    if (!left) return resolve(null)
    const finish = v => { if (!done) { done = true; resolve(v || null) } }
    for (const task of tasks) {
      Promise.resolve().then(task).then(v => { if (v) finish(v); else if (--left === 0) finish(null) })
        .catch(() => { if (--left === 0) finish(null) })
    }
  })
}

// 高德 /v3/ip 返回矩形范围 "lng1,lat1;lng2,lat2"，取中心点（GCJ-02）
function centerFromRectangle(rect) {
  const m = String(rect || '').match(/^([\d.]+),([\d.]+);([\d.]+),([\d.]+)$/)
  if (!m) return null
  const lat = (Number(m[2]) + Number(m[4])) / 2
  const lng = (Number(m[1]) + Number(m[3])) / 2
  return validCoords(lat, lng) ? { lat, lng } : null
}

function normCity(name) { return String(name || '').replace(/市$/, '').trim() }

// 免费 IP/逆地理接口常返回英文或全拼城市名（如 Beijing）；后台城市库 py 仅存首字母，这里补全拼/英文别名归一
const CITY_EN = {
  beijing: '北京', tianjin: '天津', shanghai: '上海', chongqing: '重庆',
  shijiazhuang: '石家庄', tangshan: '唐山', qinhuangdao: '秦皇岛', handan: '邯郸', xingtai: '邢台',
  baoding: '保定', langfang: '廊坊', cangzhou: '沧州', taiyuan: '太原', datong: '大同',
  hohhot: '呼和浩特', shenyang: '沈阳', dalian: '大连', anshan: '鞍山', changchun: '长春',
  jilin: '吉林', harbin: '哈尔滨', daqing: '大庆', nanjing: '南京', wuxi: '无锡',
  xuzhou: '徐州', changzhou: '常州', suzhou: '苏州', nantong: '南通', yangzhou: '扬州',
  hangzhou: '杭州', ningbo: '宁波', wenzhou: '温州', jiaxing: '嘉兴', shaoxing: '绍兴',
  hefei: '合肥', wuhu: '芜湖', fuzhou: '福州', xiamen: '厦门', quanzhou: '泉州',
  nanchang: '南昌', jinan: '济南', qingdao: '青岛', yantai: '烟台', weifang: '潍坊',
  zhengzhou: '郑州', luoyang: '洛阳', nanyang: '南阳', wuhan: '武汉', yichang: '宜昌',
  changsha: '长沙', zhuzhou: '株洲', guangzhou: '广州', shenzhen: '深圳', zhuhai: '珠海',
  foshan: '佛山', dongguan: '东莞', zhongshan: '中山', huizhou: '惠州', shantou: '汕头',
  nanning: '南宁', guilin: '桂林', haikou: '海口', sanya: '三亚', chengdu: '成都',
  mianyang: '绵阳', deyang: '德阳', guiyang: '贵阳', kunming: '昆明', xian: '西安',
  xianyang: '咸阳', lanzhou: '兰州', xining: '西宁', yinchuan: '银川', urumqi: '乌鲁木齐',
  lhasa: '拉萨', hongkong: '香港', macau: '澳门', taipei: '台北'
}

function canonicalCity(raw) {
  const name = normCity(raw)
  if (!name) return ''
  let target = name
  if (!/[\u4e00-\u9fa5]/.test(name)) {
    const key = name.toLowerCase().replace(/[^a-z]/g, '')
    target = CITY_EN[key] || ''
    if (!target) {
      const upper = name.toUpperCase().replace(/\s+/g, '')
      const row = get('SELECT name FROM geo_cities WHERE enabled=1 AND UPPER(py)=? ORDER BY sort LIMIT 1', [upper])
      target = row ? row.name : ''
    }
    if (!target) return ''
  }
  const row = get('SELECT name FROM geo_cities WHERE enabled=1 AND name=? LIMIT 1', [target])
  return row ? row.name : (/[\u4e00-\u9fa5]/.test(name) ? name : '')
}

// 腾讯位置服务 Web API：返回 GCJ-02 坐标；status=0 为成功
async function tencentJson(pathAndQuery) {
  const conf = settings.mapConfig()
  if (!conf.tencentKey) return null
  const sep = pathAndQuery.includes('?') ? '&' : '?'
  return httpGetJson('https://apis.map.qq.com' + pathAndQuery + sep + 'key=' + encodeURIComponent(conf.tencentKey))
}
async function tencentIp(ip) {
  const d = await tencentJson('/ws/location/v1/ip?ip=' + encodeURIComponent(ip))
  if (!d || d.status !== 0 || !d.result) return null
  const loc = d.result.location || {}, ad = d.result.ad_info || {}
  const city = canonicalCity(ad.city)
  const coord = validCoords(loc.lat, loc.lng) ? { lat: Number(loc.lat), lng: Number(loc.lng) } : cityCenter(city)
  if (!city && !validCoords(loc.lat, loc.lng)) return null
  return { city: city || coord.city, province: String(ad.province || '').slice(0, 30),
    lat: coord.lat, lng: coord.lng, source: 'tencent_ip', quality: 'ip' }
}
async function tencentGeocode(address, hintCity = '') {
  const d = await tencentJson('/ws/geocoder/v1/?address=' + encodeURIComponent(address) +
    (hintCity ? '&city=' + encodeURIComponent(normCity(hintCity)) : ''))
  if (!d || d.status !== 0 || !d.result || !d.result.location) return null
  const loc = d.result.location, ac = d.result.address_component || {}
  if (!validCoords(loc.lat, loc.lng)) return null
  return { lat: Number(loc.lat), lng: Number(loc.lng),
    city: canonicalCity(ac.city) || canonicalCity(hintCity), source: 'tencent' }
}
async function tencentRegeo(lat, lng) {
  const d = await tencentJson('/ws/geocoder/v1/?location=' + Number(lat).toFixed(6) + ',' + Number(lng).toFixed(6))
  if (!d || d.status !== 0 || !d.result) return null
  const ac = d.result.address_component || {}
    return { city: canonicalCity(ac.city) || canonicalCity(ac.province), province: String(ac.province || ''),
    district: String(ac.district || ''), source: 'tencent' }
}

// 城市中心坐标（GCJ-02）：优先按名称/编码查后台 geo_cities，再回落兜底城市
function cityCenter(name) {
  const conf = settings.mapConfig()
  const fallback = normCity(conf.defaultCity)
  const target = canonicalCity(name) || fallback
  let row = get('SELECT name,province,lat,lng FROM geo_cities WHERE enabled=1 AND (name=? OR code=?) ORDER BY sort LIMIT 1', [target, target])
  if ((!row || !validCoords(row.lat, row.lng)) && target !== fallback) {
    row = get('SELECT name,province,lat,lng FROM geo_cities WHERE enabled=1 AND (name=? OR code=?) ORDER BY sort LIMIT 1', [fallback, fallback])
  }
  if (row && validCoords(row.lat, row.lng)) {
    return { city: row.name, province: row.province || '', lat: row.lat, lng: row.lng, source: 'city_center', quality: 'default' }
  }
  return { city: conf.defaultCity, province: '', lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng, source: 'city_center', quality: 'default' }
}

function cityList(query = '') {
  const q = String(query || '').trim().slice(0, 30)
  const rows = q
    ? all('SELECT code,name,province,lat,lng,py,level,sort,enabled FROM geo_cities WHERE enabled=1 AND (name LIKE ? OR province LIKE ? OR py LIKE ? OR code LIKE ?) ORDER BY sort LIMIT 400',
      [q + '%', q + '%', q.toUpperCase() + '%', q + '%'])
    : all('SELECT code,name,province,lat,lng,py,level,sort,enabled FROM geo_cities WHERE enabled=1 ORDER BY sort LIMIT 400')
  return rows
}

// 后台城市 CRUD（唯一真相源 geo_cities，启停/改名/调坐标即时生效）
function saveCity(raw) {
  const b = raw || {}
  const name = String(b.name || '').trim().slice(0, 30)
  const code = String(b.code || name).trim().slice(0, 40)
  const province = String(b.province || '').trim().slice(0, 30)
  const py = String(b.py || '').trim().toUpperCase().slice(0, 12)
  const lat = Number(b.lat), lng = Number(b.lng)
  const level = Math.min(4, Math.max(1, Math.round(Number(b.level) || 2)))
  const sort = Math.min(99999, Math.max(0, Math.round(Number(b.sort) || 0)))
  const enabled = b.enabled === 0 || b.enabled === '0' || b.enabled === false ? 0 : 1
  if (!name || !code || /[\r\n<>"]/.test(name + code)) throw Object.assign(new Error('城市名称与编码不能为空且不得含特殊字符'), { status: 400 })
  if (!validCoords(lat, lng)) throw Object.assign(new Error('城市中心坐标无效'), { status: 400 })
  const ts = now()
  run('INSERT INTO geo_cities(code,name,province,lat,lng,py,level,sort,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ' +
    'ON CONFLICT(code) DO UPDATE SET name=excluded.name,province=excluded.province,lat=excluded.lat,lng=excluded.lng,py=excluded.py,level=excluded.level,sort=excluded.sort,enabled=excluded.enabled,updated_at=excluded.updated_at',
    [code, name, province, lat, lng, py, level, sort, enabled, ts, ts])
  return get('SELECT code,name,province,lat,lng,py,level,sort,enabled FROM geo_cities WHERE code=?', [code])
}

function deleteCity(code) {
  const c = String(code || '').trim().slice(0, 40)
  if (normCity(settings.mapConfig().defaultCity) === c) {
    throw Object.assign(new Error('当前定位兜底城市不可删除，请先更换兜底城市'), { status: 400 })
  }
  const r = run('DELETE FROM geo_cities WHERE code=?', [c])
  if (!r.changes) throw Object.assign(new Error('城市不存在'), { status: 404 })
  return { ok: true, code: c }
}

async function freeIpLocate(api, ip) {
  const d = await httpGetJson(ip ? api.url.replace(/\?/, '?ip=' + encodeURIComponent(ip) + '&') : api.url, 3000)
  if (!d) return null
  const lat = Number(api.lat(d)), lng = Number(api.lng(d))
  const city = canonicalCity(api.city(d))
  if (!validCoords(lat, lng) && !city) return null
  // 英文/拼音城市名无法归一到中文城市库时，不把拼音透传给界面；坐标有效也按兜底中文城市展示
  if (!city) {
    const c = cityCenter(settings.mapConfig().defaultCity)
    return { city: c.city, province: '', lat: c.lat, lng: c.lng, source: 'ip_api', quality: 'ip' }
  }
  const g = validCoords(lat, lng) ? wgs84ToGcj02(lat, lng) : cityCenter(city)
  return {
    city: city || g.city,
    province: String(api.province(d) || '').slice(0, 30),
    lat: g.lat, lng: g.lng,
    source: 'ip_api', quality: 'ip'
  }
}

// IP 定位：高德 Web Key 优先，与免费 IP API 并发竞速；无公网客户端 IP 或全败回落兜底城市中心（永不为空）
// 注意：缺少公网客户端 IP 时不调外部 IP API，否则会把「服务器出口 IP」误当成用户所在城市
// 匿名高频定位节流：同 IP 结果缓存 10 分钟，全局外部定位调用限 60 次/分钟，防止刷爆付费地图 Key
const ipLocateCache = new Map()
const ipRate = { window: 0, count: 0 }
const IP_CACHE_TTL = 10 * 60 * 1000
const IP_RATE_LIMIT = 60

async function ipLocate(req) {
  const conf = settings.mapConfig()
  const ip = clientIp(req)
  if (!conf.geoEnabled || !ip) return cityCenter(conf.defaultCity)
  const cacheKey = [ip, conf.provider, conf.amapKey ? conf.amapKey.slice(-6) : '', conf.tencentKey ? conf.tencentKey.slice(-6) : ''].join('|')
  const cached = ipLocateCache.get(cacheKey)
  if (cached && cached.at > Date.now()) return cached.value
  const nowMs = Date.now()
  if (nowMs - ipRate.window > 60000) { ipRate.window = nowMs; ipRate.count = 0 }
  if (ipRate.count >= IP_RATE_LIMIT) return cityCenter(conf.defaultCity)
  ipRate.count++
  const tasks = []
  if (conf.provider === 'tencent' && conf.tencentKey) {
    tasks.push(() => tencentIp(ip))
  }
  if (conf.amapKey && conf.provider === 'amap') {
    tasks.push(async () => {
      const u = 'https://restapi.amap.com/v3/ip?key=' + encodeURIComponent(conf.amapKey) + '&ip=' + encodeURIComponent(ip)
      const d = await httpGetJson(u)
      if (!d || d.status !== '1') return null
      const city = canonicalCity(Array.isArray(d.city) ? '' : d.city)
      const rect = centerFromRectangle(d.rectangle)
      if (!city && !rect) return null
      const coord = rect || cityCenter(city)
      return { city: city || coord.city, province: Array.isArray(d.province) ? '' : String(d.province || '').slice(0, 30),
        lat: coord.lat, lng: coord.lng, source: 'amap_ip', quality: 'ip' }
    })
  }
  for (const api of FREE_IP_APIS) tasks.push(() => freeIpLocate(api, ip))
  const hit = await firstValid(tasks)
  const result = (hit && validCoords(hit.lat, hit.lng)) ? hit : cityCenter(conf.defaultCity)
  if (ipLocateCache.size > 500) ipLocateCache.clear()
  ipLocateCache.set(cacheKey, { at: Date.now() + IP_CACHE_TTL, value: result })
  return result
}

// 管理后台连通自检专用：探测 Key/外部网络是否可用，不冒充真实用户定位
async function probeExternal() {
  const conf = settings.mapConfig()
  if (!conf.geoEnabled) return cityCenter(conf.defaultCity)
  const tasks = []
  if (conf.provider === 'tencent' && conf.tencentKey) {
    tasks.push(() => tencentIp(''))
  }
  if (conf.amapKey && conf.provider === 'amap') {
    tasks.push(async () => {
      const d = await httpGetJson('https://restapi.amap.com/v3/ip?key=' + encodeURIComponent(conf.amapKey))
      if (!d || d.status !== '1') return null
      const city = canonicalCity(Array.isArray(d.city) ? '' : d.city)
      if (!city) return null
      const c = cityCenter(city)
      return { city, province: '', lat: c.lat, lng: c.lng, source: 'amap_ip', quality: 'default' }
    })
  }
  for (const api of FREE_IP_APIS) tasks.push(() => freeIpLocate(api, ''))
  return await firstValid(tasks) || cityCenter(conf.defaultCity)
}

// 逆地理编码：高德 regeo 优先，失败回落 OSM Nominatim；全败返回 null
async function reverseGeocode(lat, lng) {
  if (!validCoords(lat, lng)) return null
  const conf = settings.mapConfig()
  if (conf.geoEnabled && conf.provider === 'tencent' && conf.tencentKey) {
    const t = await tencentRegeo(lat, lng)
    if (t) return t
  }
  if (conf.geoEnabled && conf.amapKey && conf.provider === 'amap') {
    const u = 'https://restapi.amap.com/v3/geocode/regeo?key=' + encodeURIComponent(conf.amapKey) +
      '&location=' + Number(lng).toFixed(6) + ',' + Number(lat).toFixed(6)
    const d = await httpGetJson(u)
    const c = d && d.regeocode && d.regeocode.addressComponent
    if (c) {
      return {
        city: canonicalCity(Array.isArray(c.city) ? '' : c.city) || canonicalCity(c.province),
        province: Array.isArray(c.province) ? '' : String(c.province || ''),
        district: Array.isArray(c.district) ? '' : String(c.district || ''),
        source: 'amap'
      }
    }
  }
  if (conf.geoEnabled) {
    const w = gcj02ToWgs84(lat, lng)
    const d = await httpGetJson('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=' +
      w.lat.toFixed(6) + '&lon=' + w.lng.toFixed(6), 3000)
    const a = d && d.address
    if (a) return { city: canonicalCity(a.city || a.town || a.county || a.state), province: String(a.state || ''), district: String(a.suburb || ''), source: 'osm' }
  }
  return null
}

// 正地理编码：高德 geo 优先，失败回落 OSM Nominatim，坐标归一 GCJ-02
async function geocode(address, hintCity = '') {
  const addr = String(address || '').trim().slice(0, 120)
  if (!addr) return null
  const conf = settings.mapConfig()
  if (conf.geoEnabled && conf.provider === 'tencent' && conf.tencentKey) {
    const t = await tencentGeocode(addr, hintCity)
    if (t) return t
  }
  if (conf.geoEnabled && conf.amapKey && conf.provider === 'amap') {
    const u = 'https://restapi.amap.com/v3/geocode/geo?key=' + encodeURIComponent(conf.amapKey) +
      '&address=' + encodeURIComponent(addr) + (hintCity ? '&city=' + encodeURIComponent(normCity(hintCity)) : '')
    const d = await httpGetJson(u)
    const hit = d && d.geocodes && d.geocodes[0]
    const parts = String(hit && hit.location || '').split(',')
    if (hit && validCoords(parts[1], parts[0])) {
      const ac = hit.addressComponent || {}
      return { lat: Number(parts[1]), lng: Number(parts[0]),
        city: canonicalCity(Array.isArray(ac.city) ? '' : ac.city) || canonicalCity(hintCity), source: 'amap' }
    }
  }
  if (conf.geoEnabled) {
    const q = (hintCity ? normCity(hintCity) + ' ' : '') + addr
    const d = await httpGetJson('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(q), 3000)
    const hit = d && d[0]
    if (hit && validCoords(hit.lat, hit.lon)) {
      const g = wgs84ToGcj02(Number(hit.lat), Number(hit.lon))
      return { lat: g.lat, lng: g.lng, city: normCity(hintCity), source: 'osm' }
    }
  }
  return null
}

// 后台连通自检：不回显 Key，仅报告当前链路与结果
async function testConnectivity() {
  const conf = settings.mapConfig()
  const t0 = Date.now()
  const center = cityCenter(conf.defaultCity)
  const located = await probeExternal()
  const geo = await geocode(conf.defaultCity)
  return {
    provider: conf.provider,
    key_configured: conf.provider === 'tencent' ? !!conf.tencentKey : !!conf.amapKey,
    geo_enabled: conf.geoEnabled,
    default_city: conf.defaultCity,
    cities_count: get('SELECT COUNT(*) AS n FROM geo_cities WHERE enabled=1').n,
    ip_locate: { city: located.city, source: located.source, quality: located.quality },
    geocode: geo ? { lat: geo.lat, lng: geo.lng, source: geo.source } : null,
    center: { city: center.city, lat: center.lat, lng: center.lng },
    elapsed_ms: Date.now() - t0
  }
}

module.exports = {
  validCoords, clientIp, httpGetJson, firstValid, centerFromRectangle, normCity, canonicalCity,
  cityCenter, cityList, saveCity, deleteCity, ipLocate, probeExternal, reverseGeocode, geocode, testConnectivity,
  DEFAULT_CENTER
}
