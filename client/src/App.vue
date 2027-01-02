<template>
  <DesktopShell v-if="usePC">
    <router-view />
  </DesktopShell>
  <template v-else>
    <router-view />
    <router-link v-if="showBell" to="/notifications" class="bell" aria-label="通知中心">
      <span>🔔</span><span v-if="unread > 0" class="bell-badge">{{ unread > 99 ? '99+' : unread }}</span>
    </router-link>
    <nav v-if="showTabbar" class="tabbar">
      <div class="tabbar-inner">
        <router-link v-for="n in tabs" :key="n.path" :to="n.path" :class="{ active: route.path === n.path }">
          <span class="ico"><NavIcon :name="n.iconKey" :fallback="n.icon" :size="22" /></span><span>{{ n.label }}</span>
        </router-link>
      </div>
    </nav>
  </template>
  <LoginPrompt />
  <div v-if="toast" class="toast">{{ toast }}</div>
</template>
<script setup>
import { computed, ref, provide, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import DesktopShell from './layouts/DesktopShell.vue'
import LoginPrompt from './components/LoginPrompt.vue'
import NavIcon from './components/NavIcon.vue'
import { isPC } from './utils/device'
import { navForRole } from './config/nav'
import { currentUser, getToken, authVersion } from './utils/auth'
import { unread, refreshUnread } from './utils/notifications'

const route = useRoute()
const toast = ref('')
let timer = null
function showToast(msg) {
  toast.value = msg
  clearTimeout(timer)
  timer = setTimeout(() => { toast.value = '' }, 2400)
}
provide('toast', showToast)
provide('refreshUnread', refreshUnread)

const usePC = computed(() => isPC() && !route.meta.standalone && route.path !== '/profile/' + route.params.id)
const showTabbar = computed(() => !route.meta.standalone && !['/profile/' + route.params.id, '/me/profile', '/me/account', '/me/membership', '/notifications'].includes(route.path))
const showBell = computed(() => { void authVersion.value; return !!getToken() && !route.meta.standalone && route.path !== '/login' })
const tabs = computed(() => { void authVersion.value; return navForRole(currentUser(), true) })

watch(() => route.fullPath, () => refreshUnread())
onMounted(refreshUnread)
onUnmounted(() => { clearTimeout(timer) })
</script>
