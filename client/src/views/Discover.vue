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
    <div v-if="tab === 'nearby' && !guest" class="card">
      <div class="row" style="flex-wrap:wrap">
        <BottomSelect v-model="gender" :options="[{ value: '', label: '不限性别' }, { value: 1, label: '男' }, { value: 2, label: '女' }]" placeholder="性别" style="width:130px" />
        <BottomSelect v-model="radius_km" :options="[{ value: 3, label: '3 公里' }, { value: 5, label: '5 公里' }, { value: 10, label: '10 公里' }, { value: 50, label: '全城' }]" placeholder="范围" style="width:130px" />
        <button class="btn btn-sm" :disabled="busy" @click="locate">定位</button>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="load">筛选</button>
      </div>
    </div>
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="items.length === 0" class="empty">{{ tip || '暂无符合条件的用户，可完善资料或放宽筛选' }}</div>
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
        <div v-else-if="p.locked" class="muted" style="margin-top:8px">{{ guest ? '登录后开通会员可用权益值查看完整资料' : '开通会员后可用权益值查看完整资料' }}</div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { getToken } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
const router = useRouter(), toast = inject('toast')
const guest = computed(() => !getToken())
const tab = ref('nearby'), gender = ref(''), radius_km = ref(5)
const items = ref([]), loading = ref(false), busy = ref(false), tip = ref('')
function ageOf(y) { return y ? new Date().getFullYear() - y : '? ' }
function goProfile(id) { router.push('/profile/' + id) }
async function load() {
  if (loading.value) return
  loading.value = true; tip.value = ''
  try {
    const res = tab.value === 'nearby'
      ? await api.get('/discover/nearby', { radius_km: radius_km.value, gender: gender.value || undefined })
      : await api.get('/discover/encounters')
    items.value = res.items || []
    tip.value = res.tip || ''
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function locate() {
  if (busy.value || !navigator.geolocation) return toast('当前环境不支持定位，可在资料页填写城市')
  busy.value = true
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }))
    await api.post('/profile/location', { lat: pos.coords.latitude, lng: pos.coords.longitude })
    toast('定位成功'); load()
  } catch (e) { toast('定位失败，可手动填写所在城市') }
  finally { busy.value = false }
}
onMounted(load)
</script>
