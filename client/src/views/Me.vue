<template>
  <div class="page">
    <div class="card row">
      <img v-if="acc.avatar" class="avatar" :src="acc.avatar" style="width:60px;height:60px" />
      <div v-else class="avatar" style="width:60px;height:60px">{{ (acc.nickname || '会').slice(0, 1) }}</div>
      <div style="flex:1">
        <div style="font-weight:600;font-size:17px">{{ acc.nickname || '未设置昵称' }}</div>
        <div class="muted">{{ acc.vip_level >= 2 ? 'SVIP 红娘会员' : (acc.vip_level === 1 ? 'VIP 尊享会员' : '免费会员') }} · 积分 {{ acc.points || 0 }}</div>
      </div>
      <router-link to="/me/membership" class="btn btn-sm">开通会员</router-link>
    </div>
    <div class="card">
      <router-link class="row-between" to="/me/profile" style="padding:10px 0;color:inherit"><span>编辑婚恋资料</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/account" style="padding:10px 0;color:inherit"><span>账户资料（昵称/头像）</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/membership" style="padding:10px 0;color:inherit"><span>会员与订单</span><span class="muted">›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="signin"><span>每日签到</span><span class="muted">+{{ 5 }} 积分 ›</span></div>
      <router-link v-if="['matchmaker','admin'].includes(acc.role)" class="row-between" to="/workbench" style="padding:10px 0;color:inherit"><span>红娘工作台</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'admin'" class="row-between" to="/admin" style="padding:10px 0;color:inherit"><span>管理后台</span><span class="muted">›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="shareInvite"><span>邀请好友得积分</span><span class="muted">{{ acc.invite_code || '' }} ›</span></div>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="logout"><span style="color:var(--t-accent)">退出登录</span><span class="muted">›</span></div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { clearToken, saveUser } from '../utils/auth'
const router = useRouter(), toast = inject('toast')
const acc = ref({})
async function load() { try { acc.value = (await api.get('/auth/me')).user } catch (e) { toast(e.message) } }
async function signin() {
  try { const r = await api.post('/auth/signin'); toast(r.done ? '今日已签到' : ('签到成功 +' + r.added + ' 积分')); load() }
  catch (e) { toast(e.message) }
}
async function shareInvite() {
  try {
    const r = await api.get('/auth/invite-code', { silentAuth: true })
    const url = r.origin + '/login?invite=' + r.code
    if (navigator.clipboard) await navigator.clipboard.writeText(url)
    toast('邀请链接已复制：' + url)
  } catch (e) { toast(e.message) }
}
function logout() { clearToken(); saveUser(null); router.push('/login') }
onMounted(load)
</script>
