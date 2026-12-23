<template>
  <div class="page" style="max-width:960px">
    <h2 class="title">管理后台</h2>
    <div class="card">
      <h3 class="title" style="font-size:16px">运营概览</h3>
      <div class="grid3">
        <div><div class="muted">注册用户</div><strong style="font-size:22px">{{ stats.users || 0 }}</strong></div>
        <div><div class="muted">待审核认证</div><strong style="font-size:22px">{{ stats.verifications_pending || 0 }}</strong></div>
        <div><div class="muted">付费订单</div><strong style="font-size:22px">{{ stats.paid_orders || 0 }}</strong></div>
        <div><div class="muted">GMV (元)</div><strong style="font-size:22px">{{ ((stats.gmv_cents || 0) / 100).toFixed(2) }}</strong></div>
        <div><div class="muted">牵线数</div><strong style="font-size:22px">{{ stats.intros || 0 }}</strong></div>
        <div><div class="muted">动态数</div><strong style="font-size:22px">{{ stats.moments || 0 }}</strong></div>
      </div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">配置中心（唯一真相源）</h3>
      <div v-for="c in configs" :key="c.key" class="field">
        <label>{{ c.key }}</label>
        <div class="row">
          <input v-model="c.value" />
          <button class="btn btn-sm" :disabled="busy" @click="saveConfig(c)">保存</button>
        </div>
      </div>
      <div class="muted">当前动态域名：{{ origin }}</div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">风控日志</h3>
      <div v-if="!risks.length" class="muted">暂无风控记录</div>
      <div v-for="r in risks" :key="r.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ r.kind }} · {{ r.user_id || '匿名' }} · {{ r.detail }} · {{ r.created_at.slice(0, 19).replace('T', ' ') }}</div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">角色与账号状态</h3>
      <div class="row">
        <input v-model.trim="targetId" class="input" placeholder="用户 ID" />
        <select v-model="role" class="input" style="width:130px"><option value="user">普通用户</option><option value="matchmaker">红娘</option><option value="admin">管理员</option></select>
        <button class="btn btn-sm" :disabled="busy" @click="setRole">设角色</button>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('disabled')">禁用</button>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('active')">解禁</button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const stats = ref({}), configs = ref([]), risks = ref([]), origin = ref(''), busy = ref(false)
const targetId = ref(''), role = ref('user')
async function load() {
  try {
    stats.value = await api.get('/admin/stats')
    const cfg = await api.get('/admin/config')
    configs.value = cfg.items || []; origin.value = cfg.origin
    risks.value = (await api.get('/admin/risk-logs')).items || []
  } catch (e) { toast(e.message) }
}
async function saveConfig(c) {
  if (busy.value) return
  busy.value = true
  try { await api.put('/admin/config/' + c.key, { value: c.value }); toast('已保存 ' + c.key) }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setRole() {
  if (!targetId.value) return toast('请填写用户 ID')
  try { await api.post('/admin/users/' + targetId.value + '/role', { role: role.value }); toast('角色已更新') }
  catch (e) { toast(e.message) }
}
async function setStatus(status) {
  if (!targetId.value) return toast('请填写用户 ID')
  try { await api.post('/admin/users/' + targetId.value + '/status', { status }); toast('状态已更新') }
  catch (e) { toast(e.message) }
}
onMounted(load)
</script>
