<template>
  <div class="page">
    <div class="row-between" style="flex-wrap:wrap;gap:8px">
      <h2 class="title">红娘榜</h2>
      <BottomSelect v-model="city" :options="cityOptions" style="width:150px" />
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="loadError" class="card">
      <div class="muted" style="color:var(--t-accent)">{{ loadError }}</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:8px" @click="load">重新加载</button>
    </div>
    <template v-else>
      <div v-if="!enabled" class="card empty">榜单暂未开放</div>
      <template v-else>
        <div v-if="badge" class="card">
          <div class="row-between" style="flex-wrap:wrap;gap:8px">
            <div>
              <div class="muted">我的红娘等级</div>
              <div style="font-size:18px;font-weight:600;margin-top:4px">{{ badge.level_name || '—' }}
                <span class="tag">{{ badge.score }} 分</span>
                <span v-if="badge.city_rank" class="tag tag-gray">{{ badge.city || '同城' }}第 {{ badge.city_rank }} 名</span>
              </div>
              <div class="muted" style="margin-top:6px">全站第 {{ badge.rank }} 名 · 面约完成 {{ badge.met_count }} 次 · 互选 {{ badge.mutual_count }} 对 · 完成率 {{ badge.completion_rate }}%</div>
            </div>
            <router-link to="/workbench" class="btn btn-sm btn-ghost">红娘工作台 ›</router-link>
          </div>
        </div>
        <div v-else-if="isLogin" class="card row-between" style="flex-wrap:wrap;gap:8px">
          <div class="muted">成为红娘，凭结业编号入驻并组建相亲团</div>
          <router-link to="/me/become-matchmaker" class="btn btn-sm">成为红娘 ›</router-link>
        </div>

        <div class="card">
          <div class="row-between" style="flex-wrap:wrap;gap:8px">
            <strong>综合榜 · {{ city ? city : '全部城市' }}</strong>
            <span class="muted" style="font-size:12px">面约完成 {{ Math.round((weights.met || 0) * 100) }}% · 互选 {{ Math.round((weights.mutual || 0) * 100) }}% · 完成率 {{ Math.round((weights.rate || 0) * 100) }}%</span>
          </div>
          <div class="muted" style="margin-top:6px;font-size:12px">按已完成的面约、双向互选与约见完成率综合评定，等级由综合分自动对应，仅作服务荣誉展示。</div>
          <div v-if="!items.length" class="empty">当前范围暂无上榜红娘</div>
          <div v-for="m in items" :key="m.user_id" class="rank-row">
            <span class="rank-no" :class="{ top: m.rank <= 3 }">{{ m.rank }}</span>
            <img v-if="m.avatar" class="avatar" :src="m.avatar" :alt="m.nickname" style="width:42px;height:42px" />
            <div v-else class="avatar" style="width:42px;height:42px">{{ (m.nickname || '红').slice(0, 1) }}</div>
            <div style="flex:1;min-width:0">
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <strong>{{ m.nickname }}</strong>
                <span class="tag">{{ m.level_name }}</span>
                <span v-if="city" class="tag tag-gray">{{ m.city || '未填城市' }}</span>
              </div>
              <div class="muted" style="margin-top:4px;font-size:12px">面约完成 {{ m.met_count }} 次 · 互选 {{ m.mutual_count }} 对 · 完成率 {{ m.completion_rate }}% · 相亲团 {{ m.circle_size }} 人</div>
            </div>
            <strong class="rank-score">{{ m.score }}<small>分</small></strong>
          </div>
          <div v-if="tiers.length" class="muted" style="margin-top:12px;font-size:12px;border-top:1px solid var(--t-line);padding-top:10px">
            等级阈值：{{ tiers.map(t => t.name + ' ≥ ' + t.min + ' 分').join(' · ') }}
          </div>
        </div>
      </template>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
import { currentUser } from '../utils/auth'
const toast = inject('toast')
const loading = ref(false), loadError = ref(''), items = ref([]), cities = ref([]), tiers = ref([])
const weights = ref({}), enabled = ref(true), city = ref(''), badge = ref(null)
const isLogin = computed(() => !!currentUser())
const cityOptions = computed(() => [{ value: '', label: '全部城市' }].concat((cities.value || []).map(c => ({ value: c, label: c }))))
async function load() {
  loading.value = true; loadError.value = ''
  try {
    const r = await api.get('/match/rankings', { city: city.value || undefined, limit: 50 })
    items.value = r.items || []; cities.value = r.cities || []; tiers.value = r.tiers || []
    weights.value = r.weights || {}; enabled.value = r.enabled !== false
  } catch (e) { loadError.value = e.message }
  finally { loading.value = false }
}
async function loadBadge() {
  if (!isLogin.value) return
  try { badge.value = (await api.get('/match/rankings/me', undefined, { silentAuth: true })).badge || null }
  catch (e) { badge.value = null }
}
onMounted(async () => { await Promise.all([load(), loadBadge()]) })
</script>
<style scoped>
.rank-row { display: flex; align-items: center; gap: 10px; padding: 12px 0; border-bottom: 1px solid var(--t-line); }
.rank-no { width: 26px; text-align: center; font-weight: 700; color: var(--t-muted); flex: none; }
.rank-no.top { color: var(--t-accent); }
.rank-score { font-size: 18px; color: var(--t-accent); flex: none; }
.rank-score small { font-size: 11px; margin-left: 2px; font-weight: 400; }
</style>
