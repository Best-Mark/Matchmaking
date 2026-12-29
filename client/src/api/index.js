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
    if (res.status === 401 && !opts.silentAuth && !opts.noRedirect) {
      const hadToken = !!token
      if (hadToken) { clearToken(); saveUser(null) }
      loginPrompt.message = hadToken ? '登录已过期，请重新登录' : (data.error || '请先登录后继续')
      loginPrompt.open = true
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
