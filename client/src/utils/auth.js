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

export function currentUser() {
  try { return JSON.parse(sessionStorage.getItem('mm_user') || 'null') } catch (e) { return null }
}
export function saveUser(u) {
  try { sessionStorage.setItem('mm_user', JSON.stringify(u)) } catch (e) {}
  authVersion.value++
}
