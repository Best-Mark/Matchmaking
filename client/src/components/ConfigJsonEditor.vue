<template>
  <div class="cje">
    <!-- 结构化数组：每条记录一张行卡，代码自动生成，杜绝手写 JSON -->
    <template v-if="schema.kind === 'rows'">
      <div v-if="!rows.length" class="muted" style="margin-bottom:8px">{{ schema.empty || '暂无数据，点击下方添加' }}</div>
      <div v-for="(row, i) in rows" :key="i" class="cje-row">
        <div class="row-between" style="margin-bottom:6px">
          <strong>{{ schema.rowLabel || '第' + (i + 1) + '项' }} {{ row.name || row.code || '' }}</strong>
          <button type="button" class="btn btn-ghost btn-sm" @click="removeRow(i)">删除</button>
        </div>
        <div class="cje-grid">
          <div v-for="col in schema.columns" :key="col.key" class="field" style="margin-bottom:4px">
            <label>{{ col.label }}</label>
            <template v-if="col.type === 'bool'">
              <button type="button" class="btn btn-sm" :class="row[col.key] ? '' : 'btn-ghost'" @click="row[col.key] = !row[col.key]">{{ row[col.key] ? '启用' : '停用' }}</button>
            </template>
            <template v-else-if="col.type === 'checklist'">
              <div class="row" style="flex-wrap:wrap;gap:6px">
                <label v-for="op in col.options" :key="op.value" class="muted row" style="gap:4px;cursor:pointer">
                  <input type="checkbox" :checked="(row[col.key] || []).includes(op.value)" @change="toggleCheck(row, col.key, op.value)" />{{ op.label }}
                </label>
              </div>
            </template>
            <template v-else-if="col.type === 'yuan'">
              <input v-model.number="row[col.key]" type="number" min="0" step="0.01" :placeholder="col.placeholder || '金额（元）'" />
            </template>
            <template v-else-if="col.type === 'number'">
              <input v-model.number="row[col.key]" type="number" :min="col.min != null ? col.min : 0" :step="col.step || 1" />
            </template>
            <template v-else>
              <input v-model.trim="row[col.key]" type="text" :placeholder="col.placeholder || ''" />
            </template>
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-ghost" style="margin-top:8px" @click="addRow">＋ 添加{{ schema.addLabel || '一项' }}</button>
    </template>

    <!-- 结构化字符串/数字列表：标签点删 + 输入新增 -->
    <template v-else-if="schema.kind === 'list'">
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <span v-for="(v, i) in list" :key="i" class="tag cje-chip" @click="removeItem(i)">{{ v }} ×</span>
        <span v-if="!list.length" class="muted">暂无选项</span>
      </div>
      <div class="row">
        <input v-model.trim="newItem" class="input" style="flex:1" :type="schema.itemType === 'number' ? 'number' : 'text'"
          :step="schema.itemType === 'number' ? (schema.step || 1) : undefined"
          :min="schema.min != null ? schema.min : undefined"
          :placeholder="schema.placeholder || '输入后添加'" @keyup.enter="addItem" />
        <button type="button" class="btn btn-sm" @click="addItem">添加</button>
      </div>
    </template>

    <!-- 结构化键值对列表：分组名 → 多选项（职业岗位、趣味问答示例） -->
    <template v-else-if="schema.kind === 'maplist'">
      <div v-for="(entry, i) in entries" :key="i" class="cje-row">
        <div class="row-between" style="margin-bottom:6px">
          <strong>{{ entry.label || entry.key }}</strong>
          <button v-if="!schema.fixedKeys" type="button" class="btn btn-ghost btn-sm" @click="removeEntry(i)">删除分组</button>
        </div>
        <div v-if="!schema.fixedKeys" class="field" style="margin-bottom:6px">
          <label>分组名称</label><input v-model.trim="entry.key" placeholder="如 公务员" />
        </div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:6px">
          <span v-for="(v, j) in entry.items" :key="j" class="tag cje-chip" @click="entry.items.splice(j, 1)">{{ v }} ×</span>
        </div>
        <div class="row">
          <input v-model.trim="entry.draft" class="input" style="flex:1" :placeholder="schema.itemPlaceholder || '输入一项后添加'" @keyup.enter="addEntryItem(entry)" />
          <button type="button" class="btn btn-sm btn-ghost" @click="addEntryItem(entry)">添加</button>
        </div>
      </div>
      <button v-if="!schema.fixedKeys" type="button" class="btn btn-sm btn-ghost" style="margin-top:8px" @click="addEntry">＋ 添加分组</button>
    </template>

    <div class="row" style="margin-top:10px">
      <button type="button" class="btn btn-sm" :disabled="busy || !changed" @click="save">{{ busy ? '保存中…' : '保存' + field.label.replace(/（.*?）/g, '') }}</button>
      <span v-if="changed" class="muted">有未保存修改</span>
      <span v-else class="muted">已与服务端一致</span>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, watch } from 'vue'
const props = defineProps({ field: { type: Object, required: true }, busy: { type: Boolean, default: false } })
const emit = defineEmits(['save'])

const UNLOCK_OPTIONS = [
  { value: 'deep_profile', label: '深度档案' },
  { value: 'date_request', label: '直接约见资格' },
  { value: 'priority', label: '红娘优先协调' }
]
const SCHEMAS = {
  plans: { kind: 'rows', addLabel: '套餐', columns: [
    { key: 'code', label: '套餐代码', type: 'text', required: true },
    { key: 'name', label: '套餐名称', type: 'text', required: true },
    { key: 'days', label: '有效天数', type: 'number', min: 1 },
    { key: 'amount_cents', label: '价格（元）', type: 'yuan', min: 0 },
    { key: 'level', label: '等级（0体验 / 1VIP / 2SVIP）', type: 'number', min: 0 }
  ], unique: ['code'], defaults: () => ({ code: '', name: '', days: 30, amount_cents: 99, level: 1 }),
    hint: '代码唯一；价格以元填写，保存自动换算为分。' },
  credit_recharge_packs: { kind: 'rows', addLabel: '充值档位', columns: [
    { key: 'code', label: '档位代码', type: 'text', required: true },
    { key: 'name', label: '档位名称', type: 'text', required: true },
    { key: 'credits', label: '礼遇值', type: 'number', min: 1 },
    { key: 'amount_cents', label: '价格（元）', type: 'yuan', min: 0.01 }
  ], unique: ['code'], defaults: () => ({ code: '', name: '', credits: 100, amount_cents: 9.9 }),
    hint: '代码唯一；价格以元填写，保存自动换算为分。' },
  gift_catalog: { kind: 'rows', addLabel: '礼物', columns: [
    { key: 'code', label: '礼物代码', type: 'text', required: true },
    { key: 'name', label: '礼物名称', type: 'text', required: true },
    { key: 'icon', label: '图标（emoji）', type: 'text' },
    { key: 'credits', label: '礼遇值价格', type: 'number', min: 1 },
    { key: 'desc', label: '说明', type: 'text' },
    { key: 'enabled', label: '上架状态', type: 'bool' }
  ], unique: ['code'], defaults: () => ({ code: '', name: '', icon: '🎁', credits: 10, desc: '', enabled: true }),
    hint: '代码唯一；按礼遇值价格升序展示。' },
  gift_unlock_levels: { kind: 'rows', addLabel: '权益档位', columns: [
    { key: 'level', label: '档位序号', type: 'number', min: 1 },
    { key: 'name', label: '档位名称', type: 'text', required: true },
    { key: 'threshold_credits', label: '累计赠送门槛（礼遇值）', type: 'number', min: 1 },
    { key: 'unlocks', label: '解锁权益', type: 'checklist', options: UNLOCK_OPTIONS },
    { key: 'desc', label: '说明', type: 'text' }
  ], defaults: () => ({ level: 1, name: '', threshold_credits: 10, unlocks: ['deep_profile'], desc: '' }),
    hint: '按门槛升序逐级开放，高等级累积包含低等级权益。' },
  local_audit_sensitive_dict: { kind: 'list', itemType: 'text', placeholder: '输入敏感词后添加' },
  nearby_radius_options: { kind: 'list', itemType: 'number', min: 0.5, step: 0.5, placeholder: '如 3（公里）' },
  profile_values_options: { kind: 'list', itemType: 'text', placeholder: '输入价值观选项' },
  profile_lifestyle_options: { kind: 'list', itemType: 'text', placeholder: '输入生活方式选项' },
  profile_partner_options: { kind: 'list', itemType: 'text', placeholder: '输入择偶期待选项' },
  profile_tag_options: { kind: 'list', itemType: 'text', placeholder: '输入兴趣标签' },
  profile_occupation_options: { kind: 'maplist', itemPlaceholder: '输入常见岗位', itemType: 'text' },
  profile_story_examples: { kind: 'maplist', fixedKeys: true, itemPlaceholder: '输入灵感示例', itemType: 'text',
    fixedLabels: { most_highlight: '最精彩的事 · 灵感示例', most_embarrassing: '最糗的事 · 灵感示例' } }
}
const schema = computed(() => SCHEMAS[props.field.key] || { kind: 'list', itemType: 'text' })
const rows = ref([]), list = ref([]), entries = ref([]), newItem = ref('')

function parse(raw) {
  try { return JSON.parse(raw || '') } catch (e) { return null }
}
function hydrate() {
  const v = parse(props.field.value)
  if (schema.value.kind === 'rows') {
    rows.value = (Array.isArray(v) ? v : []).map(r => {
      const row = Object.assign({}, schema.value.defaults ? schema.value.defaults() : {}, r || {})
      for (const col of schema.value.columns) {
        if (col.type === 'yuan') row[col.key] = Number(row[col.key] || 0) / 100
        else if (col.type === 'number') row[col.key] = Number(row[col.key] || 0)
        else if (col.type === 'bool') row[col.key] = row[col.key] !== false && row[col.key] !== 0
        else if (col.type === 'checklist' && !Array.isArray(row[col.key])) row[col.key] = []
      }
      return row
    })
  } else if (schema.value.kind === 'list') {
    list.value = (Array.isArray(v) ? v : []).map(x => schema.value.itemType === 'number' ? Number(x) : String(x))
  } else if (schema.value.kind === 'maplist') {
    const obj = v && typeof v === 'object' && !Array.isArray(v) ? v : {}
    const keys = schema.value.fixedKeys ? Object.keys(schema.value.fixedLabels) : Object.keys(obj)
    entries.value = keys.map(k => ({
      key: k,
      label: (schema.value.fixedLabels && schema.value.fixedLabels[k]) || k,
      items: Array.isArray(obj[k]) ? obj[k].map(String) : [],
      draft: ''
    }))
  }
}
watch(() => props.field.value, hydrate, { immediate: true })

const serialized = computed(() => {
  if (schema.value.kind === 'rows') {
    return JSON.stringify(rows.value.map(r => {
      const out = {}
      for (const col of schema.value.columns) {
        let v = r[col.key]
        if (col.type === 'yuan') v = Math.round(Number(v || 0) * 100)
        else if (col.type === 'number') v = Number(v || 0)
        else if (col.type === 'bool') v = !!v
        else if (col.type === 'checklist') v = Array.isArray(v) ? v : []
        else v = String(v == null ? '' : v).trim()
        out[col.key] = v
      }
      return out
    }), null, 2)
  }
  if (schema.value.kind === 'list') {
    return JSON.stringify(list.value)
  }
  if (schema.value.kind === 'maplist') {
    const obj = {}
    for (const e of entries.value) {
      const k = String(e.key || '').trim()
      if (k) obj[k] = e.items.filter(Boolean)
    }
    return JSON.stringify(obj, null, 2)
  }
  return props.field.value
})
const changed = computed(() => {
  try { return JSON.stringify(JSON.parse(serialized.value)) !== JSON.stringify(JSON.parse(props.field.value || 'null')) }
  catch (e) { return serialized.value !== String(props.field.value || '').trim() }
})

function addRow() { rows.value.push(schema.value.defaults ? schema.value.defaults() : {}) }
function removeRow(i) { rows.value.splice(i, 1) }
function toggleCheck(row, key, val) {
  const arr = Array.isArray(row[key]) ? row[key].slice() : []
  const i = arr.indexOf(val)
  if (i >= 0) arr.splice(i, 1); else arr.push(val)
  row[key] = arr
}
function addItem() {
  const v = schema.value.itemType === 'number' ? Number(newItem.value) : String(newItem.value || '').trim()
  if (schema.value.itemType === 'number' && (!Number.isFinite(v) || v < (schema.value.min || 0))) return
  if (schema.value.itemType !== 'number' && !v) return
  if (list.value.includes(v)) return
  if (schema.value.kind === 'list' && schema.value.itemType === 'number') list.value = list.value.concat(v).sort((a, b) => a - b)
  else list.value.push(v)
  newItem.value = ''
}
function removeItem(i) { list.value.splice(i, 1) }
function addEntry() { entries.value.push({ key: '', label: '', items: [], draft: '' }) }
function removeEntry(i) { entries.value.splice(i, 1) }
function addEntryItem(entry) {
  const v = String(entry.draft || '').trim()
  if (!v || entry.items.includes(v)) return
  entry.items.push(v); entry.draft = ''
}
function save() {
  if (props.busy || !changed.value) return
  if (schema.value.kind === 'rows') {
    for (const col of schema.value.columns) {
      if (col.required && rows.value.some(r => !String(r[col.key] == null ? '' : r[col.key]).trim())) {
        emit('invalid', '请补全「' + col.label + '」'); return
      }
      if (col.type === 'number' && rows.value.some(r => !Number.isFinite(Number(r[col.key])) || Number(r[col.key]) < (col.min || 0))) {
        emit('invalid', '「' + col.label + '」须为不小于 ' + (col.min || 0) + ' 的数字'); return
      }
    }
    for (const uk of schema.value.unique || []) {
      const vals = rows.value.map(r => String(r[uk] || '').trim()).filter(Boolean)
      if (new Set(vals).size !== vals.length) { emit('invalid', '代码不能重复'); return }
    }
  }
  emit('save', { key: props.field.key, value: serialized.value })
}
</script>
<style scoped>
.cje-row { border: 1px solid var(--t-line); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; background: rgba(0, 0, 0, 0.015); }
.cje-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 6px 10px; }
.cje-chip { cursor: pointer; }
</style>
