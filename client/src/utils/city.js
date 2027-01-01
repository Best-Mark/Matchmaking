import { reactive } from 'vue'
import { api } from '../api'

// 城市选择唯一真相源：PC 顶栏与 H5 发现页共用同一份状态，切换后由订阅方刷新数据
export const cityState = reactive({
  current: '',
  quality: '',
  source: '',
  open: false,
  meta: { cities: [], radius_options: [1, 3, 5, 10, 50], default_city: '成都', nearby_max_km: 50 }
})

const listeners = new Set()
export function onCityChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function openCitySheet() { cityState.open = true }
// 展示兜底：外部定位可能残留英文/拼音名，按后台城市库归一为中文，绝不把拼音显示在界面上
export function cityLabel(name) {
  const raw = String(name || '').trim()
  if (!raw) return cityState.meta.default_city || '成都'
  if (/[\u4e00-\u9fa5]/.test(raw)) return raw
  const key = raw.toUpperCase().replace(/\s+/g, '')
  const hit = (cityState.meta.cities || []).find(c =>
    String(c.py || '').toUpperCase() === key || String(c.code || '').toUpperCase() === key || String(c.name || '') === raw)
  return hit ? hit.name : (cityState.meta.default_city || '成都')
}
export function setCityMeta(meta) {
  if (meta && typeof meta === 'object') cityState.meta = Object.assign({}, cityState.meta, meta)
}
// 服务端自动定位结果只更新展示，不触发重复加载
export function syncOrigin(origin) {
  if (!origin) return
  cityState.current = origin.city ? cityLabel(origin.city) : cityState.current
  cityState.quality = origin.quality || ''
  cityState.source = origin.source || ''
}
// 用户手选城市：更新状态并通知订阅方重新拉取
export function applyCity(c) {
  if (!c || !c.name) return
  cityState.current = c.name
  cityState.quality = 'manual'
  cityState.source = 'city'
  cityState.open = false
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
