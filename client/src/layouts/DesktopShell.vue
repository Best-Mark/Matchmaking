<template>
  <div class="pc-shell">
    <aside class="pc-side">
      <div class="pc-brand">同城缘 · 严肃婚恋</div>
      <nav class="pc-nav">
        <router-link v-for="n in items" :key="n.path" :to="n.path">
          <span>{{ n.icon }}</span><span>{{ n.label }}</span>
        </router-link>
      </nav>
    </aside>
    <div class="pc-main">
      <header class="pc-top">
        <strong>{{ currentLabel }}</strong>
        <div class="row">
          <span class="muted">{{ user?.nickname || '未登录' }}</span>
          <button class="btn btn-ghost btn-sm" @click="logout">退出</button>
        </div>
      </header>
      <main class="pc-content"><slot /></main>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { navForRole, NAV } from '../config/nav'
import { currentUser, clearToken, saveUser } from '../utils/auth'
const route = useRoute()
const router = useRouter()
const user = computed(() => currentUser())
const items = computed(() => navForRole(user.value?.role))
const currentLabel = computed(() => (NAV.find(n => n.path === route.path) || {}).label || '同城缘')
function logout() { clearToken(); saveUser(null); router.push('/login') }
</script>
