<template>
  <div class="page">
    <h2 class="title">发现 · 同城推荐</h2>
    <div class="tabs">
      <button class="tab" :class="{ active: tab === 'nearby' }" @click="tab = 'nearby'; load()">附近的人</button>
      <button class="tab" :class="{ active: tab === 'encounters' }" @click="tab = 'encounters'; load()">相遇轨迹</button>
    </div>
    <div v-if="guest" class="card row-between" style="flex-wrap:wrap">
      <div class="muted" style="flex:1;min-width:180px">游客可浏览脱敏概览；登录后按距离与契合度筛选并查看清晰照片</div>
      <router-link to="/login?redirect=/discover" class="btn btn-sm">登录 / 注册</router-link>
    </div>
    <div v-if="tab === 'nearby'" class="card">
      <div class="row-between" style="flex-wrap:wrap;margin-bottom:8px">
        <div class="row" style="flex-wrap:wrap;gap:6px">
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="cityOpen = true">⌖ {{ originCity }}</button>
          <span v-if="originQuality" class="tag tag-gray">{{ originQuality }}</span>
          <span class="muted">{{ cityTip }}</span>
        </div>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="cityOpen = true">切换城市</button>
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
    <CityPicker v-model:open="cityOpen" :cities="meta.cities || []" :current="selectedCity" @pick="onCityPick" />
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { getToken } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
import CityPicker from '../components/CityPicker.vue'
const router = useRouter(), toast = inject('toast')
const guest = computed(() => !getToken())
const tab = ref('nearby'), gender = ref(''), radius_km = ref(5)
const items = ref([]), loading = ref(false), busy = ref(false), tip = ref('')
const meta = ref({ cities: [], radius_options: [1, 3, 5, 10, 50], default_city: '成都', nearby_max_km: 50 })
const origin = ref({ city: '', source: '', quality: '' }), selectedCity = ref(''), cityOpen = ref(false)
const radiusOptions = computed(() => (meta.value.radius_options || [5]).map(n =>
  ({ value: n, label: n >= (meta.value.nearby_max_km || 50) ? '全城' : n + ' 公里' })))
const originCity = computed(() => selectedCity.value || origin.value.city || meta.value.default_city || '成都')
const originQuality = computed(() => ({ precise: '精确定位', ip: 'IP 定位', default: '默认城市', manual: '手动选择' }[origin.value.quality] || ''))
const cityTip = computed(() => origin.value.source === 'default' ? '授权定位或切换城市可更准确推荐' : '按城市与距离排序，距离分级模糊展示')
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
    if (res.origin) origin.value = res.origin
    if (res.radius_options && res.radius_options.length) {
      meta.value = Object.assign({}, meta.value, { radius_options: res.radius_options })
      if (!res.radius_options.includes(Number(radius_km.value))) radius_km.value = res.radius_options[0]
    }
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function loadMeta() {
  try { meta.value = await api.get('/geo/meta') } catch (e) {}
}
function onCityPick(c) {
  busy.value = true
  selectedCity.value = c.name
  origin.value = { city: c.name, source: 'city', quality: 'manual' }
  load().finally(() => { busy.value = false })
}
// 四级降级：浏览器 GPS → IP 定位 → 后台兜底城市中心；城市选点与默认城市均不落 tracks，避免脏轨迹
async function locate() {
  if (busy.value) return
  busy.value = true
  try {
    let gps = null
    if (navigator.geolocation) {
      gps = await new Promise(resolve => navigator.geolocation.getCurrentPosition(resolve, () => resolve(null),
        { timeout: 6000, maximumAge: 60000 })).catch(() => null)
    }
    if (gps) {
      const r = await api.post('/profile/location', { lat: gps.coords.latitude, lng: gps.coords.longitude, source: 'gps' })
      selectedCity.value = r.city || ''
      origin.value = { city: r.city || originCity.value, source: 'profile', quality: 'precise' }
      toast(r.city ? ('已按当前位置定位到 ' + r.city) : '定位成功')
      await load()
      return
    }
    try {
      const ip = await api.get('/geo/ip-locate')
      if (ip && ip.city) {
        selectedCity.value = ip.city
        origin.value = { city: ip.city, source: ip.source, quality: ip.quality || 'ip' }
        toast('已定位到 ' + ip.city + '，可点「切换城市」调整')
        await load()
        return
      }
    } catch (e) {}
    const city = meta.value.default_city || '成都'
    selectedCity.value = city
    origin.value = { city, source: 'city_center', quality: 'default' }
    toast('已使用默认城市 ' + city + '，可点「切换城市」调整')
    await load()
  } finally { busy.value = false }
}
onMounted(async () => { await loadMeta(); await load() })
</script>
