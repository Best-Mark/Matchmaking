<template>
  <div class="page">
    <div class="row-between" style="margin-bottom:12px">
      <h2 class="title" style="margin:0">我的收益</h2>
      <router-link to="/circle" v-if="isMatchmaker" class="btn btn-sm btn-ghost">查看相亲团 ›</router-link>
    </div>

    <div class="card earn-hero">
      <div class="muted">可提现收益</div>
      <div class="earn-num">¥{{ ((d.available_cents || 0) / 100).toFixed(2) }}</div>
      <div class="muted earn-hint">
        累计赚取 ¥{{ ((d.total_cents || 0) / 100).toFixed(2) }} · 已到账 ¥{{ ((d.paid_cents || 0) / 100).toFixed(2) }}
        <span v-if="(d.pending_cents || 0) > 0"> · 审核/打款中 ¥{{ ((d.pending_cents || 0) / 100).toFixed(2) }}</span>
      </div>
      <div class="muted" style="margin-top:6px">
        <span v-if="(d.available_cents || 0) >= (d.min_cents || 10000)">已满足提现条件，可随时申请提现</span>
        <span v-else>满 ¥{{ ((d.min_cents || 10000) / 100).toFixed(2) }} 可申请提现，还差 ¥{{ (((d.min_cents || 10000) - (d.available_cents || 0)) / 100).toFixed(2) }}</span>
      </div>
      <button class="btn btn-sm" style="margin-top:12px" :disabled="busy || (d.available_cents || 0) < (d.min_cents || 10000)"
        @click="withdrawOpen = true">申请提现</button>
    </div>

    <div class="card">
      <div class="row-between">
        <h3 class="title" style="font-size:16px">最近收益</h3>
        <span class="muted">{{ (d.items || []).length }} 笔</span>
      </div>
      <div v-if="!d.items || !d.items.length" class="empty">还没有收益记录，邀请相亲者或推荐红娘后这里会显示每一笔到账</div>
      <div v-for="c in d.items || []" :key="c.id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <div>
          <strong>{{ kindText(c) }}</strong>
          <div class="muted">{{ c.from_user || '团队成员' }} · {{ levelText(c) }} · {{ (c.created_at || '').slice(0, 10) }}</div>
          <div v-if="c.platform_fee_cents > 0" class="muted">税前 ¥{{ (c.amount_cents / 100).toFixed(2) }} · 平台抽佣 ¥{{ (c.platform_fee_cents / 100).toFixed(2) }}</div>
        </div>
        <strong style="color:var(--t-accent);white-space:nowrap">+¥{{ (((c.net_cents == null ? c.amount_cents : c.net_cents)) / 100).toFixed(2) }}</strong>
      </div>
    </div>

    <div class="card">
      <div class="row-between">
        <h3 class="title" style="font-size:16px">提现记录</h3>
        <span class="muted">{{ (wd.items || []).length }} 笔</span>
      </div>
      <div v-if="!wd.items || !wd.items.length" class="muted" style="margin-top:8px">暂无提现记录</div>
      <div v-for="w in wd.items || []" :key="w.id" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
        <div>
          <span class="tag">{{ w.status_label }}</span> <strong>{{ w.channel_label }} {{ w.account }}</strong>
          <div class="muted">申请 ¥{{ (w.amount_cents / 100).toFixed(2) }} · 手续费 ¥{{ ((w.fee_cents || 0) / 100).toFixed(2) }} · 实到 ¥{{ ((w.actual_cents || w.amount_cents) / 100).toFixed(2) }}</div>
          <div class="muted">{{ (w.created_at || '').slice(0, 16).replace('T', ' ') }}</div>
        </div>
      </div>
    </div>

    <details class="card">
      <summary class="muted" style="cursor:pointer;font-size:14px">收益规则与提现说明</summary>
      <div class="muted" style="margin-top:8px;line-height:1.8">
        按邀请链逐级计提，累计比例不超过订单金额：
        <span v-for="lv in (d.config && d.config.levels) || []" :key="lv.level">
          {{ lv.label }} {{ lv.enabled ? ((lv.rate * 100).toFixed(1) + '%') : '已关闭' }} ·
        </span>
        <br />好友推荐奖励：{{ d.config && d.config.seeker_enabled ? ('已开启 · ' + ((d.config.seeker_rate * 100).toFixed(1) + '%')) : '已关闭' }}
        <br />提现手续费 {{ (((d.fee_rate || 0) * 100)).toFixed(1) }}% + ¥{{ ((d.fee_fixed_cents || 0) / 100).toFixed(2) }}，从申请金额内扣除；最低提现 ¥{{ ((d.min_cents || 10000) / 100).toFixed(2) }}。
      </div>
    </details>

    <template v-if="withdrawOpen">
      <div class="mask"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:10px"><strong>申请提现</strong><button class="btn btn-ghost btn-sm" :disabled="busy" @click="withdrawOpen = false">关闭</button></div>
        <div class="muted" style="margin-bottom:10px">可提现 ¥{{ ((d.available_cents || 0) / 100).toFixed(2) }} · 手续费按金额内扣，实际到账以审核结果为准</div>
        <div class="field"><label>收款方式</label><BottomSelect v-model="channel" :options="channels" /></div>
        <div class="field"><label>收款账号</label><input v-model.trim="account" placeholder="微信号 / 支付宝账号 / 银行卡号" /></div>
        <div class="field"><label>真实姓名</label><input v-model.trim="realName" placeholder="与收款账户一致" /></div>
        <div class="field"><label>提现金额（元）</label><input v-model.trim="amountYuan" type="number" min="0" step="0.01" placeholder="输入提现金额" /></div>
        <div v-if="previewFee != null" class="muted" style="margin-bottom:8px">
          预计手续费 ¥{{ previewFee.toFixed(2) }} · 预计实到 ¥{{ previewActual.toFixed(2) }}
        </div>
        <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="applyWithdraw">{{ busy ? '提交中…' : '提交提现申请' }}</button>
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
const isMatchmaker = computed(() => { void authVersion.value; return currentUser()?.role === 'matchmaker' })
const d = ref({}), wd = ref({}), busy = ref(false), withdrawOpen = ref(false)
const channels = [{ value: 'wechat', label: '微信' }, { value: 'alipay', label: '支付宝' }, { value: 'bank', label: '银行卡' }]
const channel = ref('wechat'), account = ref(''), realName = ref(''), amountYuan = ref('')
const KIND_TEXT = {
  seeker_pay: '相亲者付费', subagent_pay: '下级红娘订单',
  subagent_join: '红娘入驻', seeker_distribution: '好友推荐'
}
const LEVEL_TEXT = { 0: '好友推荐', 1: '一级', 2: '二级', 3: '三级' }
function kindText(c) { return KIND_TEXT[c.kind] || c.kind_label || '团队奖励' }
function levelText(c) { return LEVEL_TEXT[c.level] || c.level_label || '团队奖励' }
const amountCents = computed(() => Math.round(Number(amountYuan.value) * 100))
const previewFee = computed(() => {
  const cents = amountCents.value
  if (!Number.isFinite(cents) || cents <= 0) return null
  return Math.floor(cents * (d.value.fee_rate || 0) + (d.value.fee_fixed_cents || 0)) / 100
})
const previewActual = computed(() => previewFee.value == null ? 0 : Math.max(0, amountCents.value / 100 - previewFee.value))
async function load() {
  try {
    d.value = await api.get('/auth/distribution')
    wd.value = await api.get('/match/workbench/withdrawals')
  } catch (e) { toast(e.message) }
}
async function applyWithdraw() {
  if (busy.value) return
  const cents = amountCents.value
  if (!Number.isInteger(cents) || cents <= 0) return toast('请输入正确的提现金额')
  if (!account.value || !realName.value) return toast('请填写收款账号与真实姓名')
  busy.value = true
  try {
    await api.post('/match/workbench/withdrawals', {
      amount_cents: cents, channel: channel.value, account: account.value, real_name: realName.value
    })
    toast('提现申请已提交，等待审核')
    withdrawOpen.value = false
    amountYuan.value = ''; account.value = ''; realName.value = ''
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<style scoped>
.earn-hero { background: linear-gradient(135deg, rgba(166,43,43,0.09), rgba(166,43,43,0.02)); }
.earn-num { font-size: 34px; font-weight: 700; color: var(--t-accent); line-height: 1.25; margin-top: 2px; }
.earn-hint { font-size: 12px; margin-top: 4px; }
</style>
