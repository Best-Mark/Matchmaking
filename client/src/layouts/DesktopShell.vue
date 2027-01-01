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
        <div class="row" style="gap:14px">
          <strong>{{ currentLabel }}</strong>
          <button v-if="showCity" class="pc-city" @click="openCitySheet">⌖ {{ cityLabel(cityState.current) }} ▾</button>
        </div>
        <div class="row">
          <template v-if="user">
            <router-link to="/notifications" class="pc-bell" aria-label="通知中心">
              <span>🔔</span><span v-if="unread > 0" class="pc-bell-badge">{{ unread > 99 ? '99+' : unread }}</span>
            </router-link>
            <span class="muted">{{ user.nickname || '已登录' }}</span>
            <button class="btn btn-ghost btn-sm" @click="logout">退出</button>
          </template>
          <router-link v-else :to="'/login?redirect=' + encodeURIComponent(route.fullPath)" class="btn btn-sm">登录 / 注册</router-link>
        </div>
      </header>
      <main class="pc-content"><slot /></main>
    </div>
    <CityPicker v-if="showCity" v-model:open="cityState.open" :cities="cityState.meta.cities || []"
      :current="cityState.current" @pick="applyCity" />
  </div>
</template>
<script setup>
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { navForRole, NAV } from '../config/nav'
import { currentUser, clearToken, saveUser, authVersion } from '../utils/auth'
import { unread, refreshUnread } from '../utils/notifications'
import { cityState, cityLabel, openCitySheet, applyCity, ensureCityMeta } from '../utils/city'
import CityPicker from '../components/CityPicker.vue'
const route = useRoute()
const router = useRouter()
const user = computed(() => { void authVersion.value; return currentUser() })
const items = computed(() => navForRole(user.value))
const showCity = computed(() => route.path === '/discover')
const currentLabel = computed(() => (NAV.find(n => n.path === route.path) || (route.path === '/notifications' ? { label: '通知中心' } : {})).label || '同城缘')
watch(showCity, v => { if (!v) cityState.open = false })
function logout() { clearToken(); saveUser(null); router.push('/login') }
onMounted(() => { refreshUnread(); ensureCityMeta() })
</script>
<style scoped>
.pc-city { border: 1px solid var(--t-line); background: #fff; border-radius: 16px; padding: 5px 12px; font-size: 13px; color: var(--t-text); cursor: pointer; }
.pc-city:hover { border-color: var(--t-accent); color: var(--t-accent); }
.pc-bell { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 50%; background: #fff; }
.pc-bell-badge { position: absolute; top: -3px; right: -4px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--t-accent); color: #fff; font-size: 10px; line-height: 17px; text-align: center; }
</style>
