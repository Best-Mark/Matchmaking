<template>
  <template v-if="open">
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between">
        <strong>选择城市</strong>
        <button class="btn btn-ghost btn-sm" @click="close">关闭</button>
      </div>
      <div class="muted" style="margin:6px 0 10px">按城市发现附近的人，仅展示分级模糊距离，不暴露精确位置。</div>
      <input v-model.trim="q" class="input" placeholder="输入城市名或拼音首字母，如「成都」「CD」" />
      <div class="row" style="margin-top:8px;flex-wrap:wrap">
        <button class="btn btn-sm" :disabled="busy" @click="useLocated">{{ busy ? '定位中…' : '⌖ 使用当前城市' }}</button>
        <span v-if="locatedCity" class="muted">{{ locatedCity }}</span>
      </div>
      <div style="max-height:46vh;overflow-y:auto;margin-top:10px">
        <div v-for="c in filtered" :key="c.code" class="sheet-item" :class="{ active: c.name === current }" style="text-align:left" @click="pick(c)">
          {{ c.name }} <span class="muted" style="margin-left:6px">{{ c.province }} {{ c.py }}</span>
        </div>
        <div v-if="!filtered.length" class="empty">没有匹配的城市，试试输入拼音首字母</div>
      </div>
    </div>
  </template>
</template>
<script setup>
import { ref, computed, inject } from 'vue'
import { api } from '../api'
const props = defineProps({
  open: { type: Boolean, default: false },
  cities: { type: Array, default: () => [] },
  current: { type: String, default: '' }
})
const emit = defineEmits(['update:open', 'pick'])
const toast = inject('toast')
const q = ref(''), busy = ref(false), locatedCity = ref('')
const filtered = computed(() => {
  const s = q.value.toUpperCase()
  const list = props.cities || []
  if (!s) return list.slice(0, 80)
  return list.filter(c => (c.name || '').includes(q.value) || (c.py || '').toUpperCase().includes(s) || (c.province || '').includes(q.value)).slice(0, 80)
})
function close() { emit('update:open', false) }
function pick(c) { emit('pick', c); close() }
async function useLocated() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.get('/geo/ip-locate')
    if (r.city) {
      locatedCity.value = r.city
      const hit = (props.cities || []).find(c => c.name === r.city)
      pick(hit || { code: r.city, name: r.city, province: r.province || '' })
    } else toast('暂未识别到城市，请从列表选择')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
</script>
