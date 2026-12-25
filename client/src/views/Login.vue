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
      <div class="field"><label>密码</label><input v-model="password" type="password" placeholder="至少 6 位" /></div>
      <div v-if="mode === 'register'" class="field">
        <label>归属红娘（必选，注册需对应相应红娘）</label>
        <BottomSelect v-model="agent_code" :options="matchmakerOptions" placeholder="请选择邀请你的红娘" />
      </div>
      <div v-if="mode === 'register' && seekerDistOpen" class="field">
        <label>邀请你的相亲者（选填，可为其结算分销佣金）</label>
        <input v-model.trim="inviter_code" placeholder="填写对方的邀请码" />
      </div>
      <button class="btn" style="width:100%" :disabled="busy" @click="submit">{{ busy ? '请稍候…' : (mode === 'login' ? '登录' : '注册并进入') }}</button>
      <div class="muted" style="margin-top:12px;font-size:12px">演示账号：平台管理员 13800000000 / admin123456，红娘 13900000000 / matchmaker123</div>
      <div v-if="guestEnabled" style="text-align:center;margin-top:10px"><router-link to="/discover" class="muted" style="text-decoration:none">先逛逛 »</router-link></div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import { setToken, saveUser } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const mode = ref('login'), phone = ref(''), password = ref(''), agent_code = ref(''), inviter_code = ref(''), busy = ref(false)
const seekerDistOpen = ref(false), guestEnabled = ref(false), matchmakers = ref([])
const matchmakerOptions = computed(() => matchmakers.value.map(m => ({ value: m.invite_code, label: m.nickname + '（' + m.invite_code + '）' })))

async function submit() {
  if (busy.value) return
  if (!/^1[3-9]\d{9}$/.test(phone.value)) return toast('请输入正确手机号')
  if (password.value.length < 6) return toast('密码至少 6 位')
  if (mode.value === 'register' && !agent_code.value) return toast('请选择归属红娘')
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
    const [m, meta] = await Promise.all([api.get('/auth/matchmakers'), api.get('/meta')])
    matchmakers.value = m.items || []
    seekerDistOpen.value = !!meta.seeker_distribution_enabled
    guestEnabled.value = meta.guest_mode_enabled !== false
  } catch (e) { /* 读操作失败沿用空列表 */ }
  if (route.query.invite) { mode.value = 'register'; agent_code.value = String(route.query.invite) }
  if (route.query.inviter) { mode.value = 'register'; inviter_code.value = String(route.query.inviter) }
})
</script>
