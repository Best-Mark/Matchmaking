<template>
  <div class="page" style="max-width:420px;padding-top:48px">
    <div style="text-align:center;margin-bottom:28px">
      <h1 style="color:var(--t-accent);margin:0 0 6px">同城缘</h1>
      <div class="muted">真实 · 严肃 · 以婚姻为导向</div>
    </div>
    <div class="card">
      <div class="tabs">
        <button class="tab" :class="{ active: mode === 'login' }" @click="mode = 'login'">登录</button>
        <button class="tab" :class="{ active: mode === 'register' }" @click="mode = 'register'">注册</button>
      </div>
      <div class="field"><label>手机号</label><input v-model.trim="phone" placeholder="请输入手机号" maxlength="11" inputmode="numeric" /></div>
      <div class="field"><label>密码</label><input v-model.trim="password" type="password" placeholder="至少 6 位" /></div>
      <div v-if="mode === 'register'" class="field">
        <label>红娘码（必填，填写邀请你的红娘给的码）</label>
        <input v-model.trim="agent_code" maxlength="16" placeholder="如 M0000024" autocomplete="off"
          @input="agent_code = agent_code.toUpperCase().replace(/\s+/g, '')" />
        <div v-if="agentState === 'ok' && agentInfo" style="color:#2e7d32;font-size:12px;margin-top:6px">✓ 将归属：{{ agentInfo.nickname }}</div>
        <div v-else-if="agentState === 'error'" style="color:var(--t-accent);font-size:12px;margin-top:6px">未找到该红娘码，请向邀请你的红娘核对</div>
        <div v-else-if="agentState === 'checking'" class="muted" style="font-size:12px;margin-top:6px">正在核对红娘码…</div>
      </div>
      <div v-if="mode === 'register' && seekerDistOpen" class="field">
        <label>邀请你的相亲者（选填，可为其结算推荐奖励）</label>
        <input v-model.trim="inviter_code" placeholder="填写对方的邀请码" />
      </div>
      <button class="btn" style="width:100%" :disabled="busy" @click="submit">{{ busy ? '请稍候…' : (mode === 'login' ? '登录' : '注册并进入') }}</button>
      <div class="muted" style="margin-top:12px;font-size:12px">演示账号：平台管理员 13800000000 / admin123456，红娘 13900000000 / matchmaker123；演示红娘码 M0000024</div>
      <div v-if="guestEnabled" style="text-align:center;margin-top:10px"><router-link to="/discover" class="muted" style="text-decoration:none">先逛逛 »</router-link></div>
      <div style="text-align:center;margin-top:8px"><router-link to="/org/login" class="muted" style="text-decoration:none;font-size:12px">培训机构入口 »</router-link></div>
    </div>
  </div>
</template>
<script setup>
import { ref, watch, onMounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import { setToken, saveUser } from '../utils/auth'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const mode = ref('login'), phone = ref(''), password = ref(''), agent_code = ref(''), inviter_code = ref(''), busy = ref(false)
const seekerDistOpen = ref(false), guestEnabled = ref(false), agentInfo = ref(null), agentState = ref('idle')
let checkTimer = null, checkSeq = 0
watch(agent_code, code => {
  clearTimeout(checkTimer)
  const clean = String(code || '').trim().toUpperCase().replace(/\s+/g, '')
  agentInfo.value = null
  if (clean.length < 6) { agentState.value = 'idle'; return }
  agentState.value = 'checking'
  const seq = ++checkSeq
  checkTimer = setTimeout(async () => {
    try {
      const r = await api.get('/auth/matchmaker-by-code?code=' + encodeURIComponent(clean))
      if (seq !== checkSeq) return
      agentInfo.value = r.matchmaker || null
      agentState.value = agentInfo.value ? 'ok' : 'error'
    } catch (e) {
      if (seq !== checkSeq) return
      agentInfo.value = null
      agentState.value = 'error'
    }
  }, 250)
})
async function submit() {
  if (busy.value) return
  if (!/^1[3-9]\d{9}$/.test(phone.value)) return toast('请输入正确手机号')
  if (password.value.length < 6) return toast('密码至少 6 位')
  if (mode.value === 'register' && !agent_code.value) return toast('请填写邀请你的红娘码')
  busy.value = true
  try {
    const body = mode.value === 'register'
      ? { phone: phone.value, password: password.value, agent_code: agent_code.value, inviter_code: inviter_code.value }
      : { phone: phone.value, password: password.value }
    const res = await api.post('/auth/' + (mode.value === 'register' ? 'register' : 'login'), body)
    setToken(res.token); saveUser(res.user)
    router.replace(route.query.redirect || '/discover')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => {
  try {
    const meta = await api.get('/meta')
    seekerDistOpen.value = !!meta.seeker_distribution_enabled
    guestEnabled.value = meta.guest_mode_enabled !== false
  } catch (e) { /* 读操作失败沿用默认 */ }
  if (route.query.invite) { mode.value = 'register'; agent_code.value = String(route.query.invite).toUpperCase() }
  if (route.query.inviter) { mode.value = 'register'; inviter_code.value = String(route.query.inviter) }
})
</script>
