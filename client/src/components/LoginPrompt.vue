<template>
  <template v-if="loginPrompt.open">
    <!-- 引导只在弹层出现，只认按钮关闭 -->
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between" style="margin-bottom:10px"><strong>登录后继续</strong><button class="btn btn-ghost btn-sm" @click="close">关闭</button></div>
      <div class="muted" style="margin-bottom:14px">{{ loginPrompt.message }}</div>
      <button class="btn" style="width:100%" @click="goLogin">去登录 / 注册</button>
      <button class="btn btn-ghost" style="width:100%;margin-top:8px" @click="close">先逛逛</button>
    </div>
  </template>
</template>
<script setup>
import { useRoute, useRouter } from 'vue-router'
import { loginPrompt } from '../api'
const route = useRoute(), router = useRouter()
function close() { loginPrompt.open = false }
function goLogin() {
  loginPrompt.open = false
  const redirect = route.fullPath && route.fullPath !== '/' ? route.fullPath : '/discover'
  router.push('/login?redirect=' + encodeURIComponent(redirect))
}
</script>
