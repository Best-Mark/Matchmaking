<template>
  <div v-if="!token" class="page">
    <div class="card" style="text-align:center;padding:28px 16px">
      <h2 style="color:var(--t-accent);margin:0 0 6px">同城缘</h2>
      <div class="muted">真实 · 严肃 · 以婚姻为导向</div>
      <p class="muted" style="margin:18px 0">游客可先浏览发现与圈层广场；登录后即可完善资料、解锁清晰照片、表达中意并参与红娘面约见。</p>
      <router-link to="/login" class="btn" style="width:100%">登录 / 注册</router-link>
      <router-link to="/discover" class="btn btn-ghost" style="width:100%;margin-top:8px">继续逛逛</router-link>
    </div>
  </div>
  <div v-else class="page">
    <div class="card row">
      <img v-if="acc.avatar" class="avatar" :src="acc.avatar" style="width:60px;height:60px" />
      <div v-else class="avatar" style="width:60px;height:60px">{{ (acc.nickname || '会').slice(0, 1) }}</div>
      <div style="flex:1">
        <div style="font-weight:600;font-size:17px">{{ acc.nickname || '未设置昵称' }} <span class="tag">{{ acc.role === 'matchmaker' ? '红娘' : '相亲者' }}</span></div>
        <div class="muted">{{ roleLine }} · 积分 {{ acc.points || 0 }}</div>
      </div>
      <router-link to="/me/membership" class="btn btn-sm">会员</router-link>
    </div>
    <div v-if="acc.agent" class="card muted">归属红娘：{{ acc.agent.nickname }}（{{ acc.agent.invite_code }}）</div>
    <div class="card">
      <router-link class="row-between" to="/me/profile" style="padding:10px 0;color:inherit"><span>编辑婚恋资料</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/account" style="padding:10px 0;color:inherit"><span>账户资料（昵称/头像）</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/notifications" style="padding:10px 0;color:inherit"><span>通知中心</span><span class="muted">{{ unread > 0 ? unread + ' 条未读 ›' : '›' }}</span></router-link>
      <router-link class="row-between" to="/arrangements" style="padding:10px 0;color:inherit"><span>中意与面约见</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/membership" style="padding:10px 0;color:inherit"><span>会员与订单</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'seeker'" class="row-between" to="/me/credits" style="padding:10px 0;color:inherit"><span>权益值与充值</span><span class="muted">{{ acc.credit_balance || 0 }} ›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="signin"><span>每日签到</span><span class="muted">+5 积分 ›</span></div>
      <router-link v-if="acc.role === 'seeker'" class="row-between" to="/me/become-matchmaker" style="padding:10px 0;color:inherit"><span>成为红娘（付费 / CDK 兑换）</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'matchmaker'" class="row-between" to="/workbench" style="padding:10px 0;color:inherit"><span>红娘工作台</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'matchmaker'" class="row-between" to="/distribution" style="padding:10px 0;color:inherit"><span>我的分销与 CDK</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.is_admin" class="row-between" to="/admin" style="padding:10px 0;color:inherit"><span>管理后台</span><span class="muted">›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="logout"><span style="color:var(--t-accent)">退出登录</span><span class="muted">›</span></div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { clearToken, saveUser, getToken } from '../utils/auth'
import { unread } from '../utils/notifications'
const router = useRouter(), toast = inject('toast')
const acc = ref({}), signing = ref(false), token = ref(getToken())
const roleLine = computed(() => {
  const vip = acc.value.vip_level >= 2 ? 'SVIP 会员' : (acc.value.vip_level === 1 ? 'VIP 会员' : '免费会员')
  return (acc.value.is_admin ? '平台运营 · ' : '') + vip
})
async function load() { try { acc.value = (await api.get('/auth/me')).user; saveUser(acc.value) } catch (e) { toast(e.message) } }
async function signin() {
  if (signing.value) return
  signing.value = true
  try { const r = await api.post('/auth/signin'); toast(r.done ? '今日已签到' : ('签到成功 +' + r.added + ' 积分')); load() }
  catch (e) { toast(e.message) }
  finally { signing.value = false }
}
function logout() { clearToken(); saveUser(null); token.value = false; router.push('/discover') }
onMounted(() => { if (token.value) load() })
</script>
