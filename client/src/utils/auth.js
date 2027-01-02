import { ref } from 'vue'

const KEY = 'mm_token'
// 登录态版本号：任何 token/用户变更都递增，供导航与铃铛等 computed 建立响应式依赖（登录后免硬刷新）
export const authVersion = ref(0)

export function getToken() {
  try { return localStorage.getItem(KEY) || '' } catch (e) { return '' }
}
export function setToken(t) {
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY) } catch (e) {}
  authVersion.value++
}
export function clearToken() { setToken('') }
// 第三方 OAuth 回调以 #token= 回跳：先确定性地落 token 并清 hash，再交给路由，避免与 vue-router 导航竞态
export function consumeHashToken() {
  try {
    const m = (location.hash || '').match(/(?:^|#|&)token=([^&]+)/)
    if (!m || !m[1]) return false
    setToken(decodeURIComponent(m[1]))
    history.replaceState(null, '', location.pathname + location.search)
    return true
  } catch (e) { return false }
}

export function currentUser() {
  try { return JSON.parse(sessionStorage.getItem('mm_user') || 'null') } catch (e) { return null }
}
export function saveUser(u) {
  try { sessionStorage.setItem('mm_user', JSON.stringify(u)) } catch (e) {}
  authVersion.value++
}
