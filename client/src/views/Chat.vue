<template>
  <div class="page">
    <h2 class="title">消息</h2>
    <div v-if="!active" class="card">
      <div v-if="!convs.length" class="empty">暂无会话，双向奔赴或开通 VIP 后即可畅聊</div>
      <div v-for="c in convs" :key="c.id" class="row-between" style="padding:12px 0;border-bottom:1px solid var(--t-line);cursor:pointer" @click="open(c)">
        <div class="row">
          <div class="avatar">{{ (c.peer?.nickname || '?').slice(0, 1) }}</div>
          <div><div style="font-weight:600">{{ c.peer?.nickname || '用户' }}</div><div class="muted">{{ c.last?.content || '开始聊天' }}</div></div>
        </div>
        <span class="muted">›</span>
      </div>
    </div>
    <div v-else class="card">
      <div class="row-between" style="margin-bottom:12px"><button class="btn btn-ghost btn-sm" @click="active = null">‹ 返回</button><strong>{{ active.peer?.nickname }}</strong></div>
      <div style="max-height:52vh;overflow-y:auto;padding:8px 0">
        <div v-for="m in msgs" :key="m.id" :style="{ textAlign: m.sender_id === me ? 'right' : 'left', margin: '8px 0' }">
          <span style="display:inline-block;max-width:78%;padding:8px 12px;border-radius:12px;background:m.sender_id === me ? 'var(--t-accent)' : '#f1eeec';color:m.sender_id === me ? '#fff' : 'var(--t-text)'">{{ m.content }}</span>
        </div>
      </div>
      <div class="row" style="margin-top:12px">
        <input v-model.trim="text" class="input" placeholder="输入消息" @keyup.enter="send" />
        <button class="btn" :disabled="sending" @click="send">发送</button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import { currentUser } from '../utils/auth'
const toast = inject('toast')
const me = currentUser()?.id
const convs = ref([]), active = ref(null), msgs = ref([]), text = ref(''), sending = ref(false)
async function load() {
  try { convs.value = (await api.get('/interaction/conversations')).items || [] }
  catch (e) { toast(e.message) }
}
async function open(c) {
  active.value = c
  try { msgs.value = (await api.get('/interaction/messages/' + c.id)).items || [] }
  catch (e) { toast(e.message) }
}
async function send() {
  if (sending.value || !text.value || !active.value) return
  sending.value = true
  try {
    await api.post('/interaction/messages', { conv_id: active.value.id, content: text.value })
    text.value = ''; await open(active.value)
  } catch (e) { toast(e.message) }
  finally { sending.value = false }
}
onMounted(load)
</script>
