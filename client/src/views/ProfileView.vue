<template>
  <div class="page">
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!p" class="empty">资料不可用</div>
    <template v-else>
      <!-- 信息展示区：只放信息 -->
      <div class="card">
        <div class="row">
          <img v-if="p.avatar" class="avatar" :src="p.avatar" :alt="p.nickname" style="width:72px;height:72px" />
          <div v-else class="avatar" style="width:72px;height:72px">{{ (p.nickname || '?').slice(0, 1) }}</div>
          <div>
            <div style="font-size:20px;font-weight:600">{{ p.nickname }}</div>
            <div class="muted">{{ ageOf(p.birth_year) }}岁 · {{ p.height || '? ' }}cm · {{ p.city }}{{ p.district ? '·' + p.district : '' }}</div>
            <div class="muted">{{ p.distance_label || '' }} {{ p.occupation || '' }}</div>
          </div>
        </div>
        <div style="margin-top:12px">
          <span v-for="b in p.badges" :key="b.type" class="tag">{{ b.label }}</span>
          <span v-for="t in p.tags" :key="t" class="tag tag-gray">{{ t }}</span>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">基本资料</h3>
        <div class="row-between"><span class="muted">学历</span><span>{{ p.education || '—' }}</span></div>
        <div class="row-between"><span class="muted">职业</span><span>{{ p.occupation || '—' }}</span></div>
        <div class="row-between"><span class="muted">收入</span><span>{{ p.income || '—' }}</span></div>
        <div class="row-between"><span class="muted">婚况</span><span>{{ p.marital || '—' }}</span></div>
        <div class="row-between"><span class="muted">房车</span><span>{{ [p.house, p.car].filter(Boolean).join(' / ') || '—' }}</span></div>
      </div>
      <div v-if="p.marriage_view || p.family_bg || p.future_plan || p.about" class="card">
        <h3 class="title" style="font-size:16px">关于我</h3>
        <p v-if="p.marriage_view"><b>婚恋观：</b>{{ p.marriage_view }}</p>
        <p v-if="p.family_bg"><b>家庭背景：</b>{{ p.family_bg }}</p>
        <p v-if="p.future_plan"><b>未来规划：</b>{{ p.future_plan }}</p>
        <p v-if="p.about"><b>自我介绍：</b>{{ p.about }}</p>
      </div>
      <div v-if="p.photos && p.photos.length" class="card">
        <h3 class="title" style="font-size:16px">生活照</h3>
        <div class="row" style="flex-wrap:wrap"><img v-for="(src, i) in p.photos" :key="i" :src="src" style="width:88px;height:88px;object-fit:cover;border-radius:8px;margin:4px" /></div>
      </div>
      <!-- 操作层统一收进 dock -->
      <div v-if="!p.isOwner" class="dock">
        <div class="dock-inner">
          <button class="btn btn-ghost" :disabled="busy" @click="act('like')">{{ p.mutual ? '已双向奔赴' : '喜欢' }}</button>
          <button class="btn" :disabled="busy" @click="greet">打招呼</button>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const p = ref(null), loading = ref(true), busy = ref(false)
function ageOf(y) { return y ? new Date().getFullYear() - y : '?' }
async function load() {
  loading.value = true
  try { p.value = (await api.get('/profile/' + route.params.id)).profile }
  catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function greet() {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/interaction/greet', { to_user: route.params.id })
    toast('招呼已送达，等待对方回应')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function act(kind) {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.post('/interaction/like/' + route.params.id)
    toast(r.mutual ? '双向奔赴成功，可以畅聊了' : (r.liked ? '已表达喜欢' : '已取消喜欢'))
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
