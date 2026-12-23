const KEY = 'mm_token'

export function getToken() {
  try { return localStorage.getItem(KEY) || '' } catch (e) { return '' }
}
export function setToken(t) {
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY) } catch (e) {}
}
export function clearToken() { setToken('') }

export function currentUser() {
  try { return JSON.parse(sessionStorage.getItem('mm_user') || 'null') } catch (e) { return null }
}
export function saveUser(u) {
  try { sessionStorage.setItem('mm_user', JSON.stringify(u)) } catch (e) {}
}
