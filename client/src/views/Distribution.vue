<template>
  <div class="page">
    <h2 class="title">我的分销</h2>
    <div class="card">
      <div class="row-between"><span class="muted">我的红娘邀请码</span><strong>{{ d.invite_code || '—' }}</strong></div>
      <div class="muted" style="margin-top:6px">相亲者注册须绑定此邀请码，其付费订单按比例结算佣金；下级红娘入驻与订单同样计入分销。</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:10px" :disabled="busy" @click="share">复制推广链接</button>
    </div>
    <div class="grid3">
      <div class="card"><div class="muted">名下相亲者</div><strong style="font-size:22px">{{ d.seekers || 0 }}</strong></div>
      <div class="card"><div class="muted">下级红娘</div><strong style="font-size:22px">{{ d.subagents || 0 }}</strong></div>
      <div class="card"><div class="muted">累计佣金（元）</div><strong style="font-size:22px">{{ ((d.total_cents || 0) / 100).toFixed(2) }}</strong></div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">发放 CDK（分销招募红娘）</h3>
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
      <h3 class="title" style="font-size:16px">佣金明细</h3>
      <div v-if="!d.items || !d.items.length" class="muted">暂无佣金记录</div>
      <div v-for="c in d.items || []" :key="c.id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
        <span>{{ c.from_user }} · {{ c.kind === 'subagent_pay' ? '下级分销' : '相亲者付费' }}</span>
        <strong>+¥{{ (c.amount_cents / 100).toFixed(2) }}</strong>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const d = ref({}), busy = ref(false), count = ref(1), batch = ref(''), newCodes = ref([])
async function load() { try { d.value = await api.get('/auth/distribution') } catch (e) { toast(e.message) } }
async function issue() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.post('/match/workbench/cdks', { count: count.value, batch: batch.value })
    newCodes.value = r.codes || []
    toast('已生成 ' + newCodes.value.length + ' 个 CDK')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function share() {
  try {
    const r = await api.get('/auth/invite-code', { silentAuth: true })
    const url = r.origin + '/login?invite=' + d.value.invite_code
    if (navigator.clipboard) await navigator.clipboard.writeText(url)
    toast('推广链接已复制：' + url)
  } catch (e) { toast(e.message) }
}
onMounted(load)
</script>
