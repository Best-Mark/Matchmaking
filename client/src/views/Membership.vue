<template>
  <div class="page">
    <h2 class="title">会员订阅</h2>
    <div class="card">
      <div class="row-between"><strong>当前身份</strong><span class="tag">{{ m.active ? (m.vip_level >= 2 ? 'SVIP 尊享会员' : 'VIP 尊享会员') : '免费会员' }}</span></div>
      <div class="muted" style="margin-top:6px">有效期至：{{ m.vip_expires_at ? m.vip_expires_at.slice(0, 10) : '—' }} · 积分 {{ m.points || 0 }} · 礼遇值 {{ m.credit_balance || 0 }}</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap">
        <router-link to="/me?recharge=1" class="btn btn-ghost btn-sm">礼遇值充值 ›</router-link>
        <button class="btn btn-ghost btn-sm" :disabled="busy" @click="redeem">{{ m.redeem_cost || 500 }} 积分兑换 {{ m.redeem_days || 1 }} 天会员</button>
      </div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">权益边界对照</h3>
      <div class="muted" style="margin:4px 0 10px">免费与付费范围逐项列明，所有查看均不含联系方式</div>
      <div class="row-between bound-row"><strong>免费</strong><span class="muted">发现与广场、脱敏资料摘要（基础条件 + 认证勋章 + 模糊照片）、线下活动浏览与报名</span></div>
      <div class="row-between bound-row"><strong>会员 VIP</strong><span class="muted">有效期内可用礼遇值按次查看清晰资料（每次 {{ m.credit_view_cost || 20 }} 礼遇值），订阅赠 {{ m.credit_vip_grant || 100 }} 礼遇值、谁看过我、隐身访问</span></div>
      <div class="row-between bound-row"><strong>会员 SVIP</strong><span class="muted">含 VIP 全部权益、订阅赠 {{ m.credit_svip_grant || 300 }} 礼遇值、专属红娘 1v1 推荐与线下活动优先权</span></div>
      <div class="row-between bound-row"><strong>礼遇值</strong><span class="muted">充值或订阅赠送获得；用于按次查看资料与赠送礼物，累计赠送达档逐级开放深度档案与约见资格</span></div>
      <div class="muted" style="margin-top:10px">收费与权益明码标价；会员提升查看与沟通效率，不承诺匹配结果。</div>
    </div>
    <div class="grid2">
      <div v-for="p in m.plans || []" :key="p.code" class="card">
        <div style="font-weight:600">{{ p.name }}</div>
        <div style="color:var(--t-accent);font-size:22px;font-weight:700;margin:6px 0">¥{{ (p.amount_cents / 100).toFixed(2) }}</div>
        <div class="muted" style="margin-bottom:10px">{{ p.days }} 天 · {{ p.level === 2 ? 'SVIP' : 'VIP' }}</div>
        <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="buy(p)">{{ busy ? '处理中…' : '立即开通' }}</button>
      </div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">我的订单</h3>
      <div v-if="!orders.length" class="muted">暂无订单</div>
      <div v-for="o in orders" :key="o.id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
        <span>{{ o.plan_name }}</span>
        <span class="row" style="gap:6px">
          <button v-if="o.status === 'pending'" class="btn btn-sm btn-ghost" :disabled="busy" @click="continuePay(o)">继续支付</button>
          <span class="muted">{{ o.status === 'paid' ? '已支付' : '待支付' }} · ¥{{ (o.amount_cents / 100).toFixed(2) }}</span>
        </span>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const m = ref({}), orders = ref([]), busy = ref(false)
async function load() {
  try { m.value = await api.get('/membership/mine'); orders.value = (await api.get('/membership/orders')).items || [] }
  catch (e) { toast(e.message) }
}
function handlePayResult(pay, label) {
  if (pay && pay.status === 'paid') { toast('开通成功：' + label); return true }
  const url = (pay && pay.payment && (pay.payment.pay_url || pay.payment.url)) || ''
  if (url) {
    toast('请完成支付后返回查看开通结果')
    location.href = url
  } else {
    toast('支付订单已创建，请在「我的订单」中继续完成支付')
  }
  return false
}
async function continuePay(o) {
  if (busy.value) return
  busy.value = true
  try {
    const pay = await api.post('/membership/orders/' + o.id + '/pay', {})
    if (handlePayResult(pay, o.plan_name)) await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function buy(p) {
  if (busy.value) return
  busy.value = true
  try {
    const o = await api.post('/membership/orders', { plan_code: p.code })
    const pay = await api.post('/membership/orders/' + o.id + '/pay', {})
    if (handlePayResult(pay, p.name)) await load()
    else orders.value = (await api.get('/membership/orders')).items || []
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function redeem() {
  if (busy.value) return
  busy.value = true
  try { await api.post('/membership/redeem-points'); toast('兑换成功'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<style scoped>
.bound-row { align-items: flex-start; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--t-line); }
.bound-row strong { flex: 0 0 80px; }
.bound-row .muted { flex: 1; text-align: right; }
</style>
