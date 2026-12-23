<template>
  <DesktopShell v-if="usePC">
    <router-view />
  </DesktopShell>
  <template v-else>
    <router-view />
    <nav v-if="showTabbar" class="tabbar">
      <div class="tabbar-inner">
        <router-link v-for="n in tabs" :key="n.path" :to="n.path" :class="{ active: route.path === n.path }">
          <span class="ico">{{ n.icon }}</span><span>{{ n.label }}</span>
        </router-link>
      </div>
    </nav>
  </template>
  <div v-if="toast" class="toast">{{ toast }}</div>
</template>
<script setup>
import { computed, ref, provide } from 'vue'
import { useRoute } from 'vue-router'
import DesktopShell from './layouts/DesktopShell.vue'
import { isPC } from './utils/device'
import { navForRole } from './config/nav'
import { currentUser } from './utils/auth'

const route = useRoute()
const toast = ref('')
let timer = null
function showToast(msg) {
  toast.value = msg
  clearTimeout(timer)
  timer = setTimeout(() => { toast.value = '' }, 2400)
}
provide('toast', showToast)

const usePC = computed(() => isPC() && !route.meta.standalone && route.path !== '/profile/' + route.params.id)
const showTabbar = computed(() => !route.meta.standalone && !['/profile/' + route.params.id, '/me/profile', '/me/account', '/me/membership', '/chat'].includes(route.path))
const tabs = computed(() => navForRole(currentUser()?.role, true))
</script>
