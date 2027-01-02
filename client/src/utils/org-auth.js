// 机构管理员会话与 C 端用户会话完全隔离，避免两类令牌互相覆盖
const KEY = 'mm_org_token'
const USER_KEY = 'mm_org_user'
export function getOrgToken() {
  try { return sessionStorage.getItem(KEY) || '' } catch (e) { return '' }
}
export function setOrgToken(t) {
  try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY) } catch (e) {}
}
export function clearOrg() {
  setOrgToken('')
  try { sessionStorage.removeItem(USER_KEY) } catch (e) {}
}
export function getOrgUser() {
  try { return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null') } catch (e) { return null }
}
export function saveOrgUser(org) {
  try { if (org) sessionStorage.setItem(USER_KEY, JSON.stringify(org)); else sessionStorage.removeItem(USER_KEY) } catch (e) {}
}
