<template>
  <div class="page">
    <h2 class="title">权益值</h2>
    <div class="card">
      <div class="row-between"><span class="muted">当前权益值</span><strong style="font-size:24px;color:var(--t-accent)">{{ c.balance || 0 }}</strong></div>
      <div class="muted" style="margin-top:6px">查看一位相亲者的完整资料消耗 {{ c.view_cost || 20 }} 权益值（不含联系信息）；订阅会员也会赠送权益值。</div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">充值获取权益值</h3>
      <div v-for="p in c.packs || []" :key="p.code" class="row-between" style="padding:10px 0;border-bottom:1px solid var(--t-line)"
        :style="selected === p.code ? 'background:rgba(166,43,43,.06)' : ''" @click="selected = p.code">
        <div><strong>{{ p.name }}</strong><div class="muted">¥{{ (p.amount_cents / 100).toFixed(2) }}</div></div>
        <span class="tag" :class="selected === p.code ? '' : 'tag-gray'">{{ selected === p.code ? '已选择' : '选择' }}</span>
      </div>
      <button class="btn btn-sm" style="margin-top:12px;width:100%" :disabled="busy || !selected" @click="recharge">{{ busy ? '充值中…' : '立即充值' }}</button>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">权益值明细</h3>
      <div v-if="!c.items || !c.items.length" class="muted">暂无权益值记录</div>
      <div v-for="l in c.items || []" :key="l.id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
        <div><span>{{ l.reason }}</span><div class="muted">{{ (l.created_at || '').slice(0, 19).replace('T', ' ') }} · 余额 {{ l.balance_after }}</div></div>
        <strong :style="l.delta > 0 ? 'color:var(--t-accent)' : ''">{{ l.delta > 0 ? '+' : '' }}{{ l.delta }}</strong>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const c = ref({}), selected = ref(''), busy = ref(false)
async function load() {
  try {
    c.value = await api.get('/membership/credits')
    if (!selected.value && c.value.packs && c.value.packs.length) selected.value = c.value.packs[0].code
  } catch (e) { toast(e.message) }
}
async function recharge() {
  if (busy.value || !selected.value) return
  busy.value = true
  try {
    const o = await api.post('/membership/orders/credits', { pack_code: selected.value })
    await api.post('/membership/orders/' + o.id + '/pay', {})
    toast('充值成功，到账 ' + o.credits + ' 权益值')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
