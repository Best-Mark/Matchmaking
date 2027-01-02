<template>
  <template v-if="open">
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between">
        <strong>选择城市</strong>
        <button class="btn btn-ghost btn-sm" @click="close">关闭</button>
      </div>
      <div class="muted" style="margin:6px 0 10px">按城市发现附近的人，仅展示分级模糊距离，不暴露精确位置。</div>
      <div v-if="currentCity" class="city-current">当前城市：<strong>{{ currentCity }}</strong></div>
      <input v-model.trim="q" class="input" placeholder="输入城市名或拼音首字母，如「成都」「CD」" />
      <div class="row" style="margin-top:8px;flex-wrap:wrap">
        <button class="btn btn-sm" :disabled="busy" @click="useLocated">{{ busy ? '定位中…' : '⌖ 使用当前城市' }}</button>
        <span v-if="locatedCity" class="muted">{{ locatedCity }}</span>
      </div>
      <div ref="listRef" class="city-list">
        <div v-for="c in filtered" :key="c.code" class="sheet-item" :class="{ active: isCurrent(c), current: isCurrent(c) }" style="text-align:left" @click="pick(c)">
          {{ c.name }} <span class="muted" style="margin-left:6px">{{ c.province }} {{ c.py }}</span>
          <span v-if="isCurrent(c)" class="city-here">当前</span>
        </div>
        <div v-if="!filtered.length" class="empty">没有匹配的城市，试试输入拼音首字母</div>
      </div>
    </div>
  </template>
</template>
<script setup>
import { ref, computed, inject, watch, nextTick } from 'vue'
import { api } from '../api'
import { cityLabel } from '../utils/city'
const props = defineProps({
  open: { type: Boolean, default: false },
  cities: { type: Array, default: () => [] },
  current: { type: String, default: '' }
})
const emit = defineEmits(['update:open', 'pick'])
const toast = inject('toast')
const q = ref(''), busy = ref(false), locatedCity = ref(''), listRef = ref(null)
const currentCity = computed(() => cityLabel(props.current))
const isCurrent = c => cityLabel(c.name) === currentCity.value
const filtered = computed(() => {
  const s = q.value.toUpperCase()
  const list = props.cities || []
  const hit = list.find(isCurrent)
  const base = s
    ? list.filter(c => (c.name || '').includes(q.value) || (c.py || '').toUpperCase().includes(s) || (c.province || '').includes(q.value)).slice(0, 80)
    : list.slice(0, 80)
  // 当前城市始终置顶展示，不受 80 条截断与城市排序影响；若定位到的城市不在城市库中，也补一条可选项
  const cur = hit || (currentCity.value && /[\u4e00-\u9fa5]/.test(currentCity.value)
    && (!s || currentCity.value.includes(q.value))
    ? { code: currentCity.value, name: currentCity.value, province: '', py: '' } : null)
  if (cur && !base.some(c => c.code === cur.code)) return [cur].concat(base)
  if (cur && base[0] && base[0].code !== cur.code) return [cur].concat(base.filter(c => c.code !== cur.code))
  return base
})
function close() { emit('update:open', false) }
function pick(c) { emit('pick', c); close() }
function scrollToCurrent() {
  const el = listRef.value
  if (!el) return
  const cur = el.querySelector('.sheet-item.current')
  if (cur) el.scrollTop = Math.max(0, cur.offsetTop - el.offsetTop)
}
async function useLocated() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.get('/geo/ip-locate')
    if (r.city) {
      locatedCity.value = cityLabel(r.city)
      const hit = (props.cities || []).find(c => c.name === locatedCity.value)
      pick(hit || { code: locatedCity.value, name: locatedCity.value, province: r.province || '' })
    } else toast('暂未识别到城市，请从列表选择')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
watch(() => props.open, async v => {
  if (!v) return
  q.value = ''
  await nextTick()
  scrollToCurrent()
})
</script>
<style scoped>
.city-current { padding: 8px 12px; margin-bottom: 10px; border-radius: 10px; background: var(--t-accent-soft); color: var(--t-accent); font-size: 13px; }
.city-list { max-height: 46vh; overflow-y: auto; margin-top: 10px; }
.city-here { float: right; font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--t-accent); color: #fff; }
.sheet-item.current { border-color: var(--t-accent); }
</style>
