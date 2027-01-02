<template>
  <svg v-if="paths" class="nav-ico" :style="{ width: size + 'px', height: size + 'px' }" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-for="(d, i) in paths" :key="i" :d="d" />
  </svg>
  <span v-else>{{ fallback }}</span>
</template>
<script setup>
import { computed } from 'vue'
// 导航图标唯一真相源：语义化线性图标，避免几何字符在手机字体下渲染成无意义图形
const ICONS = {
  discover: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', 'M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5Z'],
  feed: ['M4 7a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Z', 'M9 11h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z', 'M7 9h5', 'M11 14h5'],
  arrangements: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z', 'M8 3v4', 'M16 3v4', 'M4 10h16', 'M12 18s-3-2-3-4a1.7 1.7 0 0 1 3-1 1.7 1.7 0 0 1 3 1c0 2-3 4-3 4Z'],
  activities: ['M5 20V4', 'M5 5h12l-2 3 2 3H5', 'M10 20h10', 'M15 20v-4'],
  me: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 20a8 8 0 0 1 16 0'],
  credits: ['M12 3l2.6 5.3 5.9.9-4.3 4.2 1 5.9-5.2-2.7-5.2 2.7 1-5.9-4.3-4.2 5.9-.9L12 3Z'],
  workbench: ['M4 7h16', 'M4 12h16', 'M4 17h16', 'M9 5v4', 'M15 10v4', 'M10 15v4'],
  circle: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M3 19a6 6 0 0 1 12 0', 'M17 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', 'M16 13a5 5 0 0 1 5 5'],
  earnings: ['M4 7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z', 'M15 12h5', 'M17 9v6'],
  rankings: ['M8 21h8', 'M12 17v4', 'M7 4h10v5a5 5 0 0 1-10 0V4Z', 'M7 6H4v2a3 3 0 0 0 3 3', 'M17 6h3v2a3 3 0 0 1-3 3'],
  admin: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z']
}
const props = defineProps({ name: String, fallback: { type: String, default: '' }, size: { type: Number, default: 22 } })
const paths = computed(() => ICONS[props.name] || null)
</script>
<style scoped>
.nav-ico { display: block; flex: none; }
</style>
