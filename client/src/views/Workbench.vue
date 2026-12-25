<template>
  <div class="page">
    <h2 class="title">红娘工作台</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k; load()">{{ t.label }}</button>
    </div>

    <div v-if="tab === 'interests'" class="card">
      <div v-if="!items.length" class="empty">暂无中意单</div>
      <div v-for="i in items" :key="i.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ i.from_user_info?.nickname }} 中意 {{ i.to_user_info?.nickname }}</strong><span class="tag">{{ i.status }}</span></div>
        <div class="muted" style="margin:4px 0">双方红娘：{{ i.matchmaker_a_name || '—' }} / {{ i.matchmaker_b_name || '—' }}</div>
        <button class="btn btn-sm" :disabled="busy" @click="createArr(i)">发起面约见</button>
      </div>
    </div>

    <div v-else-if="tab === 'arrangements'" class="card">
      <div v-if="!items.length" class="empty">暂无面约见安排</div>
      <div v-for="a in items" :key="a.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ a.user_a_info?.nickname }} ↔ {{ a.user_b_info?.nickname }}</strong><span class="tag">{{ aStatus(a.status) }}</span></div>
        <div class="muted" style="margin:4px 0">组织红娘：{{ a.matchmaker_a_name }}（{{ a.ma_status }}）{{ a.two_matchmakers ? ' + ' + a.matchmaker_b_name + '（' + a.mb_status + '）' : '' }}</div>
        <div v-if="a.meeting_at" class="muted">时间：{{ a.meeting_at }} · 地点：{{ a.meeting_place }}</div>
        <div class="row" style="flex-wrap:wrap;margin-top:8px">
          <button v-if="a.status === 'pending'" class="btn btn-sm" :disabled="busy" @click="confirmArr(a, 'confirmed')">确认接单</button>
          <button v-if="a.status === 'pending'" class="btn btn-sm btn-ghost" :disabled="busy" @click="confirmArr(a, 'declined')">婉拒</button>
          <button v-if="a.status === 'confirmed' || a.status === 'scheduled'" class="btn btn-sm btn-ghost" :disabled="busy" @click="scheduleArr(a)">排定时间地点</button>
          <button v-if="a.status !== 'cancelled' && a.status !== 'met'" class="btn btn-sm btn-ghost" :disabled="busy" @click="finishArr(a)">记录面约反馈</button>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'verifications'" class="card">
      <div v-if="!items.length" class="empty">暂无待人工复核材料</div>
      <div v-for="v in items" :key="v.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ v.user?.nickname || v.user_id }}</strong><span class="tag">{{ v.type }}</span></div>
        <div class="muted" style="margin:4px 0">{{ v.real_name }} {{ v.id_no_mask }} · {{ v.material_url || '无材料' }}</div>
        <div class="row"><button class="btn btn-sm" :disabled="busy" @click="review(v, 'approved')">通过</button><button class="btn btn-sm btn-ghost" :disabled="busy" @click="review(v, 'rejected')">驳回</button></div>
      </div>
    </div>

    <div v-else-if="tab === 'crm'" class="card">
      <div class="row" style="margin-bottom:10px">
        <BottomSelect v-model="stage" :options="stageOptions" style="width:160px" />
        <button class="btn btn-sm" @click="load">查询</button>
      </div>
      <div v-for="c in items" :key="c.user_id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ c.nickname }}</strong><span class="tag">{{ c.stage_label }}</span></div>
        <div class="muted">{{ c.phone }} · 标签：{{ (c.internal_tags || []).join('、') || '无' }}</div>
        <div class="row" style="margin-top:8px"><button class="btn btn-sm btn-ghost" @click="setStage(c.user_id, 'met')">标记已见面</button><button class="btn btn-sm btn-ghost" @click="editTags(c)">编辑标签</button></div>
      </div>
    </div>

    <div v-else-if="tab === 'invitees'" class="card">
      <div class="row" style="margin-bottom:10px;flex-wrap:wrap">
        <BottomSelect v-model="progressStage" :options="progressOptions" style="width:170px" />
        <input v-model.trim="keyword" class="input" placeholder="昵称/手机号" style="flex:1;min-width:140px" />
        <button class="btn btn-sm" @click="load">查询</button>
      </div>
      <div class="muted" style="margin-bottom:10px">共 {{ invitees.total || 0 }} 人 · 已注册 {{ invitees.stats?.total || 0 }} · 已填资料 {{ invitees.stats?.profile || 0 }} · 已实名 {{ invitees.stats?.verified || 0 }} · 已付费 {{ invitees.stats?.paid || 0 }}</div>
      <div v-if="!items.length" class="empty">暂无邀请的相亲者</div>
      <div v-for="c in items" :key="c.user_id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ c.nickname || '未设置昵称' }}</strong><span class="tag">{{ c.progress_label }}</span></div>
        <div class="muted" style="margin:4px 0">{{ c.phone }} · 注册 {{ (c.reg_at || '').slice(0, 10) }} · 资料完整度 {{ c.completeness || 0 }}%{{ c.city ? ' · ' + c.city : '' }}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px">
          <span v-for="s in stepOptions" :key="s.value" class="tag" :class="c.steps && c.steps[s.value] ? '' : 'tag-gray'">{{ s.label }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'candidates'" class="card">
      <div class="field">
        <label>以哪位会员为基准计算融合度（可选）</label>
        <BottomSelect v-model="refUser" :options="refOptions" placeholder="选择基准会员" @update:modelValue="load" />
      </div>
      <div v-for="c in items" :key="c.user_id" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between">
          <div><strong>{{ c.nickname }}</strong> <span class="muted">{{ c.age }}岁 · {{ c.city }} · {{ c.education }}</span></div>
          <router-link :to="'/profile/' + c.user_id" class="btn btn-sm">查看</router-link>
        </div>
        <div v-if="c.fusion" style="margin-top:6px">
          <span class="tag">融合度 {{ c.fusion.score }} 分 · {{ c.fusion.level_label }}</span>
          <div class="muted" style="margin-top:4px">{{ fusionSummary(c.fusion) }}</div>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'cdks'" class="card">
      <div class="row" style="margin-bottom:10px">
        <input v-model.number="count" class="input" type="number" min="1" max="100" style="width:90px" />
        <input v-model.trim="batch" class="input" placeholder="批次备注（用于分销归因）" />
        <button class="btn btn-sm" :disabled="busy" @click="issue">生成 CDK</button>
      </div>
      <div v-if="newCodes.length" style="margin-bottom:10px"><div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div></div>
      <div v-for="c in items" :key="c.id" class="muted" style="padding:6px 0;border-top:1px solid var(--t-line)">{{ c.code }} · {{ c.used_count }}/{{ c.max_uses }} · {{ c.status }}</div>
    </div>

    <div v-else-if="tab === 'audit'" class="card">
      <div v-if="!items.length" class="empty">暂无本地审核记录</div>
      <div v-for="l in items" :key="l.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ l.target_type }} · {{ l.decision }} · {{ (l.reasons || []).join('；') }} · {{ l.created_at.slice(0, 19).replace('T', ' ') }}</div>
    </div>

    <div v-else-if="tab === 'activities'" class="card">
      <div class="field"><label>活动标题</label><input v-model.trim="act.title" /></div>
      <div class="field"><label>城市 / 地址</label><div class="row"><input v-model.trim="act.city" placeholder="城市" /><input v-model.trim="act.address" placeholder="地址" /></div></div>
      <button class="btn btn-sm" :disabled="busy" @click="createAct">发布线下相亲局</button>
      <div v-for="a in items" :key="a.id" class="row-between" style="padding:8px 0;border-top:1px solid var(--t-line)"><span>{{ a.title }}</span><span class="muted">{{ a.signup_count }}/{{ a.capacity }} 人</span></div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const tabs = [
  { k: 'interests', label: '中意单' }, { k: 'arrangements', label: '面约见' },
  { k: 'invitees', label: '邀请名单' }, { k: 'verifications', label: '人工复核' }, { k: 'crm', label: 'CRM' },
  { k: 'candidates', label: '候选' }, { k: 'cdks', label: 'CDK' },
  { k: 'audit', label: '本地审核日志' }, { k: 'activities', label: '活动' }
]
const tab = ref('interests'), busy = ref(false), items = ref([]), invitees = ref({})
const stage = ref(''), stageOptions = [{ value: '', label: '全部阶段' }, 'registered', 'active', 'paid', 'matched', 'met', 'deal', 'lost']
const progressStage = ref(''), keyword = ref('')
const progressOptions = [
  { value: '', label: '全部进度' }, { value: 'registered', label: '已注册' }, { value: 'profile', label: '已填资料' },
  { value: 'verified', label: '已实名' }, { value: 'paid', label: '已付费' },
  { value: 'interested', label: '已表达中意' }, { value: 'arranged', label: '已安排约见' }, { value: 'met', label: '已面约' }
]
const stepOptions = progressOptions.slice(1)
const count = ref(1), batch = ref(''), newCodes = ref([]), act = ref({ title: '', city: '', address: '' })
const refUser = ref(''), refList = ref([])
const refOptions = computed(() => [{ value: '', label: '不指定（默认排序）' }].concat(
  refList.value.map(u => ({ value: u.user_id, label: u.nickname || u.user_id }))))
function fusionSummary(f) {
  const parts = (f.details || []).map(d => d.label + ' ' + d.score)
  return parts.join(' · ') + (f.shared && f.shared.length ? ' ｜ 共同：' + f.shared.join('、') : '')
}
function aStatus(s) { return { pending: '待双红娘确认', confirmed: '已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
async function load() {
  try {
    const map = {
      interests: '/match/workbench/interests', arrangements: '/match/workbench/arrangements',
      invitees: '/match/workbench/invitees', verifications: '/match/workbench/verifications', crm: '/match/workbench/crm',
      candidates: '/match/workbench/candidates', cdks: '/match/workbench/cdks',
      audit: '/match/workbench/audit-logs', activities: '/match/activities'
    }
    let query
    if (tab.value === 'crm' && stage.value) query = { stage: stage.value }
    if (tab.value === 'invitees') query = { stage: progressStage.value, keyword: keyword.value }
    if (tab.value === 'candidates') {
      if (!refList.value.length) {
        const cr = await api.get('/match/workbench/crm', { size: 100 })
        refList.value = cr.items || []
      }
      if (refUser.value) query = { for_user: refUser.value }
    }
    const r = await api.get(map[tab.value], query)
    items.value = r.items || []
    if (tab.value === 'invitees') invitees.value = r
  } catch (e) { toast(e.message) }
}
async function createArr(i) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/match/workbench/arrangements', { interest_id: i.id }); toast('已发起面约见，待对应红娘确认'); tab.value = 'arrangements'; await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function confirmArr(a, decision) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/match/workbench/arrangements/' + a.id + '/confirm', { decision }); toast(decision === 'confirmed' ? '已确认' : '已婉拒'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function scheduleArr(a) {
  if (busy.value) return
  const at = prompt('面约时间', a.meeting_at || '本周末 14:00')
  if (at == null) return
  const place = prompt('面约地点', a.meeting_place || '')
  if (place == null) return
  busy.value = true
  try { await api.post('/match/workbench/arrangements/' + a.id + '/schedule', { meeting_at: at, meeting_place: place }); toast('已排定'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function finishArr(a) {
  if (busy.value) return
  const fb = prompt('面约反馈', a.feedback_a || '')
  if (fb == null) return
  busy.value = true
  try { await api.post('/match/workbench/arrangements/' + a.id + '/finish', { feedback: fb }); toast('已记录反馈'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function review(v, decision) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/match/workbench/verifications/' + v.id + '/review', { decision }); toast('已复核'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setStage(id, st) {
  if (busy.value) return
  busy.value = true
  try { await api.put('/match/workbench/crm/' + id, { stage: st }); toast('已更新'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function editTags(c) {
  if (busy.value) return
  const val = prompt('内部标签（逗号分隔，仅红娘可见）', (c.internal_tags || []).join(','))
  if (val == null) return
  busy.value = true
  try { await api.put('/match/workbench/crm/' + c.user_id, { internal_tags: val.split(/[,，]/).map(s => s.trim()).filter(Boolean) }); toast('已更新'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function issue() {
  if (busy.value) return
  busy.value = true
  try { const r = await api.post('/match/workbench/cdks', { count: count.value, batch: batch.value }); newCodes.value = r.codes || []; toast('已生成'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function createAct() {
  if (busy.value || !act.value.title) return toast('请填写活动标题')
  busy.value = true
  try { await api.post('/match/activities', act.value); toast('已发布'); act.value = { title: '', city: '', address: '' }; load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
