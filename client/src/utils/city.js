import { reactive } from 'vue'
import { api } from '../api'

// 城市选择唯一真相源：PC 顶栏与 H5 发现页共用同一份状态，切换后由订阅方刷新数据
const CITY_KEY = 'mm_city_manual'
export const cityState = reactive({
  current: '',
  quality: '',
  source: '',
  open: false,
  initialized: false,
  meta: { cities: [], radius_options: [1, 3, 5, 10, 50], default_city: '成都', nearby_max_km: 50 }
})

const listeners = new Set()
export function onCityChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function openCitySheet() { cityState.open = true }
function readSavedCity() { try { return localStorage.getItem(CITY_KEY) || '' } catch (e) { return '' } }
function writeSavedCity(name) { try { if (name) localStorage.setItem(CITY_KEY, name); else localStorage.removeItem(CITY_KEY) } catch (e) {} }
// 展示兜底：外部定位可能残留英文/拼音名或带「市」后缀，按后台城市库归一为中文，绝不把拼音显示在界面上
export function cityLabel(name) {
  const raw = String(name || '').trim().replace(/市$/, '')
  if (!raw) return cityState.meta.default_city || '成都'
  if (/[\u4e00-\u9fa5]/.test(raw)) return raw
  const key = raw.toUpperCase().replace(/\s+/g, '')
  const hit = (cityState.meta.cities || []).find(c =>
    String(c.py || '').toUpperCase() === key || String(c.code || '').toUpperCase() === key || String(c.name || '').replace(/市$/, '') === raw)
  return hit ? hit.name : (cityState.meta.default_city || '成都')
}
export function setCityMeta(meta) {
  if (meta && typeof meta === 'object') cityState.meta = Object.assign({}, cityState.meta, meta)
}
// 服务端自动定位结果只更新展示，不触发重复加载；手选城市/IP 定位结果不被迟到的默认城市覆盖
export function syncOrigin(origin) {
  if (!origin) return
  const label = origin.city ? cityLabel(origin.city) : ''
  // 手选城市不被自动定位覆盖；IP 定位结果不被迟到的默认城市覆盖
  if ((cityState.quality === 'manual' && origin.quality !== 'manual') ||
      (cityState.quality === 'ip' && origin.quality === 'default')) {
    cityState.initialized = true
    return
  }
  if (label) cityState.current = label
  cityState.quality = origin.quality || ''
  cityState.source = origin.source || ''
  cityState.initialized = true
}
// 用户手选城市：更新状态、持久化并通知订阅方重新拉取
export function applyCity(c) {
  if (!c || !c.name) return
  cityState.current = cityLabel(c.name)
  cityState.quality = 'manual'
  cityState.source = 'city'
  cityState.open = false
  cityState.initialized = true
  writeSavedCity(cityState.current)
  for (const fn of listeners) {
    try { fn(c) } catch (e) { console.error('[city] listener failed:', e) }
  }
}

let metaLoaded = false
export async function ensureCityMeta() {
  if (metaLoaded) return cityState.meta
  try {
    setCityMeta(await api.get('/geo/meta'))
    metaLoaded = true
  } catch (e) { /* 加载失败沿用默认城市，不阻断页面 */ }
  return cityState.meta
}

let initPromise = null
// 首屏初始化：优先恢复手选城市，否则走服务端 IP 定位（绝不用默认城市顶替真实当前城市），最后才回落默认城市
export function initCity() {
  if (initPromise) return initPromise
  initPromise = (async () => {
    await ensureCityMeta()
    const saved = readSavedCity()
    const known = cityState.meta.cities || []
    if (saved && (!known.length || known.some(c => c.name === saved))) {
      cityState.current = cityLabel(saved)
      cityState.quality = 'manual'
      cityState.source = 'city'
      cityState.initialized = true
      return cityState.current
    }
    try {
      const r = await api.get('/geo/ip-locate')
      if (r && r.city) {
        syncOrigin({ city: r.city, source: r.source, quality: r.quality || 'ip' })
        if (cityState.current) return cityState.current
      }
    } catch (e) { /* 定位失败回落后台默认城市 */ }
    cityState.current = cityLabel(cityState.meta.default_city)
    cityState.quality = 'default'
    cityState.source = 'default'
    cityState.initialized = true
    return cityState.current
  })()
  return initPromise
}
