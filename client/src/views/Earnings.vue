<template>
  <div class="page">
    <h2 class="title">我的收益</h2>
    <div class="row" style="margin-bottom:12px">
      <router-link to="/circle" v-if="isMatchmaker" class="btn btn-sm btn-ghost">查看相亲团 ›</router-link>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">团队奖励规则</h3>
      <div v-if="d.config && d.config.enabled" class="muted" style="margin-top:6px">按邀请链逐级计提，累计比例不超过订单金额：</div>
      <div v-else class="muted" style="margin-top:6px">团队层级奖励当前未开启</div>
      <div v-for="lv in (d.config && d.config.levels) || []" :key="lv.level" class="row-between" style="padding:6px 0;border-bottom:1px solid var(--t-line)">
        <span>{{ lv.label }}团队奖励</span>
        <strong>{{ lv.enabled ? ((lv.rate * 100).toFixed(1) + '%') : '已关闭' }}</strong>
      </div>
      <div class="muted" style="margin-top:8px">好友推荐奖励：{{ d.config && d.config.seeker_enabled ? ('已开启 · ' + ((d.config.seeker_rate * 100).toFixed(1) + '%')) : '已关闭' }}</div>
    </div>
    <div class="grid3">
      <div class="card"><div class="muted">下级红娘</div><strong style="font-size:22px">{{ d.subagents || 0 }}</strong></div>
      <div class="card"><div class="muted">累计收益（元）</div><strong style="font-size:22px">{{ ((d.total_cents || 0) / 100).toFixed(2) }}</strong></div>
      <div class="card"><div class="muted">可提现（元）</div><strong style="font-size:22px">{{ ((d.available_cents || 0) / 100).toFixed(2) }}</strong></div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">收益提现</h3>
      <div class="row-between" style="margin:8px 0"><span class="muted">可提现余额</span><strong style="font-size:20px;color:var(--t-accent)">¥{{ ((d.available_cents || 0) / 100).toFixed(2) }}</strong></div>
      <div class="muted">已到账 ¥{{ ((d.paid_cents || 0) / 100).toFixed(2) }} · 审核/打款中 ¥{{ ((d.pending_cents || 0) / 100).toFixed(2) }} · 最低提现 ¥{{ ((d.min_cents || 10000) / 100).toFixed(2) }}</div>
      <div class="muted" style="margin-top:4px">提现手续费 {{ ((d.fee_rate || 0) * 100).toFixed(1) }}% + ¥{{ ((d.fee_fixed_cents || 0) / 100).toFixed(2) }}，从申请金额内扣除</div>
      <div class="field" style="margin-top:10px"><label>收款方式</label><BottomSelect v-model="channel" :options="channels" /></div>
      <div class="field"><label>收款账号</label><input v-model.trim="account" placeholder="微信号 / 支付宝账号 / 银行卡号" /></div>
      <div class="field"><label>真实姓名</label><input v-model.trim="realName" placeholder="与收款账户一致" /></div>
      <div class="field"><label>提现金额（元）</label><input v-model.trim="amountYuan" type="number" min="0" step="0.01" placeholder="输入提现金额" /></div>
      <button class="btn btn-sm" :disabled="busy" @click="applyWithdraw">{{ busy ? '提交中…' : '申请提现' }}</button>
      <div v-if="!wd.items || !wd.items.length" class="muted" style="margin-top:12px">暂无提现记录</div>
      <div v-for="w in wd.items || []" :key="w.id" class="row-between" style="padding:8px 0;border-top:1px solid var(--t-line)">
        <div><span class="tag">{{ w.status_label }}</span> <span class="muted">{{ w.channel_label }} {{ w.account }}</span><div class="muted">手续费 ¥{{ ((w.fee_cents || 0) / 100).toFixed(2) }} · 实到 ¥{{ ((w.actual_cents || w.amount_cents) / 100).toFixed(2) }}</div></div>
        <strong>¥{{ (w.amount_cents / 100).toFixed(2) }}</strong>
      </div>
    </div>

    <div v-if="isMatchmaker" class="card">
      <h3 class="title" style="font-size:16px">发放 CDK（招募红娘）</h3>
      <div class="row">
        <input v-model.number="count" class="input" type="number" min="1" max="50" style="width:90px" />
        <input v-model.trim="batch" class="input" placeholder="批次备注" />
        <button class="btn btn-sm" :disabled="busy" @click="issue">生成</button>
      </div>
      <div v-if="newCodes.length" style="margin-top:10px">
        <div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div>
      </div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">收益明细</h3>
      <div v-if="!d.items || !d.items.length" class="muted">暂无收益记录</div>
      <div v-for="c in d.items || []" :key="c.id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
        <div>
          <span>{{ c.from_user }} · {{ levelText(c) }}（{{ kindText(c) }}）</span>
          <div class="muted" v-if="c.platform_fee_cents > 0">税前 ¥{{ (c.amount_cents / 100).toFixed(2) }} · 抽佣 ¥{{ (c.platform_fee_cents / 100).toFixed(2) }}</div>
        </div>
        <strong>+¥{{ (((c.net_cents == null ? c.amount_cents : c.net_cents)) / 100).toFixed(2) }}</strong>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { api } from '../api'
import { currentUser, authVersion } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const isMatchmaker = computed(() => { void authVersion.value; return currentUser()?.role === 'matchmaker' })
const d = ref({}), wd = ref({}), busy = ref(false), count = ref(1), batch = ref(''), newCodes = ref([])
const channels = [{ value: 'wechat', label: '微信' }, { value: 'alipay', label: '支付宝' }, { value: 'bank', label: '银行卡' }]
const channel = ref('wechat'), account = ref(''), realName = ref(''), amountYuan = ref('')
const KIND_TEXT = {
  seeker_pay: '相亲者付费', subagent_pay: '下级红娘订单',
  subagent_join: '红娘入驻', seeker_distribution: '好友推荐'
}
const LEVEL_TEXT = { 0: '好友推荐', 1: '一级', 2: '二级', 3: '三级' }
function kindText(c) { return KIND_TEXT[c.kind] || c.kind_label || '团队奖励' }
function levelText(c) { return LEVEL_TEXT[c.level] || c.level_label || '团队奖励' }
async function load() {
  try {
    d.value = await api.get('/auth/distribution')
    wd.value = await api.get('/match/workbench/withdrawals')
  } catch (e) { toast(e.message) }
}
async function applyWithdraw() {
  if (busy.value) return
  const cents = Math.round(Number(amountYuan.value) * 100)
  if (!Number.isInteger(cents) || cents <= 0) return toast('请输入正确的提现金额')
  busy.value = true
  try {
    await api.post('/match/workbench/withdrawals', {
      amount_cents: cents, channel: channel.value, account: account.value, real_name: realName.value
    })
    toast('提现申请已提交，等待审核')
    amountYuan.value = ''; account.value = ''; realName.value = ''
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function issue() {
  if (busy.value) return
  const n = Math.round(Number(count.value))
  if (!Number.isInteger(n) || n < 1 || n > 50) return toast('生成数量须为 1 ~ 50 之间的整数')
  busy.value = true
  try {
    const r = await api.post('/match/workbench/cdks', { count: count.value, batch: batch.value })
    newCodes.value = r.codes || []
    toast('已生成 ' + newCodes.value.length + ' 个 CDK')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
