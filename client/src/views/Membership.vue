<template>
  <div class="page">
    <h2 class="title">会员订阅</h2>
    <div class="card">
      <div class="row-between"><strong>当前身份</strong><span class="tag">{{ m.active ? (m.vip_level >= 2 ? 'SVIP 红娘会员' : 'VIP 尊享会员') : '免费会员' }}</span></div>
      <div class="muted" style="margin-top:6px">有效期至：{{ m.vip_expires_at ? m.vip_expires_at.slice(0, 10) : '—' }} · 积分 {{ m.points || 0 }}</div>
      <button class="btn btn-ghost btn-sm" style="margin-top:10px" :disabled="busy" @click="redeem">{{ m.redeem_cost || 500 }} 积分兑换 {{ m.redeem_days || 1 }} 天会员</button>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">分层权益</h3>
      <div class="muted">免费：基础浏览与筛选、按次付费解锁单人资料</div>
      <div class="muted">VIP：查看全部相亲者完整资料（不含联系方式）、谁看过我、隐身访问</div>
      <div class="muted">SVIP：VIP 全部权益 + 专属红娘 1v1 推荐、线下活动优先权、情感咨询</div>
      <div class="muted" style="margin-top:6px">原则：花钱买效率与特权，不买匹配排序。</div>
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
        <span>{{ o.plan_name }}</span><span class="muted">{{ o.status === 'paid' ? '已支付' : '待支付' }} · ¥{{ (o.amount_cents / 100).toFixed(2) }}</span>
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
async function buy(p) {
  if (busy.value) return
  busy.value = true
  try {
    const o = await api.post('/membership/orders', { plan_code: p.code })
    await api.post('/membership/orders/' + o.id + '/pay', { pay_channel: 'mock' })
    toast('开通成功：' + p.name); load()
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
