<template>
  <div class="page">
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!data" class="empty">资料不可用</div>
    <template v-else>
      <!-- 信息展示区：只放信息，绝不展示联系信息 -->
      <template v-if="data.locked">
        <div class="card">
          <div class="row">
            <img v-if="data.brief.avatar" class="avatar" :src="data.brief.avatar" style="width:72px;height:72px" />
            <div v-else class="avatar" style="width:72px;height:72px">{{ (data.brief.nickname || '?').slice(0, 1) }}</div>
            <div>
              <div style="font-size:20px;font-weight:600">{{ data.brief.nickname }} <span class="tag">未解锁</span></div>
              <div class="muted">{{ data.brief.age || '?' }}岁 · {{ data.brief.city || '未填城市' }}</div>
            </div>
          </div>
          <div class="muted" style="margin-top:14px">{{ data.tip }}</div>
        </div>
      </template>
      <template v-else>
        <div class="card">
          <div class="row">
            <img v-if="p.avatar" class="avatar" :src="p.avatar" :alt="p.nickname" style="width:72px;height:72px" />
            <div v-else class="avatar" style="width:72px;height:72px">{{ (p.nickname || '?').slice(0, 1) }}</div>
            <div>
              <div style="font-size:20px;font-weight:600">{{ p.nickname }} <span v-if="p.vip_level >= 2" class="tag">SVIP</span><span v-else-if="p.vip_level === 1" class="tag">VIP</span></div>
              <div class="muted">{{ ageOf(p.birth_year) }}岁 · {{ p.height || '?' }}cm · {{ p.city }}{{ p.district ? '·' + p.district : '' }}</div>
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
      </template>
      <!-- 操作层统一收进 dock -->
      <div v-if="!p || !p.isOwner" class="dock">
        <div class="dock-inner">
          <button v-if="data.locked" class="btn" :disabled="busy" @click="creditBalance < viewCost ? goCredits() : unlock()">
            {{ busy ? '处理中…' : (creditBalance < viewCost ? '权益值不足 · 去充值' : '消耗 ' + viewCost + ' 权益值查看') }}
          </button>
          <template v-else>
            <button class="btn" :disabled="busy" @click="interest">表达中意</button>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const data = ref(null), loading = ref(true), busy = ref(false), viewCost = ref(20), creditBalance = ref(0)
const p = computed(() => data.value && !data.value.locked ? data.value.profile : null)
function ageOf(y) { return y ? new Date().getFullYear() - y : '?' }
async function load() {
  loading.value = true
  try {
    data.value = await api.get('/profile/' + route.params.id)
    const m = await api.get('/membership/mine')
    viewCost.value = m.credit_view_cost || data.value.view_cost || 20
    creditBalance.value = m.credit_balance || 0
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
function goCredits() { router.push('/me/credits') }
async function unlock() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.post('/access/unlock', { target_id: route.params.id })
    toast('已解锁，可查看完整资料（不含联系方式）· 剩余 ' + r.balance + ' 权益值')
    await load()
  } catch (e) {
    toast(e.message)
    if (e.code === 'CREDIT_NOT_ENOUGH') goCredits()
  } finally { busy.value = false }
}
async function interest() {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/interests', { to_user: route.params.id })
    toast('已表达中意，将交由双方红娘组织面约见')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
