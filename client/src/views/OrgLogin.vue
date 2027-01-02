<template>
  <div class="page" style="max-width:420px;padding-top:48px">
    <div style="text-align:center;margin-bottom:28px">
      <h1 style="color:var(--t-accent);margin:0 0 6px">培训机构入口</h1>
      <div class="muted">发放与管理本机构红娘结业编号</div>
    </div>
    <div class="card">
      <div class="field"><label>机构管理员手机号</label><input v-model.trim="phone" maxlength="11" inputmode="numeric" placeholder="由平台分配的机构账号" /></div>
      <div class="field"><label>密码</label><input v-model.trim="password" type="password" placeholder="请输入密码" /></div>
      <button class="btn" style="width:100%" :disabled="busy" @click="submit">{{ busy ? '登录中…' : '进入机构工作台' }}</button>
      <div style="text-align:center;margin-top:14px"><router-link to="/login" class="muted" style="text-decoration:none">返回相亲/红娘登录 »</router-link></div>
    </div>
  </div>
</template>
<script setup>
import { ref, inject } from 'vue'
import { useRouter } from 'vue-router'
import { orgRequest } from '../api/org'
import { setOrgToken, saveOrgUser } from '../utils/org-auth'
const router = useRouter(), toast = inject('toast')
const phone = ref(''), password = ref(''), busy = ref(false)
async function submit() {
  if (busy.value) return
  if (!/^1[3-9]\d{9}$/.test(phone.value)) return toast('请输入正确手机号')
  if (password.value.length < 6) return toast('密码至少 6 位')
  busy.value = true
  try {
    const r = await orgRequest('POST', '/login', { phone: phone.value, password: password.value })
    setOrgToken(r.token); saveOrgUser(r.org)
    router.replace('/org')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
</script>
