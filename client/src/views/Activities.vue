<template>
  <div class="page">
    <h2 class="title">线下相亲活动</h2>
    <div class="tabs">
      <button class="tab" :class="{ active: tab === 'list' }" :disabled="busy" @click="tab = 'list'">近期活动</button>
      <button class="tab" :class="{ active: tab === 'mine' }" :disabled="busy" @click="tab = 'mine'">我的报名</button>
    </div>
    <div v-if="loadError" class="card"><div class="muted" style="color:var(--t-accent)">{{ loadError }}</div><button class="btn btn-sm btn-ghost" style="margin-top:8px" @click="load">重新加载</button></div>
    <template v-else>
      <div v-if="!shown.length" class="empty">暂无活动，可关注后续场次</div>
      <div v-for="a in shown" :key="a.id" class="card">
        <div class="row-between">
          <strong>{{ a.title }}</strong>
          <span class="tag">{{ a.signed ? '已报名' : (a.signup_count >= a.capacity ? '已满' : '可报名') }}</span>
        </div>
        <div class="muted" style="margin-top:6px">{{ [a.city, a.address].filter(Boolean).join(' · ') || '地点待公布' }}</div>
        <div class="muted">{{ a.start_at || '时间待公布' }} · 报名 {{ a.signup_count }}/{{ a.capacity }} · 已签到 {{ a.checkin_count }} · 互选 {{ a.mutual_count }} 对</div>
        <div v-if="a.fee_cents > 0" class="muted">活动费用 ¥{{ (a.fee_cents / 100).toFixed(2) }}</div>
        <div class="row" style="margin-top:10px;flex-wrap:wrap">
          <button class="btn btn-sm" :disabled="busy" @click="openDetail(a)">查看详情 / 参与 ›</button>
          <button v-if="!a.signed && a.signup_count < a.capacity" class="btn btn-sm btn-ghost" :disabled="busy" @click="signup(a)">立即报名</button>
        </div>
      </div>
    </template>

    <template v-if="detailOpen">
      <div class="mask"></div>
      <div class="sheet act-sheet">
        <div class="row-between" style="margin-bottom:8px"><strong>{{ detail.activity?.title || '活动详情' }}</strong><button class="btn btn-ghost btn-sm" :disabled="busy" @click="detailOpen = false">关闭</button></div>
        <div class="muted" style="margin-bottom:10px">{{ [detail.activity?.city, detail.activity?.address].filter(Boolean).join(' · ') }} · {{ detail.activity?.start_at || '时间待公布' }}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">
          <button v-if="!detail.my_signup" class="btn btn-sm" :disabled="busy" @click="signup(detail.activity)">报名活动</button>
          <button v-else-if="!detail.my_signup.checked_in" class="btn btn-sm" :disabled="busy" @click="checkin('')">现场签到</button>
          <template v-else>
            <span class="tag">已签到</span>
            <span v-if="detail.my_signup.heart_user_id" class="muted">已填写心动意向：{{ peerName(detail.my_signup.heart_user_id) }}</span>
          </template>
        </div>
        <div v-if="detail.my_signup && detail.my_signup.checked_in && !detail.my_signup.heart_user_id" class="field">
          <label>填写心动意向（双方互选成功后由红娘协助建联）</label>
          <BottomSelect v-model="heartTarget" :options="heartOptions" placeholder="选择一位现场嘉宾" />
          <button class="btn btn-sm" style="margin-top:8px;width:100%" :disabled="busy || !heartTarget" @click="checkin(heartTarget)">提交心动意向</button>
        </div>

        <h3 class="title" style="font-size:15px;margin-top:14px">现场嘉宾（仅展示已签到成员）</h3>
        <div v-if="!checkedIn.length" class="muted">暂无已签到嘉宾</div>
        <div v-for="s in checkedIn" :key="s.user_id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
          <div><strong>{{ s.nickname || '嘉宾' }}</strong><div class="muted">{{ s.age || '?' }}岁 · {{ s.city || '—' }} · {{ s.education || '—' }}</div></div>
          <span v-if="s.user_id === detail.my_signup?.user_id" class="tag">我</span>
        </div>

        <h3 class="title" style="font-size:15px;margin-top:14px">心动互选（{{ detail.mutual?.length || 0 }} 对）</h3>
        <div v-if="!detail.mutual?.length" class="muted">暂无互选成功组合</div>
        <div v-for="m in detail.mutual || []" :key="m.user_a + '_' + m.user_b" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
          <div><strong>{{ m.user_a_name }} ↔ {{ m.user_b_name }}</strong><div class="muted">{{ m.followed_up ? '已建联回访' : '待红娘建联回访' }}</div></div>
          <button v-if="isStaff && !m.followed_up" class="btn btn-sm btn-ghost" :disabled="busy" @click="followup(m)">建联并回访</button>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { api } from '../api'
import { currentUser, authVersion } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const tab = ref('list'), items = ref([]), detail = ref({}), detailOpen = ref(false), heartTarget = ref('')
const busy = ref(false), loadError = ref('')
const isStaff = computed(() => { void authVersion.value; const u = currentUser(); return u && (u.role === 'matchmaker' || u.is_admin) })
const shown = computed(() => tab.value === 'mine' ? items.value.filter(a => a.signed) : items.value)
const checkedIn = computed(() => (detail.value.signups || []).filter(s => s.checked_in))
const heartOptions = computed(() => checkedIn.value.filter(s => s.user_id !== detail.value.my_signup?.user_id)
  .map(s => ({ value: s.user_id, label: s.nickname || s.user_id })))
function peerName(id) { return (detail.value.signups || []).find(s => s.user_id === id)?.nickname || id }
async function load() {
  loadError.value = ''
  try { items.value = (await api.get('/match/activities')).items || [] }
  catch (e) { loadError.value = '加载失败：' + e.message }
}
async function openDetail(a) {
  if (busy.value) return
  busy.value = true
  try { detail.value = await api.get('/match/activities/' + a.id); heartTarget.value = ''; detailOpen.value = true }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function reloadDetail(id) {
  detail.value = await api.get('/match/activities/' + id)
  heartTarget.value = ''
  await load()
}
async function signup(a) {
  if (busy.value || !a) return
  busy.value = true
  try { await api.post('/match/activities/' + a.id + '/signup', {}); toast('报名成功，开场后记得现场签到'); await reloadDetail(a.id) }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function checkin(heartUserId) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/match/activities/' + detail.value.activity.id + '/checkin', { heart_user_id: heartUserId })
    toast(heartUserId ? '心动意向已提交' : '签到成功')
    await reloadDetail(detail.value.activity.id)
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function followup(m) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/match/activities/' + detail.value.activity.id + '/followup', { user_a: m.user_a, user_b: m.user_b })
    toast('已建立中意单并标记回访')
    await reloadDetail(detail.value.activity.id)
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<style scoped>
.act-sheet { max-height: 82vh; overflow-y: auto; }
</style>
