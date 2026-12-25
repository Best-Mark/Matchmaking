<template>
  <div class="page">
    <h2 class="title">成为红娘</h2>
    <div class="card">
      <div class="muted">红娘可开通分销推广、组织双方面约见并获取名下相亲者付费分佣。成为红娘需付费入驻或使用 CDK 兑换码。</div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">CDK 兑换</h3>
      <div class="field"><label>兑换码</label><input v-model.trim="code" placeholder="输入平台或上级红娘发放的 CDK" /></div>
      <button class="btn" style="width:100%" :disabled="busy" @click="redeem">{{ busy ? '兑换中…' : '兑换成为红娘' }}</button>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">付费入驻</h3>
      <div style="font-size:22px;color:var(--t-accent);font-weight:700">¥{{ (fee / 100).toFixed(2) }}</div>
      <button class="btn" style="width:100%;margin-top:10px" :disabled="busy" @click="pay">{{ busy ? '处理中…' : '支付入驻' }}</button>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { saveUser } from '../utils/auth'
const router = useRouter(), toast = inject('toast')
const code = ref(''), fee = ref(19900), busy = ref(false)
async function refreshUser() {
  const r = await api.get('/auth/me')
  saveUser(r.user)
}
async function redeem() {
  if (busy.value || !code.value) return toast('请输入 CDK 兑换码')
  busy.value = true
  try { await api.post('/auth/become-matchmaker/cdk', { code: code.value }); await refreshUser(); toast('兑换成功，已成为红娘'); router.replace('/distribution') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function pay() {
  if (busy.value) return
  busy.value = true
  try {
    const o = await api.post('/auth/become-matchmaker/pay', {})
    await api.post('/membership/orders/' + o.id + '/pay', {})
    await refreshUser()
    toast('入驻成功，已成为红娘')
    router.replace('/distribution')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => { try { fee.value = (await api.get('/membership/mine')).matchmaker_fee_cents || 19900 } catch (e) { /* 读操作失败沿用默认入驻费 */ } })
</script>
