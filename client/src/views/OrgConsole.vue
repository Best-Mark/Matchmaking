<template>
  <div class="page" style="max-width:720px">
    <div class="row-between" style="margin-bottom:14px">
      <div><h2 class="title" style="margin:0">{{ org.institution_name || '培训机构' }}</h2><div class="muted">结业编号发放与管理 · 编号即红娘准入凭证，唯一不可复用</div></div>
      <button class="btn btn-sm btn-ghost" @click="logout">退出机构</button>
    </div>

    <div class="card">
      <div class="row-between"><strong>{{ quota.period_label || '自然月' }}发放配额</strong>
        <span class="tag" :class="quota.remaining > 0 ? '' : 'tag-gray'">剩余 {{ quota.remaining }}</span>
      </div>
      <div class="muted" style="margin-top:6px">本时段已发 {{ quota.issued || 0 }} / 上限 {{ quota.limit || 0 }} · {{ quota.start }} 至 {{ quota.end }}（上限由管理后台按日/周/月配置）</div>
    </div>

    <div class="card">
      <h3 class="title" style="font-size:16px">发放结业编号</h3>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <input v-model.number="count" class="input" type="number" min="1" max="50" style="width:100px" />
        <input v-model.trim="studentName" class="input" placeholder="学员姓名（选填）" style="flex:1;min-width:150px" />
        <input v-model.trim="expiresAt" class="input" type="date" style="width:160px" />
        <button class="btn btn-sm" :disabled="busy || quota.remaining <= 0" @click="issue">
          {{ busy ? '发放中…' : (quota.remaining <= 0 ? '本时段配额已用尽' : '发放编号') }}
        </button>
      </div>
      <div v-if="issued.length" style="margin-top:10px"><div v-for="c in issued" :key="c.id" class="tag">{{ c.code }}</div></div>
    </div>

    <div class="card">
      <div class="row-between" style="margin-bottom:10px"><h3 class="title" style="font-size:16px;margin:0">已发编号</h3>
        <select v-model="status" class="input" style="width:130px" @change="loadList">
          <option value="">全部</option><option value="unused">未使用</option>
          <option value="used">已使用</option><option value="revoked">已撤销</option>
        </select>
      </div>
      <div v-if="!items.length" class="muted">暂无结业编号</div>
      <div v-for="c in items" :key="c.id" class="row-between" style="padding:9px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap;gap:8px">
        <div>
          <strong>{{ c.code }}</strong> <span class="tag" :class="c.status === 'unused' ? '' : 'tag-gray'">{{ statusLabel(c.status) }}</span>
          <div class="muted">{{ c.student_name || '未填学员' }} · 发放 {{ (c.issued_at || '').slice(0, 10) }}<span v-if="c.used_at"> · 核销 {{ c.used_at.slice(0, 10) }}</span></div>
        </div>
        <button v-if="c.status === 'unused'" class="btn btn-sm btn-ghost" :disabled="busy" @click="revoke(c)">撤销</button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { orgRequest } from '../api/org'
import { getOrgToken, clearOrg, getOrgUser } from '../utils/org-auth'
const router = useRouter(), toast = inject('toast')
const org = ref(getOrgUser() || {}), quota = ref({}), items = ref([]), issued = ref([])
const status = ref(''), count = ref(1), studentName = ref(''), expiresAt = ref(''), busy = ref(false)
function statusLabel(s) { return ({ unused: '未使用', used: '已核销', revoked: '已撤销' })[s] || s }
async function loadList() {
  const r = await orgRequest('GET', '/certificates' + (status.value ? '?status=' + encodeURIComponent(status.value) : ''))
  items.value = r.items || []
  quota.value = r.quota || {}
}
async function issue() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await orgRequest('POST', '/certificates', {
      count: Number(count.value), student_name: studentName.value, expires_at: expiresAt.value
    })
    issued.value = r.items || []
    studentName.value = ''
    toast('已发放 ' + issued.value.length + ' 个结业编号')
    await loadList()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function revoke(c) {
  if (busy.value) return
  busy.value = true
  try { await orgRequest('POST', '/certificates/' + c.id + '/revoke', {}); toast('已撤销 ' + c.code); await loadList() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
function logout() { clearOrg(); router.replace('/org/login') }
onMounted(async () => {
  if (!getOrgToken()) { router.replace('/org/login'); return }
  try {
    const me = await orgRequest('GET', '/me')
    org.value = me.org || {}
    quota.value = me.quota || {}
    await loadList()
  } catch (e) { toast(e.message) }
})
</script>
