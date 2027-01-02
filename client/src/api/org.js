import { getOrgToken, clearOrg } from '../utils/org-auth'

// 机构独立 API：仅带机构令牌，绝不混入用户令牌或触发 C 端登录引导
export async function orgRequest(method, path, body) {
  const token = getOrgToken()
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  let res
  try {
    res = await fetch('/api/org' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch (e) { throw new Error('网络异常，请检查连接后重试') }
  let data = null
  try { data = await res.json() } catch (e) { data = {} }
  if (!res.ok) {
    if (res.status === 401 && token) clearOrg()
    const err = new Error(data.error || '请求失败（' + res.status + '）')
    err.status = res.status
    throw err
  }
  return data
}
