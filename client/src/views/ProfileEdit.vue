<template>
  <div class="page">
    <h2 class="title">婚恋资料</h2>
    <div class="card">
      <div class="row-between"><strong>资料完整度</strong><span class="tag">{{ f.completeness || 0 }}%</span></div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">基础信息</h3>
      <div class="field"><label>昵称（账户显示名）</label><input v-model.trim="f.nickname" disabled /></div>
      <div class="field"><label>性别</label><BottomSelect v-model="f.gender" :options="[{ value: 1, label: '男' }, { value: 2, label: '女' }]" /></div>
      <div class="field"><label>出生年份</label><input v-model="f.birth_year" type="number" maxlength="4" placeholder="如 1995" /></div>
      <div class="field"><label>身高 (cm)</label><input v-model="f.height" type="number" placeholder="如 172" /></div>
      <div class="field"><label>城市 / 区域</label><div class="row"><input v-model.trim="f.city" placeholder="城市" /><input v-model.trim="f.district" placeholder="区域" /></div></div>
      <div class="field"><label>学历</label><BottomSelect v-model="f.education" :options="['大专','本科','硕士','博士','其他']" /></div>
      <div class="field"><label>职业类型</label><BottomSelect v-model="f.occupation_type" :options="['公务员','事业单位','国企/央企','教师','医生','金融','互联网/IT','其他']" /></div>
      <div class="field"><label>具体职业</label><input v-model.trim="f.occupation" placeholder="如 软件工程师" /></div>
      <div class="field"><label>收入区间</label><BottomSelect v-model="f.income" :options="['5千以下','5千-1万','1万-2万','2万-5万','5万以上']" /></div>
      <div class="field"><label>婚况</label><BottomSelect v-model="f.marital" :options="['未婚','离异未育','离异有孩','丧偶']" /></div>
      <div class="field"><label>房产 / 车辆</label><div class="row">
        <BottomSelect v-model="f.house" :options="['无','有房','有房无贷']" />
        <BottomSelect v-model="f.car" :options="['无','有车']" />
      </div></div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">深度标签</h3>
      <div class="field"><label>婚恋观</label><textarea v-model="f.marriage_view" placeholder="对婚姻与伴侣的期待"></textarea></div>
      <div class="field"><label>家庭背景</label><textarea v-model="f.family_bg" placeholder="家庭情况"></textarea></div>
      <div class="field"><label>未来规划</label><textarea v-model="f.future_plan" placeholder="定居、事业与生活规划"></textarea></div>
      <div class="field"><label>自我介绍</label><textarea v-model="f.about" placeholder="真实生活状态与兴趣"></textarea></div>
      <div class="field"><label>标签（逗号分隔）</label><input v-model.trim="tagsText" placeholder="如 健身,读书,定居本地" /></div>
      <div class="field"><label>生活照链接（逗号分隔）</label><input v-model.trim="photosText" placeholder="图片地址" /></div>
      <button class="btn" style="width:100%" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存资料' }}</button>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">位置与隐私</h3>
      <div class="row-between" style="margin-bottom:10px"><span>允许「附近的人」可见</span><button class="btn btn-sm" :class="f.visible_nearby ? '' : 'btn-ghost'" @click="f.visible_nearby = f.visible_nearby ? 0 : 1">{{ f.visible_nearby ? '已开启' : '已关闭' }}</button></div>
      <div class="row-between" style="margin-bottom:10px"><span>隐身访问</span><button class="btn btn-sm" :class="f.invisible ? '' : 'btn-ghost'" @click="f.invisible = f.invisible ? 0 : 1">{{ f.invisible ? '已开启' : '已关闭' }}</button></div>
      <button class="btn btn-ghost btn-sm" :disabled="busy" @click="locate">上报当前定位</button>
      <div class="muted" style="margin-top:8px">距离默认分级模糊展示（「就在附近」「不到一公里」），不暴露精确距离。</div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">多维认证</h3>
      <div class="row" style="flex-wrap:wrap;margin-bottom:10px">
        <span v-for="v in verifications" :key="v.id" class="tag">{{ typeLabel(v.type) }}：{{ statusLabel(v.status) }}</span>
      </div>
      <div class="row">
        <BottomSelect v-model="vType" :options="verifyOptions" style="width:140px" />
        <input v-model.trim="material_url" class="input" placeholder="认证材料图片地址" />
      </div>
      <button class="btn btn-sm" style="margin-top:10px" :disabled="busy" @click="submitVerify">提交认证（人工复核）</button>
      <div class="muted" style="margin-top:8px">实名、学历、职业、资产材料经红娘人工复核通过后授予勋章并提升曝光。</div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const f = ref({}), tagsText = ref(''), photosText = ref(''), verifications = ref([])
const busy = ref(false), vType = ref('realname'), material_url = ref('')
const verifyOptions = [
  { value: 'realname', label: '实名认证' }, { value: 'education', label: '学历认证' },
  { value: 'occupation', label: '职业认证' }, { value: 'house', label: '房产认证' }, { value: 'car', label: '车辆认证' }
]
function typeLabel(t) { return (verifyOptions.find(x => x.value === t) || {}).label || t }
function statusLabel(s) { return { pending: '待审核', approved: '已通过', rejected: '未通过' }[s] || s }
async function load() {
  try {
    const r = await api.get('/profile/mine')
    f.value = Object.assign({ gender: 1, visible_nearby: 1, invisible: 0 }, r.profile)
    tagsText.value = (r.profile.tags || []).join(',')
    photosText.value = (r.profile.photos || []).join(',')
    verifications.value = r.verifications || []
  } catch (e) { toast(e.message) }
}
async function save() {
  if (busy.value) return
  busy.value = true
  try {
    await api.put('/profile/mine', Object.assign({}, f.value, {
      tags: tagsText.value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
      photos: photosText.value.split(/[,，\n]/).map(s => s.trim()).filter(Boolean)
    }))
    toast('资料已保存'); load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function locate() {
  if (busy.value || !navigator.geolocation) return toast('当前环境不支持定位')
  busy.value = true
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }))
    await api.post('/profile/location', { lat: pos.coords.latitude, lng: pos.coords.longitude })
    toast('定位已更新')
  } catch (e) { toast('定位失败') }
  finally { busy.value = false }
}
async function submitVerify() {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/profile/verifications', { type: vType.value, material_url: material_url.value })
    toast('认证材料已提交，等待红娘复核'); material_url.value = ''; load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
