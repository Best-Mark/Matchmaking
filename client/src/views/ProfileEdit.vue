<template>
  <div class="page">
    <h2 class="title">婚恋资料</h2>
    <div class="card">
      <div class="row-between"><strong>资料完整度</strong><span class="tag">{{ f.completeness || 0 }}%</span></div>
      <div class="muted" style="margin-top:6px">大部分信息点选即可；完成实名认证会自动回填出生年份与性别，城市默认取当前所在城市。</div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">基础信息 · 点选完成</h3>
      <div class="field"><label>昵称（账户显示名）</label><input v-model.trim="f.nickname" disabled /></div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="field" style="flex:1;min-width:120px;margin-bottom:12px">
          <label>性别</label>
          <BottomSelect v-model="f.gender" :options="[{ value: 1, label: '男' }, { value: 2, label: '女' }]" />
        </div>
        <div class="field" style="flex:1;min-width:130px;margin-bottom:12px">
          <label>出生年份 {{ realnameVerified ? '· 实名已回填' : '' }}</label>
          <BottomSelect v-model="f.birth_year" :options="yearOptions" placeholder="选择年份" />
        </div>
        <div class="field" style="flex:1;min-width:120px;margin-bottom:12px">
          <label>身高</label>
          <BottomSelect v-model="f.height" :options="heightOptions" placeholder="选择身高" />
        </div>
      </div>
      <div class="field">
        <label>所在城市 / 区域</label>
        <div class="row" style="flex-wrap:wrap">
          <button type="button" class="btn btn-sm btn-ghost" @click="cityOpen = true">⌖ {{ f.city || '选择城市' }}</button>
          <input v-model.trim="f.district" class="input" style="flex:1;min-width:120px" placeholder="区域（选填）" />
        </div>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="field" style="flex:1;min-width:130px">
          <label>学历</label>
          <BottomSelect v-model="f.education" :options="educationOptions" />
        </div>
        <div class="field" style="flex:1;min-width:130px">
          <label>婚况</label>
          <BottomSelect v-model="f.marital" :options="maritalOptions" />
        </div>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="field" style="flex:1;min-width:130px">
          <label>收入区间</label>
          <BottomSelect v-model="f.income" :options="incomeOptions" />
        </div>
        <div class="field" style="flex:1;min-width:130px">
          <label>体重（选填）</label>
          <BottomSelect v-model="f.weight" :options="weightOptions" placeholder="选填" />
        </div>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="field" style="flex:1;min-width:130px">
          <label>房产</label>
          <BottomSelect v-model="f.house" :options="['无', '有房', '有房无贷']" />
        </div>
        <div class="field" style="flex:1;min-width:130px">
          <label>车辆</label>
          <BottomSelect v-model="f.car" :options="['无', '有车']" />
        </div>
      </div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">职业 · 按类型点选</h3>
      <div class="field">
        <label>职业类型</label>
        <BottomSelect v-model="f.occupation_type" :options="occupationTypes" />
      </div>
      <div class="field">
        <label>具体岗位（点选，或自定义）</label>
        <div class="chip-row">
          <button v-for="o in occupationSuggestions" :key="o" type="button" class="chip-opt"
            :class="{ on: f.occupation === o }" @click="pickOccupation(o)">{{ o }}</button>
        </div>
        <div v-if="customOcc" class="row" style="margin-top:8px">
          <input v-model.trim="f.occupation" class="input" placeholder="填写具体岗位" />
          <button type="button" class="btn btn-sm btn-ghost" @click="customOcc = false">收起</button>
        </div>
        <button v-else type="button" class="btn btn-sm btn-ghost" style="margin-top:8px" @click="customOcc = true">列表里没有？自定义填写</button>
      </div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">价值观与生活方式</h3>
      <div class="muted" style="margin-bottom:10px">点选即可，每项最多 10 个，用于计算匹配融合度。</div>
      <div class="field" v-for="g in optionGroups" :key="g.key">
        <label>{{ g.label }}（已选 {{ (f[g.key] || []).length }}/10）</label>
        <div class="chip-row">
          <button v-for="o in g.options" :key="o" type="button" class="chip-opt"
            :class="{ on: (f[g.key] || []).includes(o) }" @click="toggleOpt(g.key, o)">{{ o }}</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="row-between">
        <strong>生活照 · 本地上传</strong>
        <span class="muted">{{ photos.length }}/{{ maxPhotos }}</span>
      </div>
      <div class="muted" style="margin:6px 0 10px">从相册选图上传，自标近身照 / 半身照 / 全身照 / 场景照；保存时校验尺寸与清晰度。</div>
      <div v-for="(ph, i) in photos" :key="i" class="photo-row">
        <img :src="ph.url" class="photo-thumb" alt="生活照" />
        <div style="flex:1;min-width:0">
          <BottomSelect v-model="ph.type" :options="photoTypeOptions" placeholder="照片类型" />
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="photos.splice(i, 1)">删除</button>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px" :disabled="uploading" @click="pickPhotos">
        {{ uploading ? '上传中…' : '＋ 从相册添加生活照' }}
      </button>
      <input ref="photoInput" type="file" accept="image/*" multiple style="display:none" @change="onPhotoPick" />
    </div>

    <div class="card">
      <button type="button" class="row-between" style="width:100%;border:0;background:none;padding:0;text-align:left" @click="extraOpen = !extraOpen">
        <span><strong>补充介绍与趣味问答</strong><span class="muted" style="margin-left:6px">选填 · 已填 {{ extraFilled }} 项</span></span>
        <span class="muted">{{ extraOpen ? '收起 ▲' : '展开填写 ▼' }}</span>
      </button>
      <div v-if="extraOpen" style="margin-top:14px">
        <div class="field">
          <label>兴趣标签（常用点选，可自定义）</label>
          <div class="chip-row">
            <button v-for="t in tagChoices" :key="t" type="button" class="chip-opt"
              :class="{ on: (f.tags || []).includes(t) }" @click="toggleTag(t)">{{ t }}</button>
          </div>
          <div class="row" style="margin-top:8px">
            <input v-model.trim="customTag" class="input" placeholder="添加自定义标签" @keyup.enter="addCustomTag" />
            <button type="button" class="btn btn-sm btn-ghost" @click="addCustomTag">添加</button>
          </div>
        </div>
        <div class="field">
          <div class="row-between">
            <label style="margin:0">最精彩的事（{{ (f.most_highlight || '').length }}/{{ storyLimit }}）</label>
            <button type="button" class="btn btn-sm btn-ghost" @click="rotateExample('most_highlight')">换个灵感</button>
          </div>
          <textarea v-model="f.most_highlight" :maxlength="storyLimit" :placeholder="exampleOf('most_highlight')" style="margin-top:6px"></textarea>
        </div>
        <div class="field">
          <div class="row-between">
            <label style="margin:0">最糗的事（{{ (f.most_embarrassing || '').length }}/{{ storyLimit }}）</label>
            <button type="button" class="btn btn-sm btn-ghost" @click="rotateExample('most_embarrassing')">换个灵感</button>
          </div>
          <textarea v-model="f.most_embarrassing" :maxlength="storyLimit" :placeholder="exampleOf('most_embarrassing')" style="margin-top:6px"></textarea>
        </div>
        <div class="field"><label>自我介绍</label><textarea v-model="f.about" placeholder="真实生活状态与兴趣"></textarea></div>
        <div class="field"><label>婚恋观</label><textarea v-model="f.marriage_view" placeholder="对婚姻与伴侣的期待"></textarea></div>
        <div class="field"><label>家庭背景</label><textarea v-model="f.family_bg" placeholder="家庭情况（选填）"></textarea></div>
        <div class="field"><label>未来规划</label><textarea v-model="f.future_plan" placeholder="定居、事业与生活规划（选填）"></textarea></div>
        <div class="muted">不要留下手机号、微信号等联系方式；保存时会做本地审核。</div>
      </div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">位置与隐私</h3>
      <div class="row-between" style="margin-bottom:10px"><span>允许「附近的人」可见</span><button class="btn btn-sm" :class="f.visible_nearby ? '' : 'btn-ghost'" @click="f.visible_nearby = f.visible_nearby ? 0 : 1">{{ f.visible_nearby ? '已开启' : '已关闭' }}</button></div>
      <div class="row-between" style="margin-bottom:10px"><span>隐身访问</span><button class="btn btn-sm" :class="f.invisible ? '' : 'btn-ghost'" @click="f.invisible = f.invisible ? 0 : 1">{{ f.invisible ? '已开启' : '已关闭' }}</button></div>
      <div class="muted" style="margin-top:8px">同城位置由服务端按所选城市与 IP 自动推导，距离分级模糊展示（「就在附近」「不到一公里」），不暴露精确距离。</div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">多维认证</h3>
      <div v-if="expiryAlerts.length" class="expiry-notice" :class="expiryAlerts.some(x => x.expired) ? 'danger' : ''">
        <div v-for="a in expiryAlerts" :key="a.type" class="row-between">
          <span>{{ a.type_label }}：{{ a.text }}</span>
          <button class="btn btn-sm btn-ghost" @click="startRenew(a.type)">更新材料</button>
        </div>
      </div>
      <div class="row" style="flex-wrap:wrap;margin-bottom:10px">
        <span v-for="v in verifications" :key="v.id" class="tag">{{ typeLabel(v.type) }}：{{ statusLabel(v) }}</span>
      </div>
      <div class="field">
        <label>认证类型</label>
        <BottomSelect v-model="vType" :options="verifyOptions" style="width:160px" />
      </div>
      <div v-if="vType === 'realname'" class="field">
        <label>实名信息（仅本地校验，明文不落库）</label>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.trim="realName" class="input" style="flex:1;min-width:120px" placeholder="真实姓名" />
          <input v-model.trim="idNo" class="input" style="flex:1;min-width:180px" maxlength="18" placeholder="身份证号" />
        </div>
        <div class="row" style="flex-wrap:wrap;margin-top:8px">
          <input v-model.trim="idExpiry" class="input" style="flex:1;min-width:180px" maxlength="24" placeholder="证件有效期（选填，如 2035-12-31 或 长期）" />
        </div>
        <div class="muted" style="margin-top:6px">证件有效期可由 OCR 自动识别，也可手动填写；认证有效期取后台设定与证件到期日中较早者，到期后原地提交新材料即可恢复。</div>
      </div>
      <div class="field">
        <label>认证材料 · 拍照或相册上传（自动 OCR 识别）</label>
        <div class="row" style="flex-wrap:wrap">
          <button type="button" class="btn btn-sm" :disabled="busy || uploading" @click="pickFile(materialCamera)">📷 拍照认证</button>
          <button type="button" class="btn btn-sm btn-ghost" :disabled="busy || uploading" @click="pickFile(materialGallery)">＋ 从相册上传</button>
          <img v-if="material_url" :src="material_url" class="photo-thumb" alt="认证材料" />
        </div>
        <input ref="materialCamera" type="file" accept="image/*" capture="environment" style="display:none" @change="onMaterialPick" />
        <input ref="materialGallery" type="file" accept="image/*" style="display:none" @change="onMaterialPick" />
        <div v-if="uploading" class="muted" style="margin-top:6px">正在上传并识别证件…</div>
        <div v-else-if="ocrResult" class="ocr-box">
          <div class="row-between"><strong>{{ ocrStatusLabel }}</strong><span class="muted">{{ engineLabel }}</span></div>
          <div v-if="ocrResult.fields && ocrResult.fields.real_name" class="muted">识别姓名：{{ ocrResult.fields.real_name }}</div>
          <div v-if="ocrResult.fields && ocrResult.fields.id_no" class="muted">识别证件号：{{ maskId(ocrResult.fields.id_no) }}</div>
          <div v-if="ocrResult.fields && ocrResult.fields.birth_year" class="muted">识别出生年份：{{ ocrResult.fields.birth_year }}</div>
          <div v-if="ocrResult.fields && ocrResult.fields.matched && ocrResult.fields.matched.length" class="muted">识别关键词：{{ ocrResult.fields.matched.join('、') }}</div>
          <div v-if="(ocrResult.fields && ocrResult.fields.hint) || ocrResult.reason" class="muted">{{ (ocrResult.fields && ocrResult.fields.hint) || ocrResult.reason }}</div>
          <div v-else-if="ocrResult.text" class="muted">识别摘要：{{ ocrResult.text.slice(0, 80) }}</div>
        </div>
      </div>
      <button class="btn btn-sm" :disabled="busy || uploading" @click="submitVerify">{{ isRenewal ? '提交新材料并更新认证' : '提交认证' }}</button>
      <div class="muted" style="margin-top:8px">实名、学历、职业、资产材料拍照上传后自动识别并辅助回填；本地校验通过即授勋章，需复核的由红娘人工核验。更新认证不影响已购会员、礼遇值与进行中的约见。</div>
    </div>

    <CityPicker v-model:open="cityOpen" :cities="geoMeta.cities || []" :current="f.city || ''" @pick="onCityPick" />

    <div class="dock"><div class="dock-inner">
      <button class="btn" :disabled="busy || uploading" @click="save">{{ busy ? '保存中…' : '保存资料' }}</button>
    </div></div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, watch, inject } from 'vue'
import { api, uploadImage } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
import CityPicker from '../components/CityPicker.vue'
const toast = inject('toast')
const f = ref({}), photos = ref([]), verifications = ref([]), geoMeta = ref({}), expiry = ref(null)
const metaOptions = ref({})
const busy = ref(false), uploading = ref(false), cityOpen = ref(false), extraOpen = ref(false)
const customOcc = ref(false), customTag = ref('')
const vType = ref('realname'), material_url = ref(''), realName = ref(''), idNo = ref(''), idExpiry = ref(''), ocrResult = ref(null)
const exampleIdx = ref({ most_highlight: 0, most_embarrassing: 0 })
const photoInput = ref(null), materialCamera = ref(null), materialGallery = ref(null)
const ocrStatusLabel = computed(() => !ocrResult.value ? '' : (ocrResult.value.ok ? 'OCR 识别完成，请核对信息' : 'OCR 未识别，转人工复核'))
const engineLabel = computed(() => !ocrResult.value ? '' : ({ local: '本地识别', external: '第三方识别' }[ocrResult.value.engine] || '未启用'))
function maskId(s) { const t = String(s || ''); return t.length >= 8 ? t.slice(0, 4) + '**********' + t.slice(-4) : t }
watch(vType, () => { ocrResult.value = null; material_url.value = '' })

const storyLimit = computed(() => metaOptions.value.story_limit || 300)
const maxPhotos = computed(() => metaOptions.value.max_photos || 12)
const maxPhotoMb = computed(() => metaOptions.value.photo_max_mb || 8)
const photoTypeOptions = computed(() => [{ value: '', label: '未标注' }].concat(metaOptions.value.photo_types || []))
const yearOptions = computed(() => (metaOptions.value.birth_years || []).map(y => ({ value: y, label: y + '年' })))
const heightOptions = computed(() => (metaOptions.value.heights || []).map(h => ({ value: h, label: h + ' cm' })))
const weightOptions = computed(() => Array.from({ length: 91 }, (_, i) => i + 40).map(w => ({ value: w, label: w + ' kg' })))
const educationOptions = ['大专', '本科', '硕士', '博士', '其他']
const maritalOptions = ['未婚', '离异未育', '离异有孩', '丧偶']
const incomeOptions = ['5千以下', '5千-1万', '1万-2万', '2万-5万', '5万以上']
const occupationTypes = ['公务员', '事业单位', '国企/央企', '教师', '医生', '金融', '互联网/IT', '其他']
const optionGroups = computed(() => [
  { key: 'values_tags', label: '价值观', options: metaOptions.value.values || [] },
  { key: 'lifestyle_tags', label: '生活方式', options: metaOptions.value.lifestyle || [] },
  { key: 'partner_expect', label: '择偶期待', options: metaOptions.value.partner || [] }
])
const occupationSuggestions = computed(() => {
  const map = metaOptions.value.occupations || {}
  return (map[f.value.occupation_type] || map['其他'] || []).slice()
})
const tagChoices = computed(() => {
  const base = metaOptions.value.tags || []
  const extra = (f.value.tags || []).filter(t => !base.includes(t))
  return base.concat(extra).slice(0, 40)
})
const realnameVerified = computed(() => (verifications.value || []).some(v => v.type === 'realname' && v.status === 'approved' && !v.expired))
const isRenewal = computed(() => {
  const e = expiry.value && expiry.value.types && expiry.value.types[vType.value]
  return !!(e && (e.expired || e.state === 'expiring'))
})
const expiryAlerts = computed(() => {
  const types = (expiry.value && expiry.value.types) || {}
  const grace = (expiry.value && expiry.value.grace_days) || 0
  return Object.keys(types).map(type => {
    const e = types[type]
    if (!e) return null
    if (e.state === 'expiring') return { type, type_label: typeLabel(type), expired: false,
      text: '将于 ' + e.expires_at + ' 到期（剩 ' + e.days_left + ' 天）' }
    if (e.state === 'grace') return { type, type_label: typeLabel(type), expired: true,
      text: '已于 ' + e.expires_at + ' 到期，认证标识暂不可展示，请在 ' + e.grace_until + ' 前更新材料' }
    if (e.state === 'blocked') return { type, type_label: typeLabel(type), expired: true,
      text: '已超过更新宽限期' + (grace ? '（' + grace + ' 天）' : '') + '，更新材料通过后自动恢复' }
    return null
  }).filter(Boolean)
})
const extraFilled = computed(() => {
  const x = f.value
  return ['about', 'marriage_view', 'family_bg', 'future_plan', 'most_highlight', 'most_embarrassing']
    .filter(k => !!(x[k] || '').trim()).length + ((x.tags || []).length ? 1 : 0)
})
const verifyOptions = [
  { value: 'realname', label: '实名认证' }, { value: 'education', label: '学历认证' },
  { value: 'occupation', label: '职业认证' }, { value: 'house', label: '房产认证' },
  { value: 'car', label: '车辆认证' }, { value: 'asset', label: '资产认证' }
]
function typeLabel(t) { return (verifyOptions.find(x => x.value === t) || {}).label || t }
function statusLabel(v) {
  if (v.status === 'approved' && v.expired) return '已到期·待更新'
  if (v.status === 'approved' && v.expiry_state === 'expiring') return '即将到期'
  return { pending: '待审核', approved: '已通过', rejected: '未通过' }[v.status] || v.status
}
function startRenew(type) {
  vType.value = type
  toast('已选中' + typeLabel(type) + '，上传新材料提交后即完成更新')
}
function toggleOpt(key, val) {
  const cur = Array.isArray(f.value[key]) ? f.value[key].slice() : []
  const i = cur.indexOf(val)
  if (i >= 0) cur.splice(i, 1)
  else {
    if (cur.length >= 10) return toast('每项最多选择 10 个')
    cur.push(val)
  }
  f.value[key] = cur
}
function toggleTag(t) {
  const cur = Array.isArray(f.value.tags) ? f.value.tags.slice() : []
  const i = cur.indexOf(t)
  if (i >= 0) cur.splice(i, 1)
  else {
    if (cur.length >= 12) return toast('标签最多 12 个')
    cur.push(t)
  }
  f.value.tags = cur
}
function addCustomTag() {
  const t = customTag.value.trim().slice(0, 20)
  if (!t) return
  if ((f.value.tags || []).length >= 12) return toast('标签最多 12 个')
  if (!(f.value.tags || []).includes(t)) f.value.tags = (f.value.tags || []).concat(t)
  customTag.value = ''
}
function pickOccupation(o) { f.value.occupation = o; customOcc.value = false }
function exampleOf(key) {
  const list = (metaOptions.value.story_examples && metaOptions.value.story_examples[key]) || []
  if (!list.length) return key === 'most_highlight' ? '一件让你至今想起还会开心的事' : '一次无伤大雅的乌龙，坦诚一点更容易聊起来'
  return '灵感：' + list[(exampleIdx.value[key] || 0) % list.length]
}
function rotateExample(key) {
  const len = ((metaOptions.value.story_examples && metaOptions.value.story_examples[key]) || []).length
  if (!len) return
  exampleIdx.value[key] = ((exampleIdx.value[key] || 0) + 1) % len
}
function onCityPick(c) { f.value.city = c.name; f.value.district = '' }
function pickFile(input) {
  if (uploading.value) return
  input.value?.click()
}
async function onPhotoPick(e) {
  const files = Array.from(e.target.files || [])
  e.target.value = ''
  if (!files.length) return
  const left = maxPhotos.value - photos.value.length
  if (left <= 0) return toast('生活照最多 ' + maxPhotos.value + ' 张')
  const picked = files.slice(0, left)
  if (files.length > left) toast('最多再上传 ' + left + ' 张')
  uploading.value = true
  try {
    for (const file of picked) {
      if (file.size > maxPhotoMb.value * 1024 * 1024) { toast(file.name + ' 超过 ' + maxPhotoMb.value + 'MB'); continue }
      try {
        const url = await uploadImage(file)
        photos.value.push({ url, type: '' })
      } catch (err) { toast(file.name + '：' + err.message) }
    }
  } finally { uploading.value = false }
}
async function onMaterialPick(e) {
  const file = (e.target.files || [])[0]
  e.target.value = ''
  if (!file) return
  if (file.size > maxPhotoMb.value * 1024 * 1024) return toast('材料图片不能超过 ' + maxPhotoMb.value + 'MB')
  uploading.value = true
  ocrResult.value = null
  try {
    const url = await uploadImage(file)
    material_url.value = url
    const ocr = await api.post('/profile/ocr', { url, type: vType.value })
    ocrResult.value = ocr
    if (vType.value === 'realname' && ocr.ok && ocr.fields) {
      if (ocr.fields.real_name && !realName.value) realName.value = ocr.fields.real_name
      if (ocr.fields.id_no && !idNo.value) idNo.value = ocr.fields.id_no
      if (ocr.fields.id_expiry && !idExpiry.value) idExpiry.value = ocr.fields.id_expiry === 'long_term' ? '长期' : ocr.fields.id_expiry
      if (ocr.fields.real_name || ocr.fields.id_no || ocr.fields.id_expiry) toast('已识别证件信息，请核对后提交')
    }
  } catch (err) { toast(err.message) }
  finally { uploading.value = false }
}
async function load() {
  try {
    const [r, m, g, e] = await Promise.all([
      api.get('/profile/mine'), api.get('/meta'), api.get('/geo/meta').catch(() => ({})),
      api.get('/profile/verifications/expiry').catch(() => null)
    ])
    metaOptions.value = Object.assign(metaOptions.value, m.profile_options || {})
    geoMeta.value = g || {}
    const p = r.profile || {}
    f.value = Object.assign({
      gender: 0, visible_nearby: 1, invisible: 0, tags: [], values_tags: [], lifestyle_tags: [],
      partner_expect: [], most_highlight: '', most_embarrassing: ''
    }, p, {
      tags: Array.isArray(p.tags) ? p.tags : [],
      values_tags: Array.isArray(p.values_tags) ? p.values_tags : [],
      lifestyle_tags: Array.isArray(p.lifestyle_tags) ? p.lifestyle_tags : [],
      partner_expect: Array.isArray(p.partner_expect) ? p.partner_expect : []
    })
    if (!f.value.city) f.value.city = geoMeta.value.default_city || ''
    customOcc.value = !!f.value.occupation && !occupationSuggestions.value.includes(f.value.occupation)
    const urls = Array.isArray(p.photos) ? p.photos : [], types = Array.isArray(p.photo_types) ? p.photo_types : []
    photos.value = urls.map((url, i) => ({ url, type: types[i] || '' }))
    verifications.value = r.verifications || []
    expiry.value = e
    if (extraFilled.value > 0) extraOpen.value = true
  } catch (e) { toast(e.message) }
}
async function save() {
  if (busy.value || uploading.value) return
  busy.value = true
  try {
    const list = photos.value.filter(x => x && x.url)
    await api.put('/profile/mine', Object.assign({}, f.value, {
      tags: f.value.tags || [],
      photos: list.map(x => x.url),
      photo_types: list.map(x => x.type || '')
    }))
    toast('资料已保存'); await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function submitVerify() {
  if (busy.value || uploading.value) return
  busy.value = true
  try {
    const renewing = isRenewal.value
    const r = await api.post('/profile/verifications', {
      type: vType.value, real_name: realName.value, id_no: idNo.value,
      id_expiry: vType.value === 'realname' ? idExpiry.value : '',
      material_url: material_url.value
    })
    if (r.status === 'approved') {
      const filled = (vType.value === 'realname')
      toast(renewing ? '认证材料已更新通过，认证标识与相关能力已恢复'
        : (filled ? '实名认证已通过，出生年份与性别已自动回填' : '认证已通过'))
      idNo.value = ''; realName.value = ''; idExpiry.value = ''
    } else if (r.status === 'pending') {
      toast('认证材料已提交，等待红娘复核')
    } else {
      toast('认证未通过：' + ((r.review_note || '').split('；')[0] || '请核对信息'))
    }
    material_url.value = ''; ocrResult.value = null
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function pickPhotos() { pickFile(photoInput) }
onMounted(load)
</script>
<style scoped>
.chip-row { display: flex; flex-wrap: wrap; gap: 8px; }
.chip-opt { padding: 7px 13px; border-radius: 999px; border: 1px solid var(--t-line); background: #fff; color: var(--t-muted); font-size: 13px; }
.chip-opt.on { border-color: var(--t-accent); background: var(--t-accent-soft); color: var(--t-accent); font-weight: 600; }
.photo-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.photo-thumb { width: 52px; height: 52px; border-radius: 8px; object-fit: cover; background: #f1eeec; flex-shrink: 0; }
.ocr-box { margin-top: 8px; padding: 10px 12px; border-radius: 10px; background: var(--t-accent-soft); border: 1px solid rgba(178, 58, 72, .18); }
.ocr-box .muted { margin-top: 4px; line-height: 1.45; word-break: break-all; }
.expiry-notice { padding: 10px 12px; margin-bottom: 10px; border-radius: 10px; background: #fff7e6; border: 1px solid #f0cf8e; font-size: 13px; color: #8a5a00; }
.expiry-notice.danger { background: #fff1f0; border-color: #f3b7b2; color: #a42b2b; }
.expiry-notice .row-between { gap: 8px; align-items: center; }
.expiry-notice .row-between + .row-between { margin-top: 6px; }
</style>
