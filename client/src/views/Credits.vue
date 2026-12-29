<template>
  <div class="page">
    <h2 class="title">礼遇值明细</h2>
    <div class="card">
      <div class="row-between" style="flex-wrap:wrap;gap:10px">
        <div>
          <div class="muted">当前礼遇值</div>
          <strong style="font-size:24px;color:var(--t-accent)">{{ c.balance || 0 }}</strong>
          <div class="muted" style="margin-top:6px">查看一位相亲者的完整资料消耗 {{ c.view_cost || 20 }} 礼遇值（不含联系信息）；订阅会员也会赠送礼遇值。</div>
        </div>
        <router-link to="/me?recharge=1" class="btn btn-sm">充值礼遇值 ›</router-link>
      </div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">收支记录</h3>
      <div v-if="!c.items || !c.items.length" class="muted">暂无礼遇值记录</div>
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
const c = ref({})
async function load() {
  try { c.value = await api.get('/membership/credits') }
  catch (e) { toast(e.message) }
}
onMounted(load)
</script>
