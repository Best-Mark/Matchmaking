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
      <div v-if="mode === 'register'" class="field"><label>邀请码（选填）</label><input v-model.trim="invited_by" placeholder="好友邀请码" /></div>
      <button class="btn" style="width:100%" :disabled="busy" :loading="busy" @click="submit">{{ busy ? '请稍候…' : (mode === 'login' ? '登录' : '注册并进入') }}</button>
      <div class="muted" style="margin-top:12px;font-size:12px">演示账号：管理员 13800000000 / admin123456，红娘 13900000000 / matchmaker123</div>
    </div>
  </div>
</template>
<script setup>
import { ref, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import { setToken, saveUser } from '../utils/auth'
const route = useRoute(), router = useRouter()
const toast = inject('toast')
const mode = ref('login'), phone = ref(''), password = ref(''), invited_by = ref(''), busy = ref(false)

async function submit() {
  if (busy.value) return
  if (!/^1[3-9]\d{9}$/.test(phone.value)) return toast('请输入正确手机号')
  if (password.value.length < 6) return toast('密码至少 6 位')
  busy.value = true
  try {
    const body = mode.value === 'register'
      ? { phone: phone.value, password: password.value, invited_by: invited_by.value || undefined }
      : { phone: phone.value, password: password.value }
    const res = await api.post('/auth/' + (mode.value === 'register' ? 'register' : 'login'), body)
    setToken(res.token); saveUser(res.user)
    router.replace(route.query.redirect || '/discover')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
// 邀请码归因：落地页带 ?invite=xxx 自动带入注册
if (route.query.invite) { mode.value = 'register'; invited_by.value = String(route.query.invite) }
</script>
