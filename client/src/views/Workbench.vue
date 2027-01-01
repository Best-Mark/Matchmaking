<template>
  <div class="page">
    <h2 class="title">红娘工作台</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" :disabled="busy || loading" @click="switchTab(t.k)">{{ t.label }}</button>
    </div>
    <div v-if="loadError" class="card">
      <div class="muted" style="color:var(--t-accent)">{{ loadError }}</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:8px" :disabled="loading" @click="load">重新加载</button>
    </div>

    <div v-else-if="tab === 'interests'" class="card">
      <div v-if="!loading && !items.length" class="empty">暂无中意单</div>
      <div v-for="i in items" :key="i.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ i.from_user_info?.nickname }} 中意 {{ i.to_user_info?.nickname }}</strong><span class="tag">{{ statusText(i.status) }}</span></div>
        <div class="muted" style="margin:4px 0">双方红娘：{{ i.matchmaker_a_name || '—' }} / {{ i.matchmaker_b_name || '—' }}</div>
        <button class="btn btn-sm" :disabled="busy" @click="createArr(i)">发起面约见</button>
      </div>
    </div>

    <div v-else-if="tab === 'arrangements'" class="card">
      <div v-if="!items.length" class="empty">暂无面约见安排</div>
      <div v-for="a in items" :key="a.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ a.user_a_info?.nickname }} ↔ {{ a.user_b_info?.nickname }}</strong><span class="tag">{{ aStatus(a.status) }}</span></div>
        <div class="muted" style="margin:4px 0">组织红娘：{{ a.matchmaker_a_name }}（{{ statusText(a.ma_status) }}）{{ a.two_matchmakers ? ' + ' + a.matchmaker_b_name + '（' + statusText(a.mb_status) + '）' : '' }}</div>
        <div v-if="a.meeting_at" class="muted">时间：{{ a.meeting_at }} · 地点：{{ a.meeting_place }}</div>
        <div v-if="a.current_hint" class="muted">当前进度：{{ a.current_hint }}</div>
        <div v-if="a.cancel_reason" class="muted">取消原因：{{ a.cancel_reason }}（{{ a.auto_closed ? '超时自动关闭' : '红娘操作' }}）</div>
        <div v-if="a.feedback_a || a.feedback_b" class="muted">反馈：{{ [a.feedback_a, a.feedback_b].filter(Boolean).join(' / ') }}</div>
        <details style="margin-top:6px">
          <summary class="muted" style="cursor:pointer;font-size:12px">查看流程节点（{{ (a.logs || []).length }}）</summary>
          <ArrangementTimeline :logs="a.logs || []" />
        </details>
        <div class="row" style="flex-wrap:wrap;margin-top:8px">
          <button v-if="a.status === 'pending'" class="btn btn-sm" :disabled="busy" @click="confirmArr(a, 'confirmed')">确认接单</button>
          <button v-if="a.status === 'pending'" class="btn btn-sm btn-ghost" :disabled="busy" @click="confirmArr(a, 'declined')">婉拒</button>
          <button v-if="a.status === 'confirmed' || a.status === 'scheduled'" class="btn btn-sm btn-ghost" :disabled="busy" @click="scheduleArr(a)">排定时间地点</button>
          <button v-if="a.status !== 'cancelled' && a.status !== 'met'" class="btn btn-sm btn-ghost" :disabled="busy" @click="finishArr(a)">记录面约反馈</button>
          <button v-if="a.status !== 'cancelled' && a.status !== 'met'" class="btn btn-sm btn-ghost" :disabled="busy" @click="cancelArr(a)">取消约见</button>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'verifications'" class="card">
      <div v-if="!items.length" class="empty">暂无待人工复核材料</div>
      <div v-for="v in items" :key="v.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ v.user?.nickname || v.user_id }}</strong><span class="tag">{{ v.type }}</span></div>
        <div class="muted" style="margin:4px 0">{{ v.real_name }} {{ v.id_no_mask }}</div>
        <div v-if="v.material_url" class="row" style="margin:6px 0">
          <a :href="v.material_url" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">查看认证材料</a>
          <img :src="v.material_url" alt="认证材料" style="width:72px;height:72px;object-fit:cover;border-radius:6px;border:1px solid var(--t-line)" />
        </div>
        <div v-else class="muted" style="margin:4px 0">无材料</div>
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
        <div class="row" style="margin-top:8px"><button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStage(c.user_id, 'met')">标记已见面</button><button class="btn btn-sm btn-ghost" :disabled="busy" @click="editTags(c)">编辑标签</button></div>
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
        <input v-model.trim="batch" class="input" placeholder="批次备注（用于邀请归因）" />
        <button class="btn btn-sm" :disabled="busy" @click="issue">生成 CDK</button>
      </div>
      <div v-if="newCodes.length" style="margin-bottom:10px"><div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div></div>
      <div v-for="c in items" :key="c.id" class="muted" style="padding:6px 0;border-top:1px solid var(--t-line)">{{ c.code }} · {{ c.used_count }}/{{ c.max_uses }} · {{ c.status === 'used' ? '已用完' : (c.status === 'disabled' ? '已停用' : '未使用') }}</div>
    </div>

    <div v-else-if="tab === 'audit'" class="card">
      <div v-if="!items.length" class="empty">暂无本地审核记录</div>
      <div v-for="l in items" :key="l.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ targetText(l.target_type) }} · {{ statusText(l.decision) }} · {{ (l.reasons || []).join('；') }} · {{ (l.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
    </div>

    <div v-else-if="tab === 'activities'" class="card">
      <div class="field"><label>活动标题</label><input v-model.trim="act.title" /></div>
      <div class="field"><label>城市 / 地址</label><div class="row"><input v-model.trim="act.city" placeholder="城市" /><input v-model.trim="act.address" placeholder="地址" /></div></div>
      <button class="btn btn-sm" :disabled="busy" @click="createAct">发布线下相亲局</button>
      <div v-for="a in items" :key="a.id" class="row-between" style="padding:8px 0;border-top:1px solid var(--t-line)"><span>{{ a.title }}</span><span class="muted">{{ a.signup_count }}/{{ a.capacity }} 人</span></div>
    </div>

    <FormSheet :open="sheet.open" :title="sheet.title" :fields="sheet.fields" :initial="sheet.initial"
      :submit-text="sheet.submitText" :busy="busy" :validate="sheet.validate"
      @close="sheet.open = false" @submit="submitSheet" />
  </div>
</template>
<script setup>
import { ref, reactive, computed, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
import FormSheet from '../components/FormSheet.vue'
import ArrangementTimeline from '../components/ArrangementTimeline.vue'
const toast = inject('toast')
const tabs = [
  { k: 'interests', label: '中意单' }, { k: 'arrangements', label: '面约见' },
  { k: 'verifications', label: '人工复核' }, { k: 'crm', label: 'CRM' },
  { k: 'candidates', label: '候选' }, { k: 'cdks', label: 'CDK' },
  { k: 'audit', label: '本地审核日志' }, { k: 'activities', label: '活动' }
]
const tab = ref('interests'), busy = ref(false), items = ref([]), loading = ref(false), loadError = ref('')
const sheet = reactive({ open: false, title: '', fields: [], initial: {}, submitText: '保存', validate: null, action: null })
const stage = ref(''), stageOptions = [
  { value: '', label: '全部阶段' }, { value: 'registered', label: '注册' }, { value: 'active', label: '活跃' },
  { value: 'paid', label: '付费' }, { value: 'matched', label: '已匹配' }, { value: 'met', label: '已见面' },
  { value: 'deal', label: '成交' }, { value: 'lost', label: '流失' }
]
const count = ref(1), batch = ref(''), newCodes = ref([]), act = ref({ title: '', city: '', address: '' })
const refUser = ref(''), refList = ref([])
const refOptions = computed(() => [{ value: '', label: '不指定（默认排序）' }].concat(
  refList.value.map(u => ({ value: u.user_id, label: u.nickname || u.user_id }))))
function fusionSummary(f) {
  const parts = (f.details || []).map(d => d.label + ' ' + d.score)
  return parts.join(' · ') + (f.shared && f.shared.length ? ' ｜ 共同：' + f.shared.join('、') : '')
}
const STATUS_TEXT = {
  pending: '待确认', confirmed: '已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消',
  approved: '通过', rejected: '驳回', manual: '人工复核', published: '放行', hidden: '隐藏',
  registering: '注册中', arranging: '组织约见中', declined: '已拒绝', active: '生效中', used: '已用完', disabled: '已停用'
}
const TARGET_TEXT = { verification: '认证审核', profile: '资料审核', moment: '动态审核', direct_date: '约见审核' }
function statusText(s) { return STATUS_TEXT[s] || s }
function targetText(s) { return TARGET_TEXT[s] || s }
function aStatus(s) { return { pending: '待双红娘确认', confirmed: '已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
async function switchTab(k) {
  if (busy.value || loading.value || tab.value === k) return
  tab.value = k
  await load()
}
async function load() {
  if (loading.value) return
  loading.value = true
  loadError.value = ''
  const current = tab.value
  try {
    const map = {
      interests: '/match/workbench/interests', arrangements: '/match/workbench/arrangements',
      verifications: '/match/workbench/verifications', crm: '/match/workbench/crm',
      candidates: '/match/workbench/candidates', cdks: '/match/workbench/cdks',
      audit: '/match/workbench/audit-logs', activities: '/match/activities'
    }
    let query
    if (current === 'crm' && stage.value) query = { stage: stage.value }
    if (current === 'candidates') {
      if (!refList.value.length) {
        const cr = await api.get('/match/workbench/crm', { size: 100 })
        refList.value = cr.items || []
      }
      if (refUser.value) query = { for_user: refUser.value }
    }
    const r = await api.get(map[current], query)
    // 加载失败保持错误态而非假 0；快速切 tab 时只渲染最后一次请求结果
    if (tab.value === current) items.value = r.items || []
  } catch (e) {
    if (tab.value === current) { items.value = []; loadError.value = '加载失败：' + e.message }
  } finally { loading.value = false }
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
function scheduleArr(a) {
  if (busy.value) return
  Object.assign(sheet, {
    open: true, title: '排定面约时间地点', submitText: '保存排期',
    fields: [
      { key: 'meeting_at', label: '面约时间', required: true, placeholder: '如 2026-12-30 14:00', maxlength: 60 },
      { key: 'meeting_place', label: '面约地点', required: true, placeholder: '如 成都太古里', maxlength: 120 }
    ],
    initial: { meeting_at: a.meeting_at || '', meeting_place: a.meeting_place || '' },
    validate: null,
    action: v => api.post('/match/workbench/arrangements/' + a.id + '/schedule', v).then(() => toast('已排定'))
  })
}
function finishArr(a) {
  if (busy.value) return
  Object.assign(sheet, {
    open: true, title: '记录面约反馈', submitText: '保存反馈',
    fields: [{ key: 'feedback', label: '面约反馈', type: 'textarea', required: true, min: 2, maxlength: 500, placeholder: '记录双方印象与后续安排' }],
    initial: { feedback: a.feedback_a || '' },
    validate: null,
    action: v => api.post('/match/workbench/arrangements/' + a.id + '/finish', v).then(() => toast('已记录反馈'))
  })
}
function cancelArr(a) {
  if (busy.value) return
  Object.assign(sheet, {
    open: true, title: '取消面约见', submitText: '确认取消',
    fields: [{ key: 'reason', label: '取消原因', type: 'textarea', required: true, min: 2, maxlength: 200, placeholder: '填写取消原因，将通知双方并写入约见流水' }],
    initial: { reason: '' },
    validate: null,
    action: v => api.post('/match/workbench/arrangements/' + a.id + '/cancel', v).then(() => toast('约见已取消'))
  })
}
async function submitSheet(values) {
  if (busy.value || !sheet.action) return
  busy.value = true
  try {
    await sheet.action(values)
    sheet.open = false
    await load()
  } catch (e) { toast(e.message) }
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
function editTags(c) {
  if (busy.value) return
  Object.assign(sheet, {
    open: true, title: '编辑内部标签', submitText: '保存标签',
    fields: [{ key: 'internal_tags', label: '内部标签', required: false, maxlength: 300, hint: '逗号分隔，最多 20 个，仅红娘可见；留空清空标签' }],
    initial: { internal_tags: (c.internal_tags || []).join(',') },
    validate: form => {
      const arr = String(form.internal_tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean)
      return arr.length > 20 ? '最多 20 个标签' : ''
    },
    action: v => api.put('/match/workbench/crm/' + c.user_id, {
      internal_tags: String(v.internal_tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean)
    }).then(() => toast('已更新'))
  })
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
