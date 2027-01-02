<template>
  <div class="page">
    <div class="row-between" style="flex-wrap:wrap;gap:8px">
      <h2 class="title">相亲团</h2>
      <div class="row" style="gap:8px">
        <router-link v-if="rankBadge && rankBadge.enabled" to="/rankings" class="btn btn-sm btn-ghost">{{ rankBadge.level_name }} · 第 {{ rankBadge.rank }} 名 ›</router-link>
        <router-link to="/earnings" class="btn btn-sm btn-ghost">我的收益 ›</router-link>
      </div>
    </div>
    <div class="card">
      <div class="row-between"><span class="muted">我的红娘邀请码</span><strong>{{ inviteCode || '—' }}</strong></div>
      <div class="muted" style="margin-top:6px">相亲者注册绑定此邀请码即加入你的相亲团，可跟踪资料、实名、付费与面约进度；下级红娘入驻与订单收益在「我的收益」中结算。</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:10px" :disabled="busy" @click="share">{{ busy ? '复制中…' : '复制邀请链接' }}</button>
    </div>
    <div class="grid3">
      <div class="card"><div class="muted">名下相亲者</div><strong style="font-size:22px">{{ stats.total || 0 }}</strong></div>
      <div class="card"><div class="muted">已实名</div><strong style="font-size:22px">{{ stats.verified || 0 }}</strong></div>
      <div class="card"><div class="muted">已付费</div><strong style="font-size:22px">{{ stats.paid || 0 }}</strong></div>
    </div>
    <div class="card">
      <h3 class="title" style="font-size:16px">团成员与注册进度</h3>
      <div class="row" style="margin:10px 0;flex-wrap:wrap">
        <BottomSelect v-model="stage" :options="progressOptions" style="width:160px" />
        <input v-model.trim="keyword" class="input" placeholder="昵称/手机号" style="flex:1;min-width:140px" @keyup.enter="load" />
        <button class="btn btn-sm" :disabled="busy" @click="load">查询</button>
      </div>
      <div class="muted" style="margin-bottom:10px">共 {{ total || 0 }} 人 · 已填资料 {{ stats.profile || 0 }} · 已表达中意 {{ stats.interested || 0 }} · 已安排约见 {{ stats.arranged || 0 }} · 已面约 {{ stats.met || 0 }}</div>
      <div v-if="!items.length" class="empty">暂无团成员，把邀请链接发给相亲者即可加入</div>
      <div v-for="c in items" :key="c.user_id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
        <div class="row-between"><strong>{{ c.nickname || '未设置昵称' }}</strong><span class="tag">{{ c.progress_label }}</span></div>
        <div class="muted" style="margin:4px 0">{{ c.phone }} · 注册 {{ (c.reg_at || '').slice(0, 10) }}{{ c.city ? ' · ' + c.city : '' }}</div>
        <div class="row-between" style="gap:10px">
          <div style="flex:1">
            <div class="muted" style="font-size:12px">资料完整度 {{ c.completeness || 0 }}%</div>
            <div class="c-bar"><i :style="{ width: (c.completeness || 0) + '%' }"></i></div>
          </div>
          <button class="btn btn-sm btn-ghost" :disabled="detailBusy" @click="openProfile(c)">查看资料 ›</button>
        </div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px">
          <span v-for="s in stepOptions" :key="s.value" class="tag" :class="c.steps && c.steps[s.value] ? '' : 'tag-gray'">{{ s.label }}</span>
        </div>
      </div>
    </div>

    <template v-if="detailOpen">
      <div class="mask" @click="detailOpen = false"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:10px">
          <strong>{{ detail.nickname || '未设置昵称' }} · 资料完整度 {{ detail.completeness || 0 }}%</strong>
          <button class="btn btn-ghost btn-sm" @click="detailOpen = false">关闭</button>
        </div>
        <div v-if="detailLoading" class="empty">加载中…</div>
        <template v-else-if="detail && detail.user_id">
          <div class="c-bar"><i :style="{ width: (detail.completeness || 0) + '%' }"></i></div>
          <div class="muted" style="margin-top:6px">{{ detail.completeness_tip }}</div>
          <div style="margin-top:12px">
            <div class="c-sub">待补资料（{{ detail.missing_count || 0 }} 项）</div>
            <div v-if="!detail.missing_count" class="muted">资料已补齐</div>
            <div v-else style="margin-top:6px">
              <span v-for="m in detail.missing" :key="m" class="tag tag-gray">{{ m }}</span>
            </div>
          </div>
          <div style="margin-top:12px">
            <div class="c-sub">基础条件</div>
            <div class="muted" style="margin-top:4px">{{ basicsOf(detail) || '暂未填写' }}</div>
          </div>
          <div v-if="detail.about" style="margin-top:12px">
            <div class="c-sub">自我介绍</div>
            <div class="muted" style="margin-top:4px">{{ detail.about }}</div>
          </div>
          <div v-if="detail.marriage_view || detail.family_bg || detail.future_plan" style="margin-top:12px">
            <div class="c-sub">婚恋与家庭</div>
            <div class="muted" style="margin-top:4px">{{ [detail.marriage_view, detail.family_bg, detail.future_plan].filter(Boolean).join(' · ') }}</div>
          </div>
          <div v-if="detail.values_tags && detail.values_tags.length" style="margin-top:12px">
            <div class="c-sub">价值观 / 生活方式 / 择偶期待</div>
            <div style="margin-top:6px">
              <span v-for="t in allTags(detail)" :key="t" class="tag">{{ t }}</span>
            </div>
          </div>
          <div v-if="detail.most_highlight || detail.most_embarrassing" style="margin-top:12px">
            <div class="c-sub">趣味问答</div>
            <div v-if="detail.most_highlight && detail.most_highlight.length" class="muted">最精彩的事：{{ detail.most_highlight.join('、') }}</div>
            <div v-if="detail.most_embarrassing && detail.most_embarrassing.length" class="muted">最糗的事：{{ detail.most_embarrassing.join('、') }}</div>
          </div>
          <div style="margin-top:12px">
            <div class="c-sub">照片与认证</div>
            <div class="muted" style="margin-top:4px">照片 {{ (detail.photos || []).length }} 张<span v-if="detail.photo_types && detail.photo_types.length"> · {{ detail.photo_types.join('、') }}</span> · 信用等级：{{ detail.trust ? detail.trust.level_label : '—' }}</div>
            <div v-if="detail.trust && detail.trust.checks" style="margin-top:6px">
              <span v-for="k in detail.trust.checks" :key="k.key" class="tag"
                :class="k.status === 'approved' || k.status === 'declared' ? '' : 'tag-gray'">{{ k.label }}：{{ checkLabel(k.status) }}<template v-if="k.status === 'expired' && k.expires_at">（{{ k.expires_at }}）</template></span>
            </div>
          </div>
          <div v-if="detail.crm" style="margin-top:12px">
            <div class="c-sub">跟进记录</div>
            <div class="muted" style="margin-top:4px">阶段：{{ detail.crm.stage || '—' }}<span v-if="detail.crm.next_followup_at"> · 下次跟进 {{ String(detail.crm.next_followup_at).slice(0, 10) }}</span></div>
            <div v-if="detail.crm.internal_tags && detail.crm.internal_tags.length" style="margin-top:6px">
              <span v-for="t in detail.crm.internal_tags" :key="t" class="tag tag-gray">{{ t }}</span>
            </div>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, onMounted, inject } from 'vue'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
const toast = inject('toast')
const busy = ref(false), inviteCode = ref(''), stats = ref({}), total = ref(0), items = ref([]), rankBadge = ref(null)
const stage = ref(''), keyword = ref('')
const detailOpen = ref(false), detailBusy = ref(false), detailLoading = ref(false), detail = ref({})
const progressOptions = [
  { value: '', label: '全部进度' }, { value: 'registered', label: '已注册' }, { value: 'profile', label: '已填资料' },
  { value: 'verified', label: '已实名' }, { value: 'paid', label: '已付费' },
  { value: 'interested', label: '已表达中意' }, { value: 'arranged', label: '已安排约见' }, { value: 'met', label: '已面约' }
]
const stepOptions = progressOptions.slice(1)
function basicsOf(d) {
  return [d.gender === 1 ? '男' : (d.gender === 2 ? '女' : ''),
    d.birth_year ? (new Date().getFullYear() - d.birth_year) + ' 岁' : '',
    d.height ? d.height + ' cm' : '', d.city, d.education, d.occupation, d.marital]
    .filter(Boolean).join(' · ')
}
function allTags(d) {
  return [...(d.values_tags || []), ...(d.lifestyle_tags || []), ...(d.partner_expect || [])]
}
function checkLabel(s) {
  return { approved: '已核验', expired: '已到期·待更新', pending: '待复核', declared: '已声明', missing: '未填写' }[s] || '未填写'
}
function apply(r) {
  items.value = r.items || []
  total.value = r.total || 0
  stats.value = r.stats || {}
}
async function load() {
  try {
    apply(await api.get('/match/workbench/invitees', { stage: stage.value, keyword: keyword.value }))
  } catch (e) { toast(e.message) }
}
async function openProfile(c) {
  if (detailBusy.value) return
  detailBusy.value = true
  detailOpen.value = true
  detailLoading.value = true
  detail.value = {}
  try {
    detail.value = await api.get('/match/workbench/circle/' + c.user_id + '/profile')
  } catch (e) { toast(e.message); detailOpen.value = false }
  finally { detailLoading.value = false; detailBusy.value = false }
}
async function share() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.get('/auth/invite-code', { silentAuth: true })
    inviteCode.value = r.code || inviteCode.value
    const url = (r.origin || location.origin) + '/login?invite=' + r.code
    if (navigator.clipboard) await navigator.clipboard.writeText(url)
    toast('邀请链接已复制：' + url)
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(async () => {
  try {
    const d = await api.get('/auth/distribution')
    inviteCode.value = d.invite_code || ''
  } catch (e) { /* 邀请码取不到仍可由分享接口补齐 */ }
  try { rankBadge.value = (await api.get('/match/rankings/me', undefined, { silentAuth: true })).badge || null } catch (e) { rankBadge.value = null }
  await load()
})
</script>
<style scoped>
.c-bar { height: 6px; border-radius: 4px; background: #f1eeec; overflow: hidden; margin-top: 5px; }
.c-bar i { display: block; height: 100%; background: var(--t-accent); border-radius: 4px; }
.c-sub { font-size: 13px; font-weight: 600; color: var(--t-text); }
</style>
