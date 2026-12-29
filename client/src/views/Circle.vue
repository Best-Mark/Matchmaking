<template>
  <div class="page">
    <h2 class="title">相亲团</h2>
    <div class="row" style="margin-bottom:12px">
      <router-link to="/earnings" class="btn btn-sm btn-ghost">我的收益 ›</router-link>
    </div>
    <div class="card">
      <div class="row-between"><span class="muted">我的红娘邀请码</span><strong>{{ inviteCode || '—' }}</strong></div>
      <div class="muted" style="margin-top:6px">相亲者注册绑定此邀请码即加入你的相亲团，可跟踪资料、实名、付费与面约进度；下级红娘入驻与订单收益在「我的收益」中结算。</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:10px" :disabled="busy" @click="share">{{ busy ? '复制中…' : '复制邀请链接' }}</button>
    </div>
    <div class="grid3">
      <div class="card"><div class="muted">名下相亲者</div><strong style="font-size:22px">{{ stats.total || 0 }}</strong></div>
      <div class="card"><div class="muted">已实名</div><strong style="font-size:22px">{{ stats.verified || 0 }}</strong></div>
      <div class="card"><div class="muted">已付费</div><strong style="font-size:22px">{{ stats.paid || 0 }}</strong></div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">团成员与注册进度</h3>
      <div class="row" style="margin:10px 0;flex-wrap:wrap">
        <BottomSelect v-model="stage" :options="progressOptions" style="width:160px" />
        <input v-model.trim="keyword" class="input" placeholder="昵称/手机号" style="flex:1;min-width:140px" @keyup.enter="load" />
        <button class="btn btn-sm" :disabled="busy" @click="load">查询</button>
      </div>
      <div class="muted" style="margin-bottom:10px">共 {{ total || 0 }} 人 · 已填资料 {{ stats.profile || 0 }} · 已表达中意 {{ stats.interested || 0 }} · 已安排约见 {{ stats.arranged || 0 }} · 已面约 {{ stats.met || 0 }}</div>
      <div v-if="!items.length" class="empty">暂无团成员，把邀请链接发给相亲者即可加入</div>
      <div v-for="c in items" :key="c.user_id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ c.nickname || '未设置昵称' }}</strong><span class="tag">{{ c.progress_label }}</span></div>
        <div class="muted" style="margin:4px 0">{{ c.phone }} · 注册 {{ (c.reg_at || '').slice(0, 10) }} · 资料完整度 {{ c.completeness || 0 }}%{{ c.city ? ' · ' + c.city : '' }}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px">
          <span v-for="s in stepOptions" :key="s.value" class="tag" :class="c.steps && c.steps[s.value] ? '' : 'tag-gray'">{{ s.label }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const busy = ref(false), inviteCode = ref(''), stats = ref({}), total = ref(0), items = ref([])
const stage = ref(''), keyword = ref('')
const progressOptions = [
  { value: '', label: '全部进度' }, { value: 'registered', label: '已注册' }, { value: 'profile', label: '已填资料' },
  { value: 'verified', label: '已实名' }, { value: 'paid', label: '已付费' },
  { value: 'interested', label: '已表达中意' }, { value: 'arranged', label: '已安排约见' }, { value: 'met', label: '已面约' }
]
const stepOptions = progressOptions.slice(1)
function apply(r) {
  items.value = r.items || []
  total.value = r.total || 0
  stats.value = r.stats || {}
}
async function load() {
  try {
    apply(await api.get('/match/workbench/invitees', { stage: stage.value, keyword: keyword.value }))
  } catch (e) { toast(e.message) }
}
async function share() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.get('/auth/invite-code', { silentAuth: true })
    inviteCode.value = r.code || inviteCode.value
    const url = (r.origin || location.origin) + '/login?invite=' + r.code
    if (navigator.clipboard) await navigator.clipboard.writeText(url)
    toast('邀请链接已复制：' + url)
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => {
  try {
    const d = await api.get('/auth/distribution')
    inviteCode.value = d.invite_code || ''
  } catch (e) { /* 邀请码取不到仍可由分享接口补齐 */ }
  await load()
})
</script>
