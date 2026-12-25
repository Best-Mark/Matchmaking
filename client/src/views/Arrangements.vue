<template>
  <div class="page">
    <h2 class="title">中意与面约见</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k">{{ t.label }}</button>
    </div>
    <div v-if="tab === 'interests'" class="card">
      <div v-if="!interests.length" class="empty">暂无中意记录，解锁对方资料后可表达中意</div>
      <div v-for="i in interests" :key="i.id" class="row-between" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div><strong>{{ i.peer?.nickname || '用户' }}</strong><div class="muted">{{ statusLabel(i.status) }} · 红娘：{{ i.matchmaker_a_name || '—' }} / {{ i.matchmaker_b_name || '—' }}</div></div>
        <span class="tag">{{ statusLabel(i.status) }}</span>
      </div>
    </div>
    <div v-else-if="tab === 'arrangements'" class="card">
      <div v-if="!arrs.length" class="empty">暂无面约见安排，红娘确认后会通知双方</div>
      <div v-for="a in arrs" :key="a.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ a.user_a_info?.nickname }} ↔ {{ a.user_b_info?.nickname }}</strong><span class="tag">{{ aStatus(a.status) }}</span></div>
        <div class="muted" style="margin-top:4px">组织红娘：{{ a.matchmaker_a_name || '—' }}{{ a.two_matchmakers ? ' + ' + a.matchmaker_b_name : '' }}</div>
        <div v-if="a.meeting_at" class="muted">时间：{{ a.meeting_at }} · 地点：{{ a.meeting_place }}</div>
        <div v-if="a.feedback_a || a.feedback_b" class="muted">反馈：{{ [a.feedback_a, a.feedback_b].filter(Boolean).join(' / ') }}</div>
      </div>
    </div>
    <div v-else class="card">
      <div v-if="!unlocks.length" class="empty">尚未解锁查看任何资料</div>
      <div v-for="u in unlocks" :key="u.target_id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <span>{{ u.user?.nickname || u.target_id }}</span><span class="muted">{{ u.created_at.slice(0, 10) }}</span>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const tabs = [{ k: 'interests', label: '我的中意' }, { k: 'arrangements', label: '面约见' }, { k: 'unlocks', label: '已解锁资料' }]
const tab = ref('interests'), interests = ref([]), arrs = ref([]), unlocks = ref([])
function statusLabel(s) { return { pending: '待红娘安排', arranging: '红娘组织约见中', met: '已面约', declined: '已结束' }[s] || s }
function aStatus(s) { return { pending: '待红娘确认', confirmed: '红娘已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
onMounted(async () => {
  try {
    interests.value = (await api.get('/access/interests')).items || []
    arrs.value = (await api.get('/access/arrangements')).items || []
    unlocks.value = (await api.get('/profile/unlocks')).items || []
  } catch (e) { toast(e.message) }
})
</script>
