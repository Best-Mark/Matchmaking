<template>
  <div class="page">
    <h2 class="title">红娘工作台</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k; load()">{{ t.label }}</button>
    </div>
    <div v-if="tab === 'verifications'" class="card">
      <div v-if="!verifs.length" class="empty">暂无待审核认证</div>
      <div v-for="v in verifs" :key="v.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ v.user?.nickname || v.user_id }}</strong><span class="tag">{{ v.type }}</span></div>
        <div class="muted" style="margin:4px 0">{{ v.real_name }} {{ v.id_no_mask }} · {{ v.material_url || '无材料' }}</div>
        <div v-if="v.provider_result" class="muted">外部核验：{{ v.provider_result }}</div>
        <div class="row" style="margin-top:8px">
          <button class="btn btn-sm" :disabled="busy" @click="review(v, 'approved')">通过</button>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="review(v, 'rejected')">驳回</button>
        </div>
      </div>
    </div>
    <div v-else-if="tab === 'crm'" class="card">
      <div class="row" style="margin-bottom:10px">
        <BottomSelect v-model="stage" :options="stageOptions" style="width:160px" />
        <button class="btn btn-sm" @click="load">查询</button>
      </div>
      <div v-for="c in crm" :key="c.user_id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ c.nickname }}</strong><span class="tag">{{ c.stage_label }}</span></div>
        <div class="muted">{{ c.phone }} · 标签：{{ (c.internal_tags || []).join('、') || '无' }}</div>
        <div class="row" style="margin-top:8px;flex-wrap:wrap">
          <button class="btn btn-sm btn-ghost" @click="setStage(c.user_id, 'paid')">标记付费</button>
          <button class="btn btn-sm btn-ghost" @click="setStage(c.user_id, 'met')">标记见面</button>
          <button class="btn btn-sm btn-ghost" @click="editTags(c)">编辑标签</button>
        </div>
      </div>
    </div>
    <div v-else-if="tab === 'candidates'" class="card">
      <div v-if="!cands.length" class="empty">暂无候选</div>
      <div v-for="c in cands" :key="c.user_id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <div><strong>{{ c.nickname }}</strong> <span class="muted">{{ c.age }}岁 · {{ c.city }} · {{ c.education }} · {{ c.occupation }}</span></div>
        <button class="btn btn-sm" @click="introUser = c.user_id">牵线</button>
      </div>
    </div>
    <div v-else-if="tab === 'intros'" class="card">
      <div class="field"><label>牵线对象 A (user_id)</label><input v-model.trim="introUser" /></div>
      <div class="field"><label>牵线对象 B (user_id)</label><input v-model.trim="introB" /></div>
      <div class="field"><label>推荐语</label><input v-model.trim="introText" placeholder="红娘觉得你们很契合…" /></div>
      <button class="btn btn-sm" :disabled="busy" @click="createIntro">发起牵线</button>
      <div style="margin-top:14px">
        <div v-for="i in intros" :key="i.id" class="muted" style="padding:6px 0;border-top:1px solid var(--t-line)">{{ i.user_a }} ↔ {{ i.user_b }} · {{ i.status }} · {{ i.card_text }}</div>
      </div>
    </div>
    <div v-else-if="tab === 'activities'" class="card">
      <div class="field"><label>活动标题</label><input v-model.trim="act.title" /></div>
      <div class="field"><label>城市 / 地址</label><div class="row"><input v-model.trim="act.city" placeholder="城市" /><input v-model.trim="act.address" placeholder="地址" /></div></div>
      <div class="field"><label>开始时间</label><input v-model.trim="act.start_at" placeholder="2026-12-30 14:00" /></div>
      <button class="btn btn-sm" :disabled="busy" @click="createAct">发布线下相亲局</button>
      <div style="margin-top:14px">
        <div v-for="a in acts" :key="a.id" class="row-between" style="padding:8px 0;border-top:1px solid var(--t-line)"><span>{{ a.title }} · {{ a.city }}</span><span class="muted">{{ a.signup_count }}/{{ a.capacity }} 人</span></div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const tabs = [
  { k: 'verifications', label: '认证审核' }, { k: 'crm', label: 'CRM 客户' },
  { k: 'candidates', label: '推荐候选' }, { k: 'intros', label: '牵线' }, { k: 'activities', label: '线下活动' }
]
const tab = ref('verifications'), busy = ref(false), verifs = ref([]), crm = ref([]), cands = ref([]), intros = ref([]), acts = ref([])
const stage = ref(''), stageOptions = [{ value: '', label: '全部阶段' }, 'registered', 'active', 'paid', 'matched', 'met', 'deal', 'lost']
const introUser = ref(''), introB = ref(''), introText = ref('')
const act = ref({ title: '', city: '', address: '', start_at: '' })
async function load() {
  try {
    if (tab.value === 'verifications') verifs.value = (await api.get('/match/workbench/verifications')).items || []
    if (tab.value === 'crm') crm.value = (await api.get('/match/workbench/crm', { stage: stage.value || undefined })).items || []
    if (tab.value === 'candidates') cands.value = (await api.get('/match/workbench/candidates')).items || []
    if (tab.value === 'intros') intros.value = (await api.get('/match/workbench/intros')).items || []
    if (tab.value === 'activities') acts.value = (await api.get('/match/activities')).items || []
  } catch (e) { toast(e.message) }
}
async function review(v, decision) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/match/workbench/verifications/' + v.id + '/review', { decision }); toast('已' + (decision === 'approved' ? '通过' : '驳回')); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setStage(id, st) {
  try { await api.put('/match/workbench/crm/' + id, { stage: st }); toast('已更新'); load() }
  catch (e) { toast(e.message) }
}
async function editTags(c) {
  const val = prompt('内部标签（逗号分隔，仅红娘可见）', (c.internal_tags || []).join(','))
  if (val == null) return
  try { await api.put('/match/workbench/crm/' + c.user_id, { internal_tags: val.split(/[,，]/).map(s => s.trim()).filter(Boolean) }); load() }
  catch (e) { toast(e.message) }
}
async function createIntro() {
  if (busy.value || !introUser.value || !introB.value) return toast('请填写双方 user_id')
  busy.value = true
  try { await api.post('/match/workbench/intros', { user_a: introUser.value, user_b: introB.value, card_text: introText.value }); toast('牵线已发出'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function createAct() {
  if (busy.value || !act.value.title) return toast('请填写活动标题')
  busy.value = true
  try { await api.post('/match/activities', act.value); toast('活动已发布'); act.value = { title: '', city: '', address: '', start_at: '' }; load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
