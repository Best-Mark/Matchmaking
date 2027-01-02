<template>
  <div class="page">
    <div class="row-between" style="align-items:center;gap:10px">
      <h2 class="title">圈层广场</h2>
      <button class="btn btn-sm btn-ghost" :disabled="busy" @click="openCitySheet">⌖ {{ cityState.current }} ▾</button>
    </div>
    <div class="tabs">
      <button class="tab" :class="{ active: scope === 'local' }" @click="switchScope('local')">{{ cityState.current }}</button>
      <button class="tab" :class="{ active: scope === 'all' }" @click="switchScope('all')">全部地区</button>
    </div>
    <div v-if="guest" class="card row-between" style="flex-wrap:wrap">
      <div class="muted" style="flex:1;min-width:180px">游客可浏览广场动态，登录后即可发布与点赞</div>
      <router-link to="/login?redirect=/feed" class="btn btn-sm">登录 / 注册</router-link>
    </div>
    <div v-else class="card">
      <textarea v-model.trim="content" class="input" style="min-height:70px" placeholder="分享真实生活、兴趣与日常…"></textarea>
      <button class="btn btn-sm" style="margin-top:8px" :disabled="posting || busy" @click="publish">{{ posting ? '发布中…' : '发布动态' }}</button>
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!items.length" class="empty">{{ scope === 'local' ? cityState.current + '暂无动态，可切换「全部地区」看看' : '暂无动态' }}</div>
    <div v-for="m in items" :key="m.id" class="card">
      <div class="row">
        <div class="avatar">{{ (m.author?.nickname || '?').slice(0, 1) }}</div>
        <div>
          <div style="font-weight:600">{{ m.author?.nickname || '用户' }}
            <span v-if="scope === 'all' && m.city" class="tag tag-gray" style="margin-left:4px">{{ m.city }}</span>
            <span v-else-if="scope === 'local'" class="tag tag-gray" style="margin-left:4px">同城</span>
          </div>
          <div class="muted">{{ m.created_at.slice(0, 16).replace('T', ' ') }}</div>
        </div>
      </div>
      <p style="margin:10px 0">{{ m.content }}</p>
      <button class="btn btn-ghost btn-sm" :disabled="busyId === m.id" @click="like(m)">{{ m.liked ? '♥' : '♡' }} {{ m.like_count }}</button>
    </div>
    <CityPicker v-model:open="cityState.open" :cities="cityState.meta.cities || []"
      :current="cityState.current" @pick="applyCity" />
  </div>
</template>
<script setup>
import { ref, computed, onMounted, onUnmounted, inject } from 'vue'
import { api, requireLogin } from '../api'
import { getToken } from '../utils/auth'
import { cityState, openCitySheet, applyCity, initCity, onCityChange } from '../utils/city'
import CityPicker from '../components/CityPicker.vue'
const toast = inject('toast')
const guest = computed(() => !getToken())
const items = ref([]), content = ref(''), posting = ref(false), busyId = ref('')
const scope = ref('local'), loading = ref(false), busy = ref(false)
let offCity = null
async function load() {
  if (loading.value) return
  loading.value = true
  try {
    const r = await api.get('/feed', { scope: scope.value, city: scope.value === 'local' ? cityState.current : '' })
    items.value = r.items || []
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
function switchScope(s) {
  if (scope.value === s) return
  scope.value = s
  load()
}
async function publish() {
  if (posting.value || !content.value) return
  posting.value = true
  try { await api.post('/feed', { content: content.value }); content.value = ''; toast('已发布'); await load() }
  catch (e) { toast(e.message) }
  finally { posting.value = false }
}
async function like(m) {
  if (guest.value) return requireLogin('登录后可点赞动态')
  if (busyId.value) return
  busyId.value = m.id
  try { const r = await api.post('/feed/' + m.id + '/like'); m.liked = r.liked; m.like_count = r.like_count }
  catch (e) { toast(e.message) }
  finally { busyId.value = '' }
}
onMounted(async () => {
  busy.value = true
  offCity = onCityChange(() => { if (scope.value === 'local') load() })
  try { await initCity() } finally { busy.value = false }
  await load()
})
onUnmounted(() => { if (offCity) offCity() })
</script>
