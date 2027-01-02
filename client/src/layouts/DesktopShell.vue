<template>
  <div class="pc-shell">
    <aside class="pc-side">
      <div class="pc-brand">同城缘 · 严肃婚恋</div>
      <nav class="pc-nav">
        <router-link v-for="n in items" :key="n.path" :to="n.path">
          <NavIcon :name="n.iconKey" :fallback="n.icon" :size="17" /><span>{{ n.label }}</span>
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
            <div class="pc-user-wrap">
              <button class="pc-user" :class="{ active: userMenu }" aria-haspopup="menu" :aria-expanded="userMenu" @click="userMenu = !userMenu">
                <span class="pc-user-name">{{ user.nickname || '已登录' }}</span><span class="pc-caret">▾</span>
              </button>
              <div v-if="userMenu" class="pc-user-menu" role="menu">
                <router-link to="/me" role="menuitem" @click="closeUserMenu"><span>◎</span> 个人中心</router-link>
                <router-link to="/me/account" role="menuitem" @click="closeUserMenu"><span>◉</span> 账号资料</router-link>
                <router-link v-if="user.role === 'seeker'" to="/me/become-matchmaker" role="menuitem" @click="closeUserMenu"><span>✦</span> 成为红娘</router-link>
                <router-link to="/notifications" role="menuitem" @click="closeUserMenu">
                  <span>🔔</span> 通知中心 <em v-if="unread > 0">{{ unread > 99 ? '99+' : unread }}</em>
                </router-link>
                <div class="pc-user-sep"></div>
                <button role="menuitem" class="pc-user-exit" @click="logout">退出登录</button>
              </div>
            </div>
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
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { navForRole, NAV } from '../config/nav'
import { currentUser, clearToken, saveUser, authVersion } from '../utils/auth'
import { unread, refreshUnread } from '../utils/notifications'
import { cityState, cityLabel, openCitySheet, applyCity, initCity } from '../utils/city'
import CityPicker from '../components/CityPicker.vue'
import NavIcon from '../components/NavIcon.vue'
const route = useRoute()
const router = useRouter()
const userMenu = ref(false)
const user = computed(() => { void authVersion.value; return currentUser() })
const items = computed(() => navForRole(user.value, false, true))
const showCity = computed(() => route.path === '/discover')
const currentLabel = computed(() => (route.path === '/me' ? '个人中心'
  : (NAV.find(n => n.path === route.path) || (route.path === '/notifications' ? { label: '通知中心' } : {})).label) || '同城缘')
watch(showCity, v => { if (!v) cityState.open = false })
watch(() => route.fullPath, () => { userMenu.value = false })
function closeUserMenu() { userMenu.value = false }
function onDocClick(e) {
  if (!userMenu.value) return
  if (e.target && e.target.closest && e.target.closest('.pc-user-wrap')) return
  userMenu.value = false
}
function logout() { userMenu.value = false; clearToken(); saveUser(null); router.push('/login') }
onMounted(async () => { refreshUnread(); await initCity(); document.addEventListener('click', onDocClick) })
onUnmounted(() => { document.removeEventListener('click', onDocClick) })
</script>
<style scoped>
.pc-city { border: 1px solid var(--t-line); background: #fff; border-radius: 16px; padding: 5px 12px; font-size: 13px; color: var(--t-text); cursor: pointer; }
.pc-city:hover { border-color: var(--t-accent); color: var(--t-accent); }
.pc-bell { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 50%; background: #fff; }
.pc-bell-badge { position: absolute; top: -3px; right: -4px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--t-accent); color: #fff; font-size: 10px; line-height: 17px; text-align: center; }
.pc-user-wrap { position: relative; }
.pc-user { display: inline-flex; align-items: center; gap: 6px; border: 1px solid transparent; background: transparent; border-radius: 16px; padding: 5px 10px; font-size: 13px; color: var(--t-text); cursor: pointer; }
.pc-user:hover, .pc-user.active { background: #f8f5f4; border-color: var(--t-line); }
.pc-user-name { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pc-caret { font-size: 10px; color: var(--t-muted, #888); }
.pc-user-menu { position: absolute; top: calc(100% + 8px); right: 0; min-width: 168px; background: #fff; border: 1px solid var(--t-line); border-radius: 12px; box-shadow: 0 10px 30px rgba(15, 23, 42, .12); padding: 6px; z-index: 130; }
.pc-user-menu a, .pc-user-exit { display: flex; align-items: center; gap: 8px; width: 100%; padding: 9px 12px; border: 0; border-radius: 8px; background: transparent; font-size: 13px; color: var(--t-text); text-align: left; cursor: pointer; }
.pc-user-menu a:hover, .pc-user-exit:hover { background: var(--t-accent-soft, #fdf2f2); color: var(--t-accent); }
.pc-user-menu em { margin-left: auto; font-style: normal; font-size: 11px; padding: 0 6px; border-radius: 9px; background: var(--t-accent); color: #fff; line-height: 17px; }
.pc-user-sep { height: 1px; background: var(--t-line); margin: 5px 4px; }
.pc-user-exit { color: var(--t-accent); }
</style>
