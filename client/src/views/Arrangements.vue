<template>
  <div class="page">
    <h2 class="title">中意与面约见</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k; load()">{{ t.label }}</button>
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

    <div v-else-if="tab === 'gifts'">
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">我的约见赠礼门槛</h3><span class="muted">最多三档</span></div>
        <div class="muted" style="margin:6px 0">对方同意约见后赠礼进入锁约；约方确认完成或超时视为完成后结算给对方，有异议可申请平台介入。</div>
        <div v-for="(t, i) in tiers" :key="i" class="row" style="margin-bottom:8px">
          <input v-model.trim="t.name" class="input" placeholder="赠礼名称（如一杯咖啡）" style="flex:1" />
          <input v-model.number="t.credits" class="input" type="number" min="1" placeholder="权益值" style="width:100px" />
          <button class="btn btn-ghost btn-sm" @click="tiers.splice(i, 1)">删</button>
        </div>
        <div class="row" style="flex-wrap:wrap">
          <button v-if="tiers.length < 3" class="btn btn-ghost btn-sm" @click="addTier">＋ 添加一档</button>
          <button class="btn btn-sm" :disabled="busy" @click="saveTiers">{{ busy ? '保存中…' : '保存门槛' }}</button>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">收到的赠礼约见</h3>
        <div v-if="!incoming.length" class="empty">暂无收到的约见请求</div>
        <div v-for="d in incoming" :key="d.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ d.peer?.nickname || '相亲者' }}</strong><span class="tag">{{ d.status_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ d.gift_name }} · {{ d.gift_credits }} 权益值{{ d.note ? ' · ' + d.note : '' }}</div>
          <div v-if="d.meeting_at" class="muted">时间：{{ d.meeting_at }} · 地点：{{ d.meeting_place }}</div>
          <div v-if="d.status === 'pending'" class="row" style="flex-wrap:wrap;margin-top:8px">
            <router-link :to="'/profile/' + d.from_user" class="btn btn-ghost btn-sm">查看约方资料</router-link>
            <button class="btn btn-sm" :disabled="busy" @click="respond(d, 'accepted')">同意并锁约</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="respond(d, 'declined')">拒绝并退还赠礼</button>
          </div>
          <div v-else-if="d.status === 'locked'" class="muted" style="margin-top:6px">赠礼已锁定，约方确认完成或超时视为完成后结算给你。</div>
          <div v-if="d.can_dispute" class="row" style="margin-top:8px">
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="openDisputeSheet(d)">申请平台介入</button>
          </div>
          <div v-if="d.status === 'disputed'" class="muted" style="margin-top:6px">平台介入中，赠礼结算已冻结，请等待裁决结果。</div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">我发出的赠礼约见</h3>
        <div v-if="!outgoing.length" class="empty">暂无发出的约见请求</div>
        <div v-for="d in outgoing" :key="d.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ d.peer?.nickname || '相亲者' }}</strong><span class="tag">{{ d.status_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ d.gift_name }} · {{ d.gift_credits }} 权益值{{ d.refunded ? '（已退还 ' + d.refunded_credits + '）' : '' }}{{ d.settled_credits ? '（已结算 ' + d.settled_credits + '）' : '' }}</div>
          <div v-if="d.meeting_at" class="muted">时间：{{ d.meeting_at }} · 地点：{{ d.meeting_place }}</div>
          <div v-if="d.status === 'locked'" class="row" style="flex-wrap:wrap;margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="complete(d)">{{ busy ? '提交中…' : '确认约见完成' }}</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="schedule(d)">调整时间地点</button>
          </div>
          <div v-if="d.can_dispute" class="row" style="margin-top:8px">
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="openDisputeSheet(d)">申请平台介入</button>
          </div>
          <div v-if="d.status === 'disputed'" class="muted" style="margin-top:6px">平台介入中，赠礼结算已冻结，请等待裁决结果。</div>
        </div>
      </div>
    </div>

    <div v-else class="card">
      <div v-if="!unlocks.length" class="empty">尚未解锁查看任何资料</div>
      <div v-for="u in unlocks" :key="u.target_id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <span>{{ u.user?.nickname || u.target_id }}</span><span class="muted">{{ u.created_at.slice(0, 10) }}</span>
      </div>
    </div>

    <template v-if="disputeOpen">
      <!-- 表单弹层只认按钮关闭 -->
      <div class="mask"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:10px"><strong>申请平台介入</strong><button class="btn btn-ghost btn-sm" @click="disputeOpen = false">关闭</button></div>
        <div class="muted" style="margin-bottom:10px">纠纷处理期间赠礼结算将冻结，由平台核实后裁决维持结算或退还赠礼。</div>
        <div class="field"><label>情况说明</label><textarea v-model.trim="disputeReason" placeholder="请说明约见争议情况（选填）" rows="3"></textarea></div>
        <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="submitDispute">{{ busy ? '提交中…' : '提交平台介入' }}</button>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const tabs = [
  { k: 'interests', label: '我的中意' }, { k: 'arrangements', label: '面约见' },
  { k: 'gifts', label: '赠礼约见' }, { k: 'unlocks', label: '已解锁资料' }
]
const tab = ref('interests'), interests = ref([]), arrs = ref([]), unlocks = ref([])
const tiers = ref([]), incoming = ref([]), outgoing = ref([]), busy = ref(false)
const disputeOpen = ref(false), disputeTarget = ref(null), disputeReason = ref('')
function statusLabel(s) { return { pending: '待红娘安排', arranging: '红娘组织约见中', met: '已面约', declined: '已结束' }[s] || s }
function aStatus(s) { return { pending: '待红娘确认', confirmed: '红娘已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
async function load() {
  try {
    interests.value = (await api.get('/access/interests')).items || []
    arrs.value = (await api.get('/access/arrangements')).items || []
    unlocks.value = (await api.get('/profile/unlocks')).items || []
    const r = await api.get('/access/direct-dates')
    tiers.value = (r.tiers || []).map(t => Object.assign({}, t))
    incoming.value = (r.items || []).filter(x => x.direction === 'incoming')
    outgoing.value = (r.items || []).filter(x => x.direction === 'outgoing')
  } catch (e) { toast(e.message) }
}
function addTier() { if (tiers.value.length < 3) tiers.value.push({ name: '', credits: 20 }) }
async function saveTiers() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.put('/profile/gift-tiers', { tiers: tiers.value })
    tiers.value = r.items.map(t => Object.assign({}, t))
    toast('赠礼门槛已保存')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function respond(d, decision) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + d.id + '/respond', { decision })
    toast(decision === 'accepted' ? '已同意，赠礼进入锁约状态' : '已拒绝，赠礼已自动退还')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function complete(d) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + d.id + '/complete', {})
    toast('已确认约见完成，赠礼已结算给对方')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
function openDisputeSheet(d) {
  disputeTarget.value = d
  disputeReason.value = ''
  disputeOpen.value = true
}
async function submitDispute() {
  if (busy.value || !disputeTarget.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + disputeTarget.value.id + '/dispute', { reason: disputeReason.value })
    toast('已提交平台介入，结算已冻结')
    disputeOpen.value = false
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function schedule(d) {
  if (busy.value) return
  const at = prompt('约见时间', d.meeting_at || '本周末 14:00')
  if (at == null) return
  const place = prompt('约见地点', d.meeting_place || '')
  if (place == null) return
  busy.value = true
  try { await api.post('/access/direct-dates/' + d.id + '/schedule', { meeting_at: at, meeting_place: place }); toast('已排定'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
