<template>
  <div class="page">
    <h2 class="title">成为红娘</h2>
    <div class="card">
      <div class="muted">红娘可组建相亲团、组织双方面约见并获取名下相亲者付费收益。凭培训机构发放的结业编号取得准入资格后，支付入驻费即可成为红娘；前期种子红娘可使用平台发放的入驻费抵扣码抵付。</div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <span class="tag" :class="approved ? '' : 'tag-gray'">① 结业编号核验 · 准入资格</span>
        <span class="muted">›</span>
        <span class="tag" :class="approved ? '' : 'tag-gray'">② 支付入驻费</span>
      </div>
    </div>

    <div v-if="latest" class="card">
      <div class="row-between"><strong>已核验结业编号</strong><span class="tag">已核验</span></div>
      <div class="muted" style="margin-top:6px">{{ latest.institution_name }} · {{ latest.certificate_no }}</div>
    </div>

    <div v-if="!approved" class="card">
      <h3 class="title" style="font-size:16px">结业编号核验</h3>
      <div class="muted" style="margin-bottom:10px">结业编号由合作培训机构发放，一人一码、全国唯一，核验通过后即获得红娘准入资格。</div>
      <div class="field">
        <label>结业编号</label>
        <input v-model.trim="codeNo" maxlength="40" placeholder="填写培训机构发放的结业编号" autocomplete="off"
          @input="codeNo = codeNo.toUpperCase().replace(/\s+/g, '')" />
        <div v-if="lookup && lookup.valid" style="color:#2e7d32;font-size:12px;margin-top:6px">
          ✓ {{ lookup.institution_name }}<span v-if="lookup.student_name"> · {{ lookup.student_name }}</span> · 编号可核验
        </div>
        <div v-else-if="lookup && !lookup.valid && lookup.reason" style="color:var(--t-accent);font-size:12px;margin-top:6px">{{ lookup.reason }}</div>
      </div>
      <button class="btn" style="width:100%" :disabled="busy || !codeNo" @click="verify">
        {{ busy ? '核验中…' : '核验并绑定结业编号' }}
      </button>
    </div>

    <template v-if="approved">
      <div class="card">
        <h3 class="title" style="font-size:16px">支付入驻费</h3>
        <div style="font-size:22px;color:var(--t-accent);font-weight:700">¥{{ (fee / 100).toFixed(2) }}</div>
        <div class="muted" style="margin-top:6px">{{ fee > 0 ? '完成支付后即开通红娘身份与相亲团' : '当前免收入驻费，可直接开通红娘身份与相亲团' }}</div>
        <button class="btn" style="width:100%;margin-top:10px" :disabled="busy" @click="pay">
          {{ busy ? '处理中…' : (fee > 0 ? '支付入驻' : '免付费入驻') }}
        </button>
      </div>
      <div v-if="cdkEnabled && fee > 0" class="card">
        <h3 class="title" style="font-size:16px">种子入驻费抵扣码</h3>
        <div class="muted" style="margin-bottom:10px">平台面向前期种子红娘发放，仅抵扣上方入驻费；须先核验结业编号，不能替代准入资格。</div>
        <div class="field"><label>抵扣码（CDK）</label><input v-model.trim="cdkCode" placeholder="输入平台发放的入驻费抵扣码" /></div>
        <button class="btn btn-ghost" style="width:100%" :disabled="busy || !cdkCode" @click="redeem">{{ busy ? '抵用中…' : '抵用并入驻' }}</button>
      </div>
    </template>
    <div v-else class="card muted">结业编号核验通过后，即可支付入驻费成为红娘。</div>
  </div>
</template>
<script setup>
import { ref, watch, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { saveUser } from '../utils/auth'
const router = useRouter(), toast = inject('toast')
const cdkCode = ref(''), fee = ref(19900), cdkEnabled = ref(false), busy = ref(false)
const codeNo = ref(''), lookup = ref(null), latest = ref(null), approved = ref(false)
let seq = 0, timer = null
watch(codeNo, val => {
  clearTimeout(timer)
  lookup.value = null
  if (val.length < 6) return
  const cur = ++seq
  timer = setTimeout(async () => {
    try {
      const r = await api.get('/auth/credentials/lookup?code=' + encodeURIComponent(val), undefined, { silentAuth: true })
      if (cur === seq) lookup.value = r
    } catch (e) { if (cur === seq) lookup.value = { valid: false, reason: '编号查询失败，请稍后重试' } }
  }, 250)
})
async function refresh() {
  const [mine, m] = await Promise.all([api.get('/auth/credentials/mine'), api.get('/membership/mine')])
  latest.value = mine.latest || null
  approved.value = !!mine.approved
  fee.value = m.matchmaker_fee_cents || 0
  cdkEnabled.value = !!m.seed_cdk_enabled
}
async function refreshUser() {
  const r = await api.get('/auth/me')
  saveUser(r.user)
}
async function verify() {
  if (busy.value || !codeNo.value) return
  busy.value = true
  try {
    await api.post('/auth/credentials/verify', { code: codeNo.value })
    codeNo.value = ''; lookup.value = null
    toast('结业编号核验通过，可继续入驻')
    await refresh()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function redeem() {
  if (busy.value || !cdkCode.value) return toast('请输入入驻费抵扣码')
  busy.value = true
  try {
    await api.post('/auth/become-matchmaker/cdk', { code: cdkCode.value })
    await refreshUser()
    toast('入驻费已抵用，已成为红娘')
    router.replace('/circle')
  } catch (e) { toast(e.message) }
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
    router.replace('/circle')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => { try { await refresh() } catch (e) { toast(e.message) } })
</script>
