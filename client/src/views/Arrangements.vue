<template>
  <div class="page">
    <h2 class="title">中意与面约见</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" :disabled="busy" @click="tab = t.k; load()">{{ t.label }}</button>
    </div>
    <div v-if="loadError" class="card">
      <div class="muted" style="color:var(--t-accent)">{{ loadError }}</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:8px" @click="load">重新加载</button>
    </div>
    <div v-else-if="tab === 'interests'" class="card">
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
        <div v-if="a.current_hint" class="muted">当前进度：{{ a.current_hint }}</div>
        <div v-if="a.status === 'confirmed' || a.status === 'scheduled'" class="muted">见面提示：公共场所见面，现场核对身份与婚况；平台不提供投资理财、借贷或代收代付服务。</div>
        <div v-if="a.cancel_reason" class="muted">取消原因：{{ a.cancel_reason }}（{{ a.auto_closed ? '超时自动关闭' : '红娘操作' }}）</div>
        <div v-if="a.feedback_a || a.feedback_b" class="muted">反馈：{{ [a.feedback_a, a.feedback_b].filter(Boolean).join(' / ') }}</div>
        <details style="margin-top:6px">
          <summary class="muted" style="cursor:pointer;font-size:12px">查看流程节点（{{ (a.logs || []).length }}）</summary>
          <ArrangementTimeline :logs="a.logs || []" />
        </details>
      </div>
    </div>

    <div v-else-if="tab === 'direct'">
      <div class="card">
        <h3 class="title" style="font-size:16px">收到的约见申请</h3>
        <div v-if="!incoming.length" class="empty">暂无收到的约见申请</div>
        <div v-for="d in incoming" :key="d.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ d.peer?.nickname || '相亲者' }}</strong><span class="tag">{{ d.status_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ d.note || '对方已凭累计礼物解锁约见资格，申请面约见' }}</div>
          <div v-if="d.meeting_at" class="muted">时间：{{ d.meeting_at }} · 地点：{{ d.meeting_place }}</div>
          <div v-if="d.status === 'pending'" class="row" style="flex-wrap:wrap;margin-top:8px">
            <router-link :to="'/profile/' + d.from_user" class="btn btn-ghost btn-sm">查看约方资料</router-link>
            <button class="btn btn-sm" :disabled="busy" @click="respond(d, 'accepted')">同意并锁约</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="respond(d, 'declined')">拒绝申请</button>
          </div>
          <div v-else-if="d.status === 'locked'" class="muted" style="margin-top:6px">约见锁约中，约方确认完成或超出默认时限视为完成。</div>
          <div v-if="d.can_dispute" class="row" style="margin-top:8px">
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="openDisputeSheet(d)">申请平台介入</button>
          </div>
          <div v-if="d.status === 'disputed'" class="muted" style="margin-top:6px">平台介入中，请等待裁决结果。</div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">我发出的约见申请</h3>
        <div v-if="!outgoing.length" class="empty">暂无发出的约见申请，累计赠送礼物达约见档位后可申请</div>
        <div v-for="d in outgoing" :key="d.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ d.peer?.nickname || '相亲者' }}</strong><span class="tag">{{ d.status_label }}</span></div>
          <div v-if="d.gift_credits > 0" class="muted" style="margin:4px 0">{{ d.gift_name }} · {{ d.gift_credits }} 礼遇值{{ d.refunded ? '（已退还 ' + d.refunded_credits + '）' : '' }}{{ d.settled_credits ? '（已结算 ' + d.settled_credits + '）' : '' }}</div>
          <div v-if="d.meeting_at" class="muted">时间：{{ d.meeting_at }} · 地点：{{ d.meeting_place }}</div>
          <div v-if="d.status === 'locked'" class="row" style="flex-wrap:wrap;margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="complete(d)">{{ busy ? '提交中…' : '确认约见完成' }}</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="schedule(d)">调整时间地点</button>
          </div>
          <div v-if="d.can_dispute" class="row" style="margin-top:8px">
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="openDisputeSheet(d)">申请平台介入</button>
          </div>
          <div v-if="d.status === 'disputed'" class="muted" style="margin-top:6px">平台介入中，请等待裁决结果。</div>
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'gifts'" class="card">
      <div class="row-between"><h3 class="title" style="font-size:16px">礼物打赏记录</h3><span class="muted">赠送即结算，不可退</span></div>
      <div class="muted" style="margin:6px 0 10px">收到 {{ received.count }} 件 · 累计 {{ received.gross_credits }} 礼遇值 · 实入 {{ received.net_credits }} 礼遇值（抽佣 {{ received.platform_fee_credits }}）</div>
      <div v-if="!giftItems.length" class="empty">暂无礼物打赏记录</div>
      <div v-for="g in giftItems" :key="g.id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <div>
          <strong>{{ g.direction === 'outgoing' ? '送出' : '收到' }}「{{ g.gift_name }}」</strong>
          <div class="muted">{{ g.peer?.nickname || '用户' }} · {{ g.credits }} 礼遇值{{ g.direction === 'incoming' ? (' · 实入 ' + g.net_credits) : '' }}{{ g.note ? ' · ' + g.note : '' }}</div>
        </div>
        <span class="muted">{{ g.created_at.slice(0, 10) }}</span>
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
        <div class="muted" style="margin-bottom:10px">针对约见约定争议可申请平台核实裁决；已赠送礼物即时结算，不因约见争议退还。</div>
        <div class="field"><label>情况说明</label><textarea v-model.trim="disputeReason" placeholder="请说明约见争议情况（选填）" rows="3"></textarea></div>
        <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="submitDispute">{{ busy ? '提交中…' : '提交平台介入' }}</button>
      </div>
    </template>
    <FormSheet :open="scheduleOpen" title="调整约见时间地点" submit-text="保存安排"
      :fields="scheduleFields" :initial="scheduleInitial" :busy="busy"
      @close="scheduleOpen = false" @submit="submitSchedule" />
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import FormSheet from '../components/FormSheet.vue'
import ArrangementTimeline from '../components/ArrangementTimeline.vue'
const toast = inject('toast')
const tabs = [
  { k: 'interests', label: '我的中意' }, { k: 'arrangements', label: '面约见' },
  { k: 'direct', label: '直接约见' }, { k: 'gifts', label: '礼物打赏' }, { k: 'unlocks', label: '已解锁资料' }
]
const tab = ref('interests'), interests = ref([]), arrs = ref([]), unlocks = ref([])
const incoming = ref([]), outgoing = ref([]), giftItems = ref([]), received = ref({ count: 0, gross_credits: 0, net_credits: 0, platform_fee_credits: 0 })
const busy = ref(false), loadError = ref(''), disputeOpen = ref(false), disputeTarget = ref(null), disputeReason = ref('')
const scheduleOpen = ref(false), scheduleTarget = ref(null)
const scheduleFields = [
  { key: 'meeting_at', label: '约见时间', required: true, placeholder: '如 2026-12-30 14:00', maxlength: 60 },
  { key: 'meeting_place', label: '约见地点', required: true, placeholder: '填写双方约定的见面地点', maxlength: 120 }
]
const scheduleInitial = ref({})
function statusLabel(s) { return { pending: '待红娘安排', arranging: '红娘组织约见中', met: '已面约', declined: '已结束' }[s] || s }
function aStatus(s) { return { pending: '待红娘确认', confirmed: '红娘已确认', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
async function load() {
  loadError.value = ''
  try {
    interests.value = (await api.get('/access/interests')).items || []
    arrs.value = (await api.get('/access/arrangements')).items || []
    unlocks.value = (await api.get('/profile/unlocks')).items || []
    const r = await api.get('/access/direct-dates')
    incoming.value = (r.items || []).filter(x => x.direction === 'incoming')
    outgoing.value = (r.items || []).filter(x => x.direction === 'outgoing')
    const g = await api.get('/gifts/history')
    giftItems.value = g.items || []
    received.value = await api.get('/gifts/received')
  } catch (e) { loadError.value = '加载失败：' + e.message }
}
async function respond(d, decision) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + d.id + '/respond', { decision })
    toast(decision === 'accepted' ? '已同意，约见进入锁约状态' : '已拒绝本次约见申请')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function complete(d) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + d.id + '/complete', {})
    toast('已确认约见完成')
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
    toast('已提交平台介入，等待裁决')
    disputeOpen.value = false
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
function schedule(d) {
  if (busy.value) return
  scheduleTarget.value = d
  scheduleInitial.value = { meeting_at: d.meeting_at || '', meeting_place: d.meeting_place || '' }
  scheduleOpen.value = true
}
async function submitSchedule(values) {
  if (busy.value || !scheduleTarget.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates/' + scheduleTarget.value.id + '/schedule', values)
    toast('约见安排已更新')
    scheduleOpen.value = false
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
