import { reactive, ref } from 'vue'
import { api } from '../api'
import { getToken } from './auth'

// 全局未读数状态：顶部铃铛、PC 顶栏、通知中心分类角标共用同一份真相源
export const unread = ref(0)
export const unreadByCategory = reactive({ interaction: 0, arrangement: 0, finance: 0, system: 0 })

function applyBreakdown(r) {
  unread.value = (r && r.unread_count) || 0
  const map = (r && r.by_category) || {}
  for (const k of Object.keys(unreadByCategory)) unreadByCategory[k] = map[k] || 0
}

export async function refreshUnread() {
  if (!getToken()) { applyBreakdown(null); return }
  try {
    // 读操作失败沿用旧值，不打扰用户
    const r = await api.get('/notifications/unread-count', { silentAuth: true })
    applyBreakdown(r)
  } catch (e) { /* 读操作兜底 */ }
}

export async function markAllRead() {
  applyBreakdown(await api.post('/notifications/read-all'))
}

export async function markRead(id) {
  const r = await api.post('/notifications/read', { id })
  applyBreakdown(r)
  return r
}
