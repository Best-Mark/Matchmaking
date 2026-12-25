<template>
  <div class="page">
    <div class="row-between" style="margin-bottom:12px">
      <h2 class="title">通知中心</h2>
      <button v-if="unread > 0" class="btn btn-ghost btn-sm" :disabled="busy" @click="readAll">{{ busy ? '处理中…' : '全部已读' }}</button>
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!items.length" class="card empty">暂无通知</div>
    <div v-else class="card">
      <div v-for="n in items" :key="n.id" class="nt-item" :class="{ unread: !n.read }" @click="open(n)">
        <div class="row-between">
          <strong>{{ n.title }}</strong>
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
import { unread, refreshUnread, markAllRead, markRead } from '../utils/notifications'
const router = useRouter(), toast = inject('toast')
const items = ref([]), loading = ref(true), busy = ref(false)
async function load() {
  loading.value = true
  try {
    const r = await api.get('/notifications')
    items.value = r.items || []
    unread.value = r.unread_count || 0
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function readAll() {
  if (busy.value) return
  busy.value = true
  try { await markAllRead(); items.value.forEach(n => { n.read = true }); toast('已全部标为已读') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function open(n) {
  try {
    if (!n.read) { await markRead(n.id); n.read = true }
    if (n.link) router.push(n.link)
  } catch (e) { toast(e.message) }
}
onMounted(load)
</script>
<style scoped>
.nt-item { position: relative; padding:12px 0; border-bottom:1px solid var(--t-line); cursor:pointer; }
.nt-item:last-child { border-bottom:0; }
.nt-item.unread strong { color:var(--t-accent); }
.nt-dot { position:absolute; left:-12px; top:18px; width:7px; height:7px; border-radius:50%; background:var(--t-accent); }
</style>
