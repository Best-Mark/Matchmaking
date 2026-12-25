<template>
  <div class="page" style="max-width:960px">
    <h2 class="title">管理后台</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k; load()">{{ t.label }}</button>
    </div>

    <template v-if="tab === 'stats'">
      <div class="card">
        <h3 class="title" style="font-size:16px">运营概览</h3>
        <div class="grid3">
          <div><div class="muted">注册用户</div><strong style="font-size:22px">{{ stats.users || 0 }}</strong></div>
          <div><div class="muted">待审核认证</div><strong style="font-size:22px">{{ stats.verifications_pending || 0 }}</strong></div>
          <div><div class="muted">付费订单</div><strong style="font-size:22px">{{ stats.paid_orders || 0 }}</strong></div>
          <div><div class="muted">GMV (元)</div><strong style="font-size:22px">{{ ((stats.gmv_cents || 0) / 100).toFixed(2) }}</strong></div>
          <div><div class="muted">面约见单</div><strong style="font-size:22px">{{ stats.arrangements || 0 }}</strong></div>
          <div><div class="muted">动态数</div><strong style="font-size:22px">{{ stats.moments || 0 }}</strong></div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">角色与账号状态</h3>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.trim="targetId" class="input" placeholder="用户 ID" style="flex:1;min-width:160px" />
          <select v-model="role" class="input" style="width:130px"><option value="seeker">相亲者</option><option value="matchmaker">红娘</option></select>
          <label class="muted row" style="gap:4px"><input type="checkbox" v-model="isAdmin" />平台运维权限</label>
          <button class="btn btn-sm" :disabled="busy" @click="setRole">设角色</button>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('disabled')">禁用</button>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('active')">解禁</button>
        </div>
      </div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px;margin:0">账目守恒自检</h3><button class="btn btn-sm" :disabled="busy" @click="runSelfCheck">{{ busy ? '检查中…' : '立即自检' }}</button></div>
        <div class="muted" style="margin-top:6px">只读校验权益值余额与流水、赠礼退款标记；发现异常只记录告警，绝不自动改账。</div>
        <div v-if="selfCheck" :style="selfCheck.ok ? 'color:#2e7d32;font-weight:500;margin-top:8px' : 'color:var(--t-accent);font-weight:500;margin-top:8px'">
          {{ selfCheck.ok ? ('账目一致（已核对 ' + selfCheck.users_checked + ' 位用户）') : ('发现 ' + selfCheck.issues.length + ' 项异常，详见风控日志') }}
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">风控日志</h3>
        <div v-if="!risks.length" class="muted">暂无风控记录</div>
        <div v-for="r in risks" :key="r.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ r.kind }} · {{ r.user_id || '匿名' }} · {{ r.detail }} · {{ r.created_at.slice(0, 19).replace('T', ' ') }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'config'">
      <div class="muted" style="margin-bottom:12px">全部运营参数由此管理，保存即刻生效（服务端配置表为唯一真相源）。当前动态域名：{{ origin }}</div>
      <div v-for="g in groups" :key="g.key" class="card">
        <h3 class="title" style="font-size:16px">{{ g.label }}</h3>
        <div v-if="g.hint" class="muted" style="margin-bottom:10px">{{ g.hint }}</div>
        <div v-for="f in g.fields" :key="f.key" class="field">
          <label>{{ f.label }}</label>
          <template v-if="f.type === 'switch'">
            <button class="btn btn-sm" :class="f.value === '1' ? '' : 'btn-ghost'" @click="toggleSwitch(f)">{{ f.value === '1' ? '已启用' : '未启用' }}</button>
          </template>
          <template v-else-if="f.type === 'json'">
            <textarea v-model="f.value" rows="5" class="input" style="font-family:monospace;font-size:12px"></textarea>
          </template>
          <template v-else>
            <input v-model="f.value" :type="f.type === 'password' ? 'password' : 'text'" />
          </template>
          <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
          <button v-if="f.type !== 'switch'" class="btn btn-sm btn-ghost" style="margin-top:6px" :disabled="busy" @click="saveField(f)">保存</button>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'providers'">
      <div class="muted" style="margin-bottom:12px">第三方服务先以功能入口 + 内置桩/人工复核兜底运行；确定服务商后在「配置中心 → 第三方服务接入」填地址并启用即自动切换，未配置不影响主流程。</div>
      <div class="card">
        <div v-for="p in providers" :key="p.key" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ p.group }} · {{ p.label }}</strong><span class="tag" :class="p.mode === 'external' ? '' : 'tag-gray'">{{ p.mode_label }}</span></div>
          <div class="muted" style="margin-top:4px">{{ p.mode === 'external' ? ('服务地址：' + p.url) : ('当前兜底：' + p.fallback) }}</div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'cdks'">
      <div class="card">
        <h3 class="title" style="font-size:16px">生成红娘入驻 CDK</h3>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.number="cdkCount" class="input" type="number" min="1" max="100" style="width:90px" />
          <input v-model.trim="cdkBatch" class="input" placeholder="批次备注" style="flex:1;min-width:160px" />
          <button class="btn btn-sm" :disabled="busy" @click="issueCdk">生成</button>
        </div>
        <div v-if="newCodes.length" style="margin-top:10px"><div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div></div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">CDK 列表</h3>
        <div v-for="c in cdks" :key="c.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ c.code }} · {{ c.batch }} · {{ c.used_count }}/{{ c.max_uses }} · {{ c.status }} · {{ c.used_by_nickname || '' }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'audit'">
      <div class="card">
        <h3 class="title" style="font-size:16px">本地审核日志</h3>
        <div v-for="l in audits" :key="l.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ l.target_type }} · {{ l.decision }} · {{ (l.reasons || []).join('；') }} · {{ l.created_at.slice(0, 19).replace('T', ' ') }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'withdrawals'">
      <div class="card">
        <h3 class="title" style="font-size:16px">红娘提现审核</h3>
        <div v-if="!withdrawals.length" class="muted">暂无提现申请</div>
        <div v-for="w in withdrawals" :key="w.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ w.agent_nickname }} · ¥{{ (w.amount_cents / 100).toFixed(2) }}</strong><span class="tag">{{ w.status_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ w.real_name }} · {{ w.channel_label }} {{ w.account }} · 手续费 ¥{{ ((w.fee_cents || 0) / 100).toFixed(2) }} · 实到 ¥{{ ((w.actual_cents || w.amount_cents) / 100).toFixed(2) }} · 申请于 {{ (w.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
          <div v-if="w.review_note" class="muted">审核备注：{{ w.review_note }}</div>
          <div v-if="w.status === 'pending'" class="row" style="margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="reviewWd(w.id, 'approved')">审核通过</button>
            <button class="btn btn-sm btn-ghost" :disabled="busy" @click="reviewWd(w.id, 'rejected')">驳回</button>
          </div>
          <div v-else-if="w.status === 'approved'" class="row" style="margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="payWd(w.id)">标记已打款</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'disputes'">
      <div class="card">
        <h3 class="title" style="font-size:16px">约见纠纷仲裁</h3>
        <div class="muted" style="margin-bottom:10px">纠纷期间赠礼结算冻结；裁决支持维持结算、全额退还约方或部分退还约方，全程留痕并通知双方。</div>
        <div v-if="!disputes.length" class="muted">暂无纠纷记录</div>
        <div v-for="dp in disputes" :key="dp.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ dp.applicant_nickname }} · {{ dp.gift_name }} {{ dp.gift_credits }} 权益值</strong><span class="tag">{{ dp.status === 'open' ? '待裁决' : dp.decision_label }}</span></div>
          <div class="muted" style="margin:4px 0">申诉原因：{{ dp.reason || '—' }} · {{ (dp.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
          <div v-if="dp.resolve_note" class="muted">裁决备注：{{ dp.resolve_note }}</div>
          <div v-if="dp.status === 'open'" style="margin-top:8px">
            <div class="field"><label>裁决结论</label><BottomSelect v-model="resolveDecision" :options="decisionOptions" /></div>
            <div v-if="resolveDecision === 'refund_partial'" class="field">
              <label>退还约方权益值（须在 1 ~ {{ dp.gift_credits - 1 }} 之间）</label>
              <input v-model.number="refundCredits" class="input" type="number" min="1" :max="dp.gift_credits - 1" />
            </div>
            <div class="field"><label>裁决备注（选填）</label><input v-model.trim="resolveNote" class="input" placeholder="填写核实情况" /></div>
            <button class="btn btn-sm" :disabled="busy" @click="resolveDispute(dp)">{{ busy ? '提交中…' : '提交裁决' }}</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'fees'">
      <div class="card">
        <h3 class="title" style="font-size:16px">抽佣与手续费台账</h3>
        <div class="muted" style="margin-bottom:10px">费率在「配置中心 → 抽佣与手续费」管理；每笔结算抽佣与提现手续费按台账留痕，负数表示仲裁冲正。</div>
        <div v-if="!platformFees.length" class="muted">暂无抽佣或手续费记录</div>
        <div v-for="f in platformFees" :key="f.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">
          {{ feeKindLabel(f.kind) }} · {{ f.fee_label }} · 比例 {{ (f.rate * 100).toFixed(1) }}% · {{ f.note || f.ref_id }} · {{ (f.created_at || '').slice(0, 19).replace('T', ' ') }}
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const tabs = [
  { k: 'stats', label: '概览与风控' }, { k: 'config', label: '配置中心' },
  { k: 'providers', label: '第三方服务' }, { k: 'cdks', label: 'CDK 管理' },
  { k: 'audit', label: '本地审核日志' }, { k: 'withdrawals', label: '提现审核' },
  { k: 'disputes', label: '纠纷仲裁' }, { k: 'fees', label: '抽佣与手续费台账' }
]
const tab = ref('stats'), stats = ref({}), risks = ref([]), groups = ref([]), providers = ref([]), origin = ref(''), busy = ref(false), selfCheck = ref(null)
const targetId = ref(''), role = ref('seeker'), isAdmin = ref(false)
const cdkCount = ref(1), cdkBatch = ref(''), newCodes = ref([]), cdks = ref([]), audits = ref([]), withdrawals = ref([]), disputes = ref([]), platformFees = ref([])
function feeKindLabel(k) { return { gift_settle: '赠礼结算抽佣', commission_settle: '红娘佣金抽佣', withdraw_fee: '提现手续费' }[k] || k }
const decisionOptions = [{ value: 'uphold', label: '维持结算（赠礼归被约方）' }, { value: 'refund_full', label: '全额退还约方' }, { value: 'refund_partial', label: '部分退还约方' }]
const resolveDecision = ref('uphold'), refundCredits = ref(1), resolveNote = ref('')
async function load() {
  try {
    if (tab.value === 'stats') {
      stats.value = await api.get('/admin/stats')
      risks.value = (await api.get('/admin/risk-logs')).items || []
    } else if (tab.value === 'config') {
      const r = await api.get('/admin/config')
      groups.value = r.groups || []; origin.value = r.origin
    } else if (tab.value === 'providers') {
      providers.value = (await api.get('/admin/providers')).items || []
    } else if (tab.value === 'cdks') {
      cdks.value = (await api.get('/admin/cdks')).items || []
    } else if (tab.value === 'audit') {
      audits.value = (await api.get('/admin/audit-logs')).items || []
    } else if (tab.value === 'withdrawals') {
      withdrawals.value = (await api.get('/admin/withdrawals')).items || []
    } else if (tab.value === 'disputes') {
      disputes.value = (await api.get('/admin/disputes')).items || []
    } else if (tab.value === 'fees') {
      platformFees.value = (await api.get('/admin/platform-fees')).items || []
    }
  } catch (e) { toast(e.message) }
}
async function reviewWd(id, decision) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/admin/withdrawals/' + id + '/review', { decision }); toast(decision === 'approved' ? '审核通过，待打款' : '已驳回'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function payWd(id) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/admin/withdrawals/' + id + '/pay', {}); toast('已标记打款'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function saveField(f) {
  if (busy.value) return
  busy.value = true
  try { await api.put('/admin/config/' + f.key, { value: f.value }); toast('已保存 ' + f.label); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function toggleSwitch(f) {
  if (busy.value) return
  busy.value = true
  const val = f.value === '1' ? '0' : '1'
  try { await api.put('/admin/config/' + f.key, { value: val }); f.value = val; toast('已' + (val === '1' ? '启用' : '关闭') + ' ' + f.label); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setRole() {
  if (busy.value) return
  if (!targetId.value) return toast('请填写用户 ID')
  busy.value = true
  try { await api.post('/admin/users/' + targetId.value + '/role', { role: role.value, is_admin: isAdmin.value ? 1 : 0 }); toast('角色已更新') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function issueCdk() {
  if (busy.value) return
  busy.value = true
  try { const r = await api.post('/admin/cdks', { count: cdkCount.value, batch: cdkBatch.value }); newCodes.value = r.codes || []; toast('已生成'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setStatus(status) {
  if (busy.value) return
  if (!targetId.value) return toast('请填写用户 ID')
  busy.value = true
  try { await api.post('/admin/users/' + targetId.value + '/status', { status }); toast('状态已更新') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function runSelfCheck() {
  if (busy.value) return
  busy.value = true
  try { selfCheck.value = await api.get('/admin/audit/self-check'); if (tab.value === 'stats') risks.value = (await api.get('/admin/risk-logs')).items || [] }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function resolveDispute(dp) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/admin/disputes/' + dp.id + '/resolve', {
      decision: resolveDecision.value,
      refund_credits: resolveDecision.value === 'refund_partial' ? Number(refundCredits.value) : 0,
      note: resolveNote.value
    })
    toast('纠纷裁决已提交，已通知双方')
    resolveNote.value = ''
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
