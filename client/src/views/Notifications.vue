<template>
  <div class="page">
    <div class="row-between" style="margin-bottom:12px">
      <h2 class="title">通知中心</h2>
      <button v-if="unread > 0" class="btn btn-ghost btn-sm" :disabled="busy" @click="readAll">{{ busy ? '处理中…' : '全部已读' }}</button>
    </div>
    <div class="nt-tabs">
      <button v-for="t in tabs" :key="t.key" class="tab" :class="{ active: category === t.key }" @click="switchCategory(t.key)">
        {{ t.label }}<span v-if="countOf(t.key) > 0" class="nt-badge">{{ countOf(t.key) > 99 ? '99+' : countOf(t.key) }}</span>
      </button>
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!items.length" class="card empty">{{ category ? '该分类暂无通知' : '暂无通知' }}</div>
    <div v-else class="card">
      <div v-for="n in items" :key="n.id" class="nt-item" :class="{ unread: !n.read }" @click="open(n)">
        <div class="row-between">
          <div>
            <strong>{{ n.title }}</strong>
            <span v-if="n.important" class="tag" style="margin-left:6px">需关注</span>
            <span v-else class="tag tag-gray" style="margin-left:6px">{{ n.category_label }}</span>
          </div>
          <span class="muted" style="font-size:12px">{{ (n.created_at || '').slice(5, 16).replace('T', ' ') }}</span>
        </div>
        <div v-if="n.body" class="muted" style="margin-top:4px">{{ n.body }}</div>
        <div v-if="!n.read" class="nt-dot"></div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { unread, unreadByCategory, refreshUnread, markAllRead, markRead } from '../utils/notifications'
const router = useRouter(), toast = inject('toast')
const tabs = [
  { key: '', label: '全部' },
  { key: 'interaction', label: '互动消息' },
  { key: 'arrangement', label: '约见服务' },
  { key: 'finance', label: '账务与订单' },
  { key: 'system', label: '系统通知' }
]
const items = ref([]), category = ref(''), loading = ref(true), busy = ref(false)
function countOf(key) { return key ? (unreadByCategory[key] || 0) : unread.value }
async function load() {
  loading.value = true
  try {
    const r = await api.get('/notifications', category.value ? { category: category.value } : {})
    items.value = r.items || []
    unread.value = r.unread_count || 0
    Object.assign(unreadByCategory, r.by_category || {})
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
function switchCategory(key) {
  if (category.value === key) return
  category.value = key
  load()
}
async function readAll() {
  if (busy.value) return
  busy.value = true
  try { await markAllRead(); items.value.forEach(n => { n.read = true; n.important = false }); toast('已全部标为已读') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function open(n) {
  try {
    if (!n.read) { await markRead(n.id); n.read = true; n.important = false }
    if (n.link) router.push(n.link)
  } catch (e) { toast(e.message) }
}
onMounted(async () => { await refreshUnread(); await load() })
</script>
<style scoped>
.nt-tabs { display: flex; gap: 8px; overflow-x: auto; padding: 2px 0 12px; }
.nt-tabs .tab { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.nt-badge { min-width: 17px; height: 17px; padding: 0 5px; border-radius: 9px; background: var(--t-accent); color: #fff; font-size: 10px; line-height: 17px; text-align: center; }
.nt-item { position: relative; padding: 12px 0; border-bottom: 1px solid var(--t-line); cursor: pointer; }
.nt-item:last-child { border-bottom: 0; }
.nt-item.unread strong { color: var(--t-accent); }
.nt-dot { position: absolute; left: -12px; top: 18px; width: 7px; height: 7px; border-radius: 50%; background: var(--t-accent); }
</style>
