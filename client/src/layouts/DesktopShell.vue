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
          <router-link to="/notifications" class="pc-bell" aria-label="通知中心">
            <span>🔔</span><span v-if="unread > 0" class="pc-bell-badge">{{ unread > 99 ? '99+' : unread }}</span>
          </router-link>
          <span class="muted">{{ user?.nickname || '未登录' }}</span>
          <button class="btn btn-ghost btn-sm" @click="logout">退出</button>
        </div>
      </header>
      <main class="pc-content"><slot /></main>
    </div>
  </div>
</template>
<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { navForRole, NAV } from '../config/nav'
import { currentUser, clearToken, saveUser, authVersion } from '../utils/auth'
import { unread, refreshUnread } from '../utils/notifications'
const route = useRoute()
const router = useRouter()
const user = computed(() => { void authVersion.value; return currentUser() })
const items = computed(() => navForRole(user.value))
const currentLabel = computed(() => (NAV.find(n => n.path === route.path) || (route.path === '/notifications' ? { label: '通知中心' } : {})).label || '同城缘')
function logout() { clearToken(); saveUser(null); router.push('/login') }
onMounted(refreshUnread)
</script>
<style scoped>
.pc-bell { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 50%; background: #fff; }
.pc-bell-badge { position: absolute; top: -3px; right: -4px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--t-accent); color: #fff; font-size: 10px; line-height: 17px; text-align: center; }
</style>
