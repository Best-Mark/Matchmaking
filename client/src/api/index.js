import { reactive } from 'vue'
import { getToken, clearToken, saveUser } from '../utils/auth'

// 按需登录引导：游客触发写操作时弹底部弹层，不强制踢去登录页
export const loginPrompt = reactive({ open: false, message: '' })
export function requireLogin(message = '登录后即可解锁清晰照片、表达中意与参与约见') {
  if (getToken()) return
  loginPrompt.message = message
  loginPrompt.open = true
}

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
    // 401 统一清会话只针对「令牌失效」，登录接口密码错误绝不踢掉当前已登录态
    const isAuthEntry = path.startsWith('/auth/login') || path.startsWith('/auth/register')
    if (res.status === 401 && !opts.silentAuth && !opts.noRedirect && !isAuthEntry) {
      const expired = data.code === 'TOKEN_EXPIRED'
      if (expired && token) { clearToken(); saveUser(null) }
      loginPrompt.message = expired ? '登录已过期，请重新登录' : (data.error || '请先登录后继续')
      loginPrompt.open = true
    }
    const err = new Error(data.error || '请求失败（' + res.status + '）')
    err.status = res.status
    err.code = data.code || ''
    throw err
  }
  return data
}

const OPTION_KEYS = ['silentAuth', 'noRedirect']
function splitOpts(paramsOrOpts, opts) {
  const isOptions = o => o && typeof o === 'object' && OPTION_KEYS.some(k => k in o) &&
    Object.keys(o).every(k => OPTION_KEYS.includes(k))
  if (isOptions(paramsOrOpts)) return { params: null, opts: Object.assign({}, paramsOrOpts, opts || {}) }
  return { params: paramsOrOpts || null, opts: opts || {} }
}
function queryOf(params) {
  if (!params || typeof params !== 'object') return ''
  const q = new URLSearchParams()
  for (const k of Object.keys(params)) {
    const v = params[k]
    if (v === undefined || v === null || v === '') continue
    q.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  const s = q.toString()
  return s ? '?' + s : ''
}

export const api = {
  // 支持 api.get(path, queryParams, opts) 与 api.get(path, opts) 两种调用
  get: (p, paramsOrOpts, opts) => {
    const s = splitOpts(paramsOrOpts, opts)
    return request('GET', p + queryOf(s.params), undefined, s.opts)
  },
  post: (p, b, o) => request('POST', p, b, o),
  put: (p, b, o) => request('PUT', p, b, o),
  del: (p, paramsOrOpts, opts) => {
    const s = splitOpts(paramsOrOpts, opts)
    return request('DELETE', p + queryOf(s.params), undefined, s.opts)
  }
}

// 本地图片上传：浏览器读为 dataUrl → /api/upload 服务端归一化并返回站内 URL
export function uploadImage(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('请选择图片'))
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = async () => {
      try {
        const r = await api.post('/upload', { dataUrl: reader.result })
        if (!r.url) throw new Error('上传未返回图片地址')
        resolve(r.url)
      } catch (e) { reject(e) }
    }
    reader.readAsDataURL(file)
  })
}
