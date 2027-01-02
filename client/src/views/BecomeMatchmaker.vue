<template>
  <div class="page">
    <h2 class="title">成为红娘</h2>
    <div class="card">
      <div class="muted">红娘可组建相亲团、组织双方面约见并获取名下相亲者付费收益。先提交培训机构结业资料并通过审核，再选择付费入驻或 CDK 兑换。</div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <span class="tag" :class="approved ? '' : 'tag-gray'">① 结业资质审核</span>
        <span class="muted">›</span>
        <span class="tag" :class="approved ? '' : 'tag-gray'">② 付费 / CDK 入驻</span>
      </div>
    </div>

    <div v-if="latest" class="card">
      <div class="row-between">
        <strong>结业资质状态</strong>
        <span class="tag" :class="latest.status === 'approved' ? '' : 'tag-gray'">{{ statusLabel(latest.status) }}</span>
      </div>
      <div class="muted" style="margin-top:6px">{{ latest.institution_name }} · 编号 {{ latest.certificate_no }}</div>
      <div v-if="latest.review_note" class="muted" style="margin-top:4px">{{ latest.review_note }}</div>
    </div>

    <div v-if="!approved" class="card">
      <h3 class="title" style="font-size:16px">结业资质审核</h3>
      <div v-if="!institutions.length" class="muted">暂无合作培训机构，请联系平台添加后提交结业资料。</div>
      <template v-else>
        <div class="field">
          <label>合作培训机构（可查看官网核对结业编号）</label>
          <BottomSelect v-model="institutionId" :options="institutionOptions" placeholder="选择培训机构" />
          <div v-if="selectedInstitution" class="muted" style="margin-top:6px">
            编号规则：{{ selectedInstitution.prefix ? ('以 ' + selectedInstitution.prefix + ' 开头') : '按机构结业证书填写' }}
            <a v-if="selectedInstitution.website" :href="selectedInstitution.website" target="_blank" rel="noopener" style="margin-left:8px">前往机构官网查询 ›</a>
          </div>
        </div>
        <div class="field"><label>结业编号</label><input v-model.trim="certificateNo" maxlength="40" placeholder="6~40 位字母或数字，与结业证书一致" /></div>
        <div class="field">
          <label>结业证明图片（拍照或相册上传）</label>
          <input type="file" accept="image/*" :disabled="uploading || busy" @change="onPickImage" />
          <div v-if="certificateImage" class="muted" style="margin-top:6px">✓ 已上传结业证明 <a :href="certificateImage" target="_blank" rel="noopener">预览 ›</a></div>
        </div>
        <div class="field"><label>结业日期（选填）</label><input v-model.trim="graduatedAt" type="date" /></div>
        <button class="btn" style="width:100%" :disabled="busy || uploading" @click="submitCredential">
          {{ busy ? '提交中…' : (uploading ? '上传中…' : (latest && latest.status === 'rejected' ? '重新提交审核' : '提交结业资质审核')) }}
        </button>
      </template>
    </div>

    <template v-if="approved">
      <div class="card">
        <h3 class="title" style="font-size:16px">CDK 兑换</h3>
        <div class="field"><label>兑换码</label><input v-model.trim="code" placeholder="输入平台或上级红娘发放的 CDK" /></div>
        <button class="btn" style="width:100%" :disabled="busy" @click="redeem">{{ busy ? '兑换中…' : '兑换成为红娘' }}</button>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">付费入驻</h3>
        <div style="font-size:22px;color:var(--t-accent);font-weight:700">¥{{ (fee / 100).toFixed(2) }}</div>
        <button class="btn" style="width:100%;margin-top:10px" :disabled="busy || fee <= 0" @click="pay">
          {{ fee <= 0 ? '当前仅支持 CDK 兑换' : (busy ? '处理中…' : '支付入驻') }}
        </button>
      </div>
    </template>
    <div v-else-if="!institutions.length" class="card muted">结业资质审核通过后，将开放付费入驻与 CDK 兑换。</div>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { api, uploadImage } from '../api'
import { saveUser } from '../utils/auth'
import BottomSelect from '../components/BottomSelect.vue'
const router = useRouter(), toast = inject('toast')
const code = ref(''), fee = ref(19900), busy = ref(false), uploading = ref(false)
const institutions = ref([]), institutionId = ref(''), certificateNo = ref(''), certificateImage = ref(''), graduatedAt = ref('')
const latest = ref(null), approved = ref(false)
const institutionOptions = computed(() => institutions.value.map(i => ({ value: i.id, label: i.prefix ? (i.name + '（' + i.prefix + ' 开头）') : i.name })))
const selectedInstitution = computed(() => institutions.value.find(i => i.id === institutionId.value) || null)
function statusLabel(s) { return ({ pending: '审核中', approved: '已通过', rejected: '未通过' })[s] || s }
async function refresh() {
  const [ins, mine, m] = await Promise.all([
    api.get('/auth/credentials/institutions'),
    api.get('/auth/credentials/mine'),
    api.get('/membership/mine')
  ])
  institutions.value = ins.items || []
  if (!institutionId.value && institutions.value.length) institutionId.value = institutions.value[0].id
  latest.value = mine.latest || null
  approved.value = !!mine.approved
  fee.value = m.matchmaker_fee_cents || 19900
}
async function refreshUser() {
  const r = await api.get('/auth/me')
  saveUser(r.user)
}
async function onPickImage(e) {
  const file = e.target.files && e.target.files[0]
  if (!file || uploading.value) return
  uploading.value = true
  try { certificateImage.value = await uploadImage(file) }
  catch (err) { toast(err.message) }
  finally { uploading.value = false; e.target.value = '' }
}
async function submitCredential() {
  if (busy.value || uploading.value) return
  if (!institutionId.value) return toast('请选择培训机构')
  if (!certificateNo.value) return toast('请输入结业编号')
  if (!certificateImage.value) return toast('请上传结业证明图片')
  busy.value = true
  try {
    await api.post('/auth/credentials', {
      institution_id: institutionId.value, certificate_no: certificateNo.value,
      certificate_image: certificateImage.value, graduated_at: graduatedAt.value
    })
    certificateNo.value = ''; certificateImage.value = ''; graduatedAt.value = ''
    toast('已提交，审核结果将在通知中心告知')
    await refresh()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function redeem() {
  if (busy.value || !code.value) return toast('请输入 CDK 兑换码')
  busy.value = true
  try { await api.post('/auth/become-matchmaker/cdk', { code: code.value }); await refreshUser(); toast('兑换成功，已成为红娘'); router.replace('/circle') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function pay() {
  if (busy.value) return
  busy.value = true
  try {
    const o = await api.post('/auth/become-matchmaker/pay', {})
    await api.post('/membership/orders/' + o.id + '/pay', {})
    await refreshUser()
    toast('入驻成功，已成为红娘')
    router.replace('/circle')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => { try { await refresh() } catch (e) { toast(e.message) } })
</script>
