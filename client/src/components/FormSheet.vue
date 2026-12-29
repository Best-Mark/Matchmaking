<template>
  <template v-if="open">
    <!-- 表单弹层只认按钮关闭，防误触遮罩丢数据 -->
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between" style="margin-bottom:10px"><strong>{{ title }}</strong><button class="btn btn-ghost btn-sm" :disabled="busy" @click="emit('close')">关闭</button></div>
      <div v-for="f in fields" :key="f.key" class="field">
        <label>{{ f.label }}</label>
        <textarea v-if="f.type === 'textarea'" v-model.trim="form[f.key]" :placeholder="f.placeholder || ''"
          :rows="f.rows || 3" :maxlength="f.maxlength || 500"></textarea>
        <input v-else v-model.trim="form[f.key]" :type="f.type || 'text'" :placeholder="f.placeholder || ''"
          :maxlength="f.maxlength || 120" />
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
      </div>
      <div v-if="error" class="muted" style="color:var(--t-accent);margin-bottom:8px">{{ error }}</div>
      <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="submit">{{ busy ? '提交中…' : (submitText || '保存') }}</button>
    </div>
  </template>
</template>
<script setup>
import { reactive, ref, watch } from 'vue'
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '填写信息' },
  fields: { type: Array, default: () => [] },
  initial: { type: Object, default: () => ({}) },
  busy: { type: Boolean, default: false },
  submitText: { type: String, default: '保存' },
  validate: { type: Function, default: null }
})
const emit = defineEmits(['close', 'submit'])
const form = reactive({})
const error = ref('')
watch(() => props.open, v => {
  if (!v) return
  error.value = ''
  for (const k of Object.keys(form)) delete form[k]
  for (const f of props.fields) form[f.key] = props.initial[f.key] == null ? '' : String(props.initial[f.key])
}, { immediate: true })
function submit() {
  if (props.busy) return
  for (const f of props.fields) {
    const val = String(form[f.key] == null ? '' : form[f.key]).trim()
    if (f.required && !val) { error.value = '请填写' + f.label; return }
    if (f.min != null && val.length && val.length < f.min) { error.value = f.label + '至少 ' + f.min + ' 个字符'; return }
  }
  if (props.validate) {
    const msg = props.validate(form)
    if (msg) { error.value = msg; return }
  }
  error.value = ''
  emit('submit', Object.assign({}, form))
}
</script>
