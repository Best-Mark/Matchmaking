<template>
  <div v-if="group" class="card">
    <div class="row-between" style="margin-bottom:8px">
      <h3 class="title" style="font-size:16px">{{ group.label }}</h3>
      <span class="muted" style="font-size:12px">保存即刻生效</span>
    </div>
    <div v-if="group.hint" class="muted" style="margin-bottom:12px">{{ group.hint }}</div>
    <div v-for="f in group.fields" :key="f.key" :data-config-key="f.key" class="field" :class="{ 'field-focus': (highlight || []).includes(f.key) }">
      <label>{{ f.label }}</label>
      <template v-if="f.type === 'switch'">
        <button class="btn btn-sm" :class="f.value === '1' ? '' : 'btn-ghost'" :disabled="busy" @click="save(f, f.value === '1' ? '0' : '1')">{{ f.value === '1' ? '已启用' : '未启用' }}</button>
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
      </template>
      <template v-else-if="f.type === 'json'">
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-bottom:6px">{{ f.hint }}</div>
        <ConfigJsonEditor :field="f" :busy="busy" @save="onStructuredSave" @invalid="toast" />
      </template>
      <template v-else-if="f.options && f.options.length">
        <select v-model="draft[f.key]" class="input" :disabled="busy">
          <option v-for="op in optionsOf(f)" :key="op.value" :value="op.value">{{ op.label }}</option>
        </select>
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
        <div class="row" style="margin-top:6px">
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="save(f, draft[f.key])">保存</button>
        </div>
      </template>
      <template v-else-if="f.type === 'secret_text'">
        <textarea v-model="draft[f.key]" class="input" rows="3"
          :placeholder="f.value ? '已配置，粘贴新 PEM / Base64 后保存；不填保持不变' : '粘贴私钥或公钥内容（支持完整 PEM 或裸 Base64）'" />
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
        <div class="row" style="margin-top:6px">
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="save(f, draft[f.key])">保存</button>
          <button v-if="f.value" class="btn btn-sm btn-ghost" :disabled="busy" @click="clearSecret(f)">清除密钥</button>
        </div>
      </template>
      <template v-else>
        <input v-model="draft[f.key]" :type="f.type === 'password' ? 'password' : 'text'"
          :placeholder="f.type === 'password' ? (f.value ? '已配置，输入新值后保存；不填保持不变' : '请输入') : ''" />
        <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
        <div class="row" style="margin-top:6px">
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="save(f, draft[f.key])">保存</button>
          <button v-if="f.type === 'password' && f.value" class="btn btn-sm btn-ghost" :disabled="busy" @click="clearSecret(f)">清除密钥</button>
        </div>
      </template>
    </div>
  </div>
</template>
<script setup>
import { ref, watch, inject } from 'vue'
import { api } from '../api'
import ConfigJsonEditor from './ConfigJsonEditor.vue'
const props = defineProps({ group: { type: Object, default: null }, highlight: { type: Array, default: () => [] } })
const emit = defineEmits(['saved'])
const toast = inject('toast')
const busy = ref(false), draft = ref({})
// 从状态/连通检测直通过来时，滚动到首个待补字段并高亮提示
watch(() => [props.group, props.highlight], () => {
  const keys = props.highlight || []
  if (!keys.length) return
  setTimeout(() => {
    const el = keys.map(k => document.querySelector(`[data-config-key="${k}"]`)).find(Boolean)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, 60)
}, { deep: false })
function syncDraft() {
  const next = {}
  for (const f of (props.group && props.group.fields) || []) {
    if (f.type !== 'switch' && f.type !== 'json') next[f.key] = (f.type === 'password' || f.type === 'secret_text') ? '' : (f.value || '')
  }
  draft.value = next
}
watch(() => props.group, syncDraft, { immediate: true, deep: false })
function optionsOf(f) {
  const cur = String(f.value || '')
  const opts = f.options || []
  if (cur && !opts.some(o => String(o.value) === cur)) return [{ value: cur, label: cur + '（当前值）' }].concat(opts)
  return opts
}
async function save(f, value, clear = false) {
  if (busy.value) return
  if ((f.type === 'password' || f.type === 'secret_text') && !clear && !String(value == null ? '' : value).trim()) {
    toast('请输入新值后保存；如需清空请点「清除密钥」')
    return
  }
  busy.value = true
  try {
    await api.put('/admin/config/' + f.key, { value, clear })
    toast(clear ? ('已清除 ' + f.label) : ('已保存 ' + f.label))
    syncDraft()
    emit('saved')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
function clearSecret(f) { save(f, '', true) }
function onStructuredSave(payload) { save({ key: payload.key, type: 'json', label: (props.group.fields.find(f => f.key === payload.key) || {}).label || payload.key }, payload.value) }
</script>
<style scoped>
.field-focus { border-left: 3px solid var(--t-accent, #c0392b); padding: 8px 10px; margin-left: -13px; background: rgba(192, 57, 43, .06); border-radius: 6px; }
</style>
