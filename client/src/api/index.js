import { getToken, clearToken, saveUser } from '../utils/auth'

// 域名零写死：同源 /api 走当前动态域名（生产由服务端反代同一域名）
export async function request(method, path, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers.Authorization = 'Bearer ' + token
  if (opts.silentAuth) headers['X-Silent-Auth'] = '1'

  let res
  try {
    res = await fetch('/api' + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } catch (e) {
    throw new Error('网络异常，请检查连接后重试')
  }
  let data = null
  try { data = await res.json() } catch (e) { data = {} }
  if (!res.ok) {
    if (res.status === 401 && !opts.silentAuth && !opts.noRedirect) {
      clearToken()
      saveUser(null)
      if (location.pathname !== '/login') {
        location.href = '/login?redirect=' + encodeURIComponent(location.pathname + location.search)
      }
    }
    const err = new Error(data.error || '请求失败（' + res.status + '）')
    err.status = res.status
    err.code = data.code || ''
    throw err
  }
  return data
}

export const api = {
  get: (p, o) => request('GET', p, undefined, o),
  post: (p, b, o) => request('POST', p, b, o),
  put: (p, b, o) => request('PUT', p, b, o),
  del: (p, o) => request('DELETE', p, undefined, o)
}
