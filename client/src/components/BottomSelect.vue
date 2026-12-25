<template>
  <div class="bs-wrap">
    <button type="button" class="input bs-trigger" @click="open = !open">
      <span>{{ currentLabel || placeholder }}</span><span class="muted">▾</span>
    </button>
    <template v-if="open">
      <!-- 弹层只认按钮关闭，防表单误触遮罩丢数据 -->
      <div class="mask"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:8px"><strong>请选择</strong><button class="btn btn-ghost btn-sm" @click="open = false">关闭</button></div>
        <div v-for="o in normalized" :key="o.value" class="sheet-item" :class="{ active: o.value === modelValue }" @click="pick(o.value)">{{ o.label }}</div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' }
})
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const normalized = computed(() => props.options.map(o => typeof o === 'object' ? o : { value: o, label: o }))
const currentLabel = computed(() => {
  const hit = normalized.value.find(o => o.value === props.modelValue)
  return hit ? hit.label : ''
})
function pick(v) { emit('update:modelValue', v); open.value = false }
</script>
<style scoped>
.bs-wrap { position: relative; }
.bs-trigger { display: flex; align-items: center; justify-content: space-between; text-align: left; }
</style>
