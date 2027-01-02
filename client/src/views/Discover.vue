<template>
  <div class="page">
    <div class="row-between" style="align-items:center;gap:10px">
      <h2 class="title">发现 · 同城推荐</h2>
      <button v-if="!desktop" class="btn btn-sm btn-ghost" :disabled="busy" @click="openCitySheet">⌖ {{ originCity }} ▾</button>
    </div>
    <div class="tabs">
      <button class="tab" :class="{ active: tab === 'nearby' }" @click="tab = 'nearby'; load()">附近的人</button>
      <button class="tab" :class="{ active: tab === 'encounters' }" @click="tab = 'encounters'; load()">相遇轨迹</button>
    </div>
    <div v-if="guest" class="card row-between" style="flex-wrap:wrap">
      <div class="muted" style="flex:1;min-width:180px">游客可浏览脱敏概览；登录后按距离与契合度筛选并查看清晰照片</div>
      <router-link to="/login?redirect=/discover" class="btn btn-sm">登录 / 注册</router-link>
    </div>
    <div v-if="tab === 'nearby'" class="card">
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <span v-if="originQuality" class="tag tag-gray">{{ originQuality }}</span>
        <span class="muted">{{ cityTip }}</span>
      </div>
      <div v-if="!guest" class="row" style="flex-wrap:wrap">
        <BottomSelect v-model="gender" :options="[{ value: '', label: '不限性别' }, { value: 1, label: '男' }, { value: 2, label: '女' }]" placeholder="性别" style="width:130px" />
        <BottomSelect v-model="radius_km" :options="radiusOptions" placeholder="范围" style="width:130px" />
        <button class="btn btn-sm" :disabled="busy" @click="locate">{{ busy ? '定位中…' : '定位' }}</button>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="load">筛选</button>
      </div>
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="items.length === 0" class="empty">{{ tip || '附近暂无符合条件的用户，可切换城市或放宽筛选' }}</div>
    <div v-else class="grid2">
      <div v-for="p in items" :key="p.user_id" class="card" @click="goProfile(p.user_id)" style="cursor:pointer">
        <div class="row">
          <img v-if="p.avatar" class="avatar" :src="p.avatar" :alt="p.nickname" />
          <div v-else class="avatar">{{ (p.nickname || '?').slice(0, 1) }}</div>
          <div style="min-width:0">
            <div style="font-weight:600">{{ p.nickname }} <span v-if="p.locked" class="tag tag-gray">未解锁</span><span v-else-if="p.vip_level >= 2" class="tag">SVIP</span><span v-else-if="p.vip_level === 1" class="tag">VIP</span></div>
            <div class="muted">{{ p.locked ? (p.age || '?') + '岁' : ageOf(p.birth_year) + '岁' }} · {{ p.city || '未填城市' }}{{ p.locked ? '' : ' · ' + (p.education || '学历未填') }}</div>
          </div>
        </div>
        <div class="row" style="margin-top:10px;flex-wrap:wrap">
          <span v-if="p.distance_label" class="tag tag-gray">{{ p.distance_label }}</span>
          <span v-if="p.fusion" class="tag">{{ p.fusion.level_label }}</span>
          <span v-for="t in (p.fusion && p.fusion.shared || []).slice(0, 2)" :key="t" class="tag tag-gray">同好 · {{ t }}</span>
          <span v-if="p.overlap_count" class="tag">轨迹交集 {{ p.overlap_count }} 次</span>
          <span v-for="b in (p.badges || []).slice(0, 3)" :key="b.type" class="tag">{{ b.label }}</span>
        </div>
        <div v-if="p.occupation" class="muted" style="margin-top:8px">{{ p.occupation }}{{ p.locked ? '' : ' · ' + (p.income || '收入未填') }}</div>
        <div v-else-if="p.locked" class="muted" style="margin-top:8px">{{ guest ? '登录后开通会员可用礼遇值查看完整资料' : '开通会员后可用礼遇值查看完整资料' }}</div>
      </div>
    </div>
    <CityPicker v-if="!desktop" v-model:open="cityState.open" :cities="meta.cities || []" :current="selectedCity" @pick="onCityPick" />
  </div>
</template>
<script setup>
import { ref, computed, onMounted, onUnmounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { getToken } from '../utils/auth'
import { isPC, onDeviceChange } from '../utils/device'
import { cityState, cityLabel, openCitySheet, applyCity, syncOrigin, setCityMeta, onCityChange, initCity } from '../utils/city'
import BottomSelect from '../components/BottomSelect.vue'
import CityPicker from '../components/CityPicker.vue'
const router = useRouter(), toast = inject('toast')
const guest = computed(() => !getToken())
const desktop = ref(isPC())
onDeviceChange(() => { desktop.value = isPC() })
const tab = ref('nearby'), gender = ref(''), radius_km = ref(5)
const items = ref([]), loading = ref(false), busy = ref(false), tip = ref('')
const meta = ref({ cities: [], radius_options: [1, 3, 5, 10, 50], default_city: '成都', nearby_max_km: 50 })
const origin = ref({ city: '', source: '', quality: '' })
const selectedCity = computed(() => cityState.current)
const radiusOptions = computed(() => (meta.value.radius_options || [5]).map(n =>
  ({ value: n, label: n >= (meta.value.nearby_max_km || 50) ? '全城' : n + ' 公里' })))
const originCity = computed(() => cityLabel(selectedCity.value || origin.value.city))
const originQuality = computed(() => ({ ip: 'IP 定位', default: '默认城市', manual: '所选城市' }[origin.value.quality] || ''))
const cityTip = computed(() => origin.value.source === 'default' ? '按默认城市推荐，可点城市切换' : '按城市与距离排序，距离分级模糊展示')
let offCity = null
function ageOf(y) { return y ? new Date().getFullYear() - y : '? ' }
function goProfile(id) { router.push('/profile/' + id) }
async function load() {
  if (loading.value) return
  loading.value = true; tip.value = ''
  try {
    const res = tab.value === 'nearby'
      ? await api.get('/discover/nearby', { radius_km: radius_km.value, gender: gender.value || undefined, city: selectedCity.value || undefined })
      : await api.get('/discover/encounters')
    items.value = res.items || []
    tip.value = res.tip || ''
    if (res.origin) { origin.value = res.origin; syncOrigin(res.origin) }
    if (res.radius_options && res.radius_options.length) {
      meta.value = Object.assign({}, meta.value, { radius_options: res.radius_options })
      if (!res.radius_options.includes(Number(radius_km.value))) radius_km.value = res.radius_options[0]
    }
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function loadMeta() {
  try { meta.value = await api.get('/geo/meta'); setCityMeta(meta.value) } catch (e) {}
}
function onCityPick(c) { applyCity(c) }
function reloadForCity() {
  busy.value = true
  origin.value = { city: cityState.current, source: 'city', quality: 'manual' }
  load().finally(() => { busy.value = false })
}
// 服务端自动定位：公网 IP 定位 → 后台兜底城市中心；不请求浏览器 GPS、不落精确坐标
async function locate() {
  if (busy.value) return
  busy.value = true
  try {
    try {
      const ip = await api.get('/geo/ip-locate')
      if (ip && ip.city) {
        origin.value = { city: ip.city, source: ip.source, quality: ip.quality || 'ip' }
        syncOrigin(origin.value)
        toast('已定位到 ' + cityLabel(ip.city) + '，可点城市切换')
        await load()
        return
      }
    } catch (e) {}
    const city = meta.value.default_city || '成都'
    origin.value = { city, source: 'city_center', quality: 'default' }
    syncOrigin(origin.value)
    toast('已使用默认城市 ' + city + '，可点城市切换')
    await load()
  } finally { busy.value = false }
}
onMounted(async () => {
  offCity = onCityChange(reloadForCity)
  await initCity()
  meta.value = Object.assign({}, meta.value, cityState.meta)
  await loadMeta()
  await load()
})
onUnmounted(() => { if (offCity) offCity() })
</script>
