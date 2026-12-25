import { ref } from 'vue'
import { api } from '../api'
import { getToken } from './auth'

// 全局未读数状态：顶部铃铛、PC 顶栏、我的页共用同一份真相源
export const unread = ref(0)

export async function refreshUnread() {
  if (!getToken()) { unread.value = 0; return }
  try {
    // 读操作失败沿用旧值，不打扰用户
    const r = await api.get('/notifications/unread-count', { silentAuth: true })
    unread.value = (r && r.unread_count) || 0
  } catch (e) { /* 读操作兜底 */ }
}

export async function markAllRead() {
  await api.post('/notifications/read-all')
  unread.value = 0
}

export async function markRead(id) {
  const r = await api.post('/notifications/read', { id })
  unread.value = (r && r.unread_count) || 0
  return r
}
