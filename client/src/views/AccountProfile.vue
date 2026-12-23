<template>
  <div class="page">
    <h2 class="title">账户资料</h2>
    <div class="card">
      <div class="muted" style="margin-bottom:12px">账户资料与婚恋资料相互独立，此处仅修改登录账户显示名与头像。</div>
      <div class="field"><label>账户昵称</label><input v-model.trim="nickname" maxlength="30" /></div>
      <div class="field"><label>头像地址</label><input v-model.trim="avatar" placeholder="图片链接" /></div>
      <button class="btn" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存账户资料' }}</button>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import { saveUser } from '../utils/auth'
const toast = inject('toast')
const nickname = ref(''), avatar = ref(''), busy = ref(false)
async function load() {
  try { const r = await api.get('/auth/me'); nickname.value = r.user.nickname; avatar.value = r.user.avatar }
  catch (e) { toast(e.message) }
}
async function save() {
  if (busy.value) return
  busy.value = true
  try { const r = await api.put('/auth/profile', { nickname: nickname.value, avatar: avatar.value }); saveUser(r.user); toast('已保存') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
