<template>
  <div class="page">
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!data" class="empty">资料不可用</div>
    <template v-else>
      <!-- 信息展示区：只放信息（基础条件 + 认证勋章 + 清晰照片），绝不展示联系信息与引导操作 -->
      <template v-if="data.locked">
        <div class="card">
          <div class="row">
            <img v-if="data.brief.avatar" class="avatar" :src="data.brief.avatar" style="width:72px;height:72px" alt="" />
            <div v-else class="avatar" style="width:72px;height:72px">{{ (data.brief.nickname || '?').slice(0, 1) }}</div>
            <div>
              <div style="font-size:20px;font-weight:600">{{ data.brief.nickname }} <span class="tag">未解锁</span><span v-if="rankBadge && rankBadge.enabled" class="tag">{{ rankBadge.level_name }}</span><span v-if="data.fusion" class="tag tag-gray">{{ data.fusion.level_label }}</span></div>
              <div class="muted">{{ genderLabel(data.brief.gender) }} · {{ data.brief.age || '?' }}岁 · {{ data.brief.city || '未填城市' }}</div>
            </div>
          </div>
          <div style="margin-top:10px">
            <span v-for="b in data.brief.badges" :key="b.type" class="tag">{{ b.label }}</span>
          </div>
          <div v-if="data.fusion && data.fusion.reasons && data.fusion.reasons.length" class="muted" style="margin-top:8px">契合理由：{{ data.fusion.reasons.join(' · ') }}</div>
          <div class="row-between" style="margin-top:12px"><span class="muted">身高</span><span>{{ data.brief.height || '—' }}</span></div>
          <div class="row-between"><span class="muted">学历</span><span>{{ data.brief.education || '—' }}</span></div>
          <div class="row-between"><span class="muted">职业</span><span>{{ data.brief.occupation || '—' }}</span></div>
          <div class="row-between"><span class="muted">婚况</span><span>{{ data.brief.marital || '—' }}</span></div>
        </div>
        <div v-if="data.brief.photo_count" class="card">
          <h3 class="title" style="font-size:16px">照片（{{ data.brief.photo_count }}）</h3>
          <div class="row" style="flex-wrap:wrap;margin-top:8px">
            <img v-for="(src, i) in data.brief.photos" :key="i" :src="src" alt=""
              style="width:88px;height:88px;object-fit:cover;border-radius:8px;margin:4px" @click="guideOpen = true" />
          </div>
        </div>
      </template>
      <template v-else>
        <div class="card">
          <div class="row">
            <img v-if="p.avatar" class="avatar" :src="p.avatar" :alt="p.nickname" style="width:72px;height:72px" />
            <div v-else class="avatar" style="width:72px;height:72px">{{ (p.nickname || '?').slice(0, 1) }}</div>
            <div>
              <div style="font-size:20px;font-weight:600">{{ p.nickname }} <span v-if="p.vip_level >= 2" class="tag">SVIP</span><span v-else-if="p.vip_level === 1" class="tag">VIP</span><span v-if="rankBadge && rankBadge.enabled" class="tag">{{ rankBadge.level_name }}</span><span v-if="p.fusion" class="tag tag-gray">{{ p.fusion.level_label }}</span></div>
              <div class="muted">{{ ageOf(p.birth_year) }}岁 · {{ p.height || '?' }}cm · {{ p.city }}{{ p.district ? '·' + p.district : '' }}</div>
            </div>
          </div>
          <div style="margin-top:12px">
            <span v-for="b in p.badges" :key="b.type" class="tag">{{ b.label }}</span>
            <span v-for="t in p.tags" :key="t" class="tag tag-gray">{{ t }}</span>
          </div>
        </div>
        <div class="card">
          <h3 class="title" style="font-size:16px">基本资料</h3>
          <div class="row-between"><span class="muted">学历</span><span>{{ p.education || '—' }}</span></div>
          <div class="row-between"><span class="muted">职业</span><span>{{ p.occupation || '—' }}</span></div>
          <div class="row-between"><span class="muted">收入</span><span>{{ p.income || '—' }}</span></div>
          <div class="row-between"><span class="muted">婚况</span><span>{{ p.marital || '—' }}</span></div>
          <div class="row-between"><span class="muted">房车</span><span>{{ [p.house, p.car].filter(Boolean).join(' / ') || '—' }}</span></div>
        </div>
        <div v-if="p.about" class="card">
          <h3 class="title" style="font-size:16px">自我介绍</h3>
          <p>{{ p.about }}</p>
        </div>
        <div v-if="deep" class="card">
          <h3 class="title" style="font-size:16px">价值观与期待</h3>
          <div v-if="deep.values_tags && deep.values_tags.length" style="margin-top:6px"><span class="muted">价值观：</span><span v-for="t in deep.values_tags" :key="t" class="tag" :class="isShared(t) ? '' : 'tag-gray'">{{ t }}</span></div>
          <div v-if="deep.lifestyle_tags && deep.lifestyle_tags.length" style="margin-top:6px"><span class="muted">生活方式：</span><span v-for="t in deep.lifestyle_tags" :key="t" class="tag" :class="isShared(t) ? '' : 'tag-gray'">{{ t }}</span></div>
          <div v-if="deep.partner_expect && deep.partner_expect.length" style="margin-top:6px"><span class="muted">择偶期待：</span><span v-for="t in deep.partner_expect" :key="t" class="tag tag-gray">{{ t }}</span></div>
          <div v-if="p.fusion && p.fusion.reasons && p.fusion.reasons.length" class="muted" style="margin-top:8px">契合理由：{{ p.fusion.reasons.join(' · ') }}</div>
        </div>
        <div v-if="p.fusion && ((p.fusion.common_points && p.fusion.common_points.length) || (p.fusion.differences && p.fusion.differences.length))" class="card">
          <div class="row-between" style="align-items:center">
            <h3 class="title" style="font-size:16px">契合分析</h3>
            <span v-if="p.fusion.level_label" class="tag tag-gray">{{ p.fusion.level_label }}</span>
          </div>
          <div class="muted" style="font-size:12px;margin-top:4px">基于双方已填资料客观比对，仅供交流参考，不代表婚恋结果</div>
          <div style="margin-top:10px">
            <div style="font-weight:600;font-size:14px">共同点</div>
            <div v-for="(t, i) in (p.fusion.common_points || [])" :key="'c' + i" class="fusion-line fusion-common">{{ t }}</div>
          </div>
          <div style="margin-top:12px">
            <div style="font-weight:600;font-size:14px">可沟通差异</div>
            <div v-for="(d, i) in (p.fusion.differences || [])" :key="'d' + i" class="fusion-line fusion-diff">{{ d.text }}</div>
          </div>
        </div>
        <div v-if="deep && (deep.most_highlight || deep.most_embarrassing)" class="card">
          <h3 class="title" style="font-size:16px">趣味问答</h3>
          <p v-if="deep.most_highlight"><b>最精彩的事：</b>{{ deep.most_highlight }}</p>
          <p v-if="deep.most_embarrassing"><b>最糗的事：</b>{{ deep.most_embarrassing }}</p>
        </div>
        <div v-if="deep && (deep.marriage_view || deep.family_bg || deep.future_plan)" class="card">
          <h3 class="title" style="font-size:16px">婚恋与家庭</h3>
          <p v-if="deep.marriage_view"><b>婚恋观：</b>{{ deep.marriage_view }}</p>
          <p v-if="deep.family_bg"><b>家庭背景：</b>{{ deep.family_bg }}</p>
          <p v-if="deep.future_plan"><b>未来规划：</b>{{ deep.future_plan }}</p>
        </div>
        <div v-if="p.photos && p.photos.length" class="card">
          <h3 class="title" style="font-size:16px">生活照</h3>
          <div class="row" style="flex-wrap:wrap">
            <div v-for="(src, i) in p.photos" :key="i" style="margin:4px;text-align:center">
              <img :src="src" style="width:88px;height:88px;object-fit:cover;border-radius:8px" />
              <div v-if="(p.photo_types || [])[i]" class="muted" style="font-size:12px;margin-top:2px">{{ photoTypeLabel((p.photo_types || [])[i]) }}</div>
            </div>
          </div>
        </div>
      </template>
      <div v-if="data.trust" class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">诚信档案</h3><span class="tag">{{ data.trust.level_label }}</span></div>
        <div class="muted" style="margin-top:4px">展示核验状态与方式，材料原件与证件号不对外公开</div>
        <div class="trust-grid" style="margin-top:8px">
          <div v-for="c in data.trust.checks" :key="c.key" class="trust-check">
            <span class="trust-mark" :class="'trust-' + c.status">{{ trustStatus(c.status) }}</span>
            <strong>{{ c.label }}</strong>
            <span v-if="c.method" class="muted trust-method">{{ c.method }}<template v-if="c.at"> · {{ c.at }}</template></span>
            <span v-if="c.expires_at && (c.status === 'expired' || c.expiry_state === 'expiring')" class="muted trust-method">
              {{ c.status === 'expired' ? '到期于 ' + c.expires_at + '，待更新' : '有效期至 ' + c.expires_at }}
            </span>
          </div>
        </div>
        <div v-if="data.trust.official_agent" class="muted" style="margin-top:10px">
          官方归属红娘：{{ data.trust.official_agent.nickname }}（核验码 {{ data.trust.official_agent.invite_code }}）· 可凭此核对红娘身份
        </div>
        <div class="muted trust-tips">
          <div v-for="(tip, i) in data.trust.safety_tips" :key="i">· {{ tip }}</div>
        </div>
      </div>
      <!-- 操作层统一收进 dock -->
      <div v-if="!p || !p.isOwner" class="dock">
        <div class="dock-inner">
          <button v-if="data.locked" class="btn" :disabled="busy" @click="lockedAction">
            {{ busy ? '处理中…' : lockedActionLabel }}
          </button>
          <template v-else>
            <button class="btn" :disabled="busy" @click="interest">表达中意</button>
            <button v-if="giftCatalog.length" class="btn btn-ghost" :disabled="busy" @click="openGift">赠送礼物</button>
            <button v-if="canRequestDate" class="btn btn-ghost" :disabled="busy" @click="dateRequest">申请约见</button>
          </template>
        </div>
      </div>
      <template v-if="guideOpen">
        <!-- 引导只在弹层出现，只认按钮关闭 -->
        <div class="mask"></div>
        <div class="sheet">
          <div class="row-between" style="margin-bottom:10px"><strong>查看清晰照片与资料</strong><button class="btn btn-ghost btn-sm" @click="guideOpen = false">关闭</button></div>
          <div class="muted" style="margin-bottom:12px">{{ data.tip }}；每次查看消耗 {{ viewCost }} 礼遇值（不含联系方式），开通会员时赠送礼遇值，会员到期后可续费。</div>
          <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="guideOpen = false; lockedAction()">{{ lockedActionLabel }}</button>
        </div>
      </template>
      <template v-if="giftOpen">
        <!-- 表单弹层只认按钮关闭 -->
        <div class="mask"></div>
        <div class="sheet">
          <div class="row-between" style="margin-bottom:10px"><strong>赠送礼物</strong><button class="btn btn-ghost btn-sm" @click="giftOpen = false">关闭</button></div>
          <div class="muted" style="margin-bottom:10px">礼物赠送即扣费、平台抽佣后净额入账对方且不可退；对同一对象累计赠送达档位后自动逐级开放深度档案、约见申请资格与红娘优先协调。</div>
          <div class="card" style="margin-bottom:10px">
            <div class="row-between"><span>累计赠送</span><strong>{{ progress.total_credits }} 礼遇值</strong></div>
            <div class="muted" style="margin-top:4px">{{ progress.current_level ? ('当前档位：' + progress.current_name) : '尚未达档' }}<span v-if="progress.next_level"> · 再赠 {{ progress.next_credits }} 礼遇值解锁「{{ progress.next_name }}」</span></div>
            <div v-for="l in progress.levels" :key="l.level" class="muted" style="margin-top:4px">
              <span :class="l.reached ? '' : 'muted'">{{ l.reached ? '✓' : '○' }} {{ l.name }}（{{ l.threshold_credits }}）：{{ l.desc }}</span>
            </div>
          </div>
          <div class="gift-grid">
            <button v-for="g in giftCatalog" :key="g.code" type="button" class="gift-item"
              :class="{ active: selectedGift === g.code }" :disabled="busy" @click="selectedGift = g.code">
              <div class="gift-icon">{{ g.icon || '🎁' }}</div>
              <div class="gift-name">{{ g.name }}</div>
              <div class="muted">{{ g.credits }} 礼遇值</div>
              <div v-if="g.desc" class="muted" style="font-size:12px">{{ g.desc }}</div>
            </button>
          </div>
          <div v-if="selectedGiftItem" class="muted" style="margin-bottom:8px">平台抽佣 {{ Math.round(commissionRate * 100) }}%（{{ selectedFee }} 礼遇值），对方实得 {{ selectedNet }} 礼遇值</div>
          <div class="field"><label>赠言（选填）</label><input v-model.trim="giftNote" placeholder="想对 TA 说的话" maxlength="200" /></div>
          <div v-if="!giftEligibility.ok" class="muted" style="margin-bottom:8px">{{ giftEligibility.message }}</div>
          <button class="btn btn-sm" style="width:100%" :disabled="busy || !giftEligibility.ok || !selectedGift" @click="sendGift">
            {{ busy ? '赠送中…' : ('赠送' + (selectedGiftItem ? '「' + selectedGiftItem.name + '」' : '礼物') + (selectedGiftItem ? ' · ' + selectedGiftItem.credits + ' 礼遇值' : '')) }}
          </button>
        </div>
      </template>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, requireLogin } from '../api'
import { getToken } from '../utils/auth'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const guest = computed(() => !getToken())
const data = ref(null), loading = ref(true), busy = ref(false), viewCost = ref(20), creditBalance = ref(0), commissionRate = ref(0.1)
const guideOpen = ref(false), giftOpen = ref(false), selectedGift = ref(''), giftNote = ref('')
const p = computed(() => data.value && !data.value.locked ? data.value.profile : null)
const rankBadge = computed(() => (data.value && data.value.rank_badge) || null)
const deep = computed(() => data.value && !data.value.locked ? data.value.deep_profile : null)
const giftCatalog = computed(() => (data.value && data.value.gift_catalog) || [])
const progress = computed(() => (data.value && data.value.gift_progress) || { total_credits: 0, current_level: 0, current_name: '', next_level: 0, next_name: '', next_credits: 0, levels: [] })
const giftEligibility = computed(() => (data.value && data.value.gift_eligible) || { ok: false, message: '请先登录' })
const selectedGiftItem = computed(() => giftCatalog.value.find(g => g.code === selectedGift.value) || null)
const selectedFee = computed(() => selectedGiftItem.value ? Math.floor(selectedGiftItem.value.credits * commissionRate.value) : 0)
const selectedNet = computed(() => selectedGiftItem.value ? selectedGiftItem.value.credits - selectedFee.value : 0)
const canRequestDate = computed(() => !!(data.value && data.value.can_request_date))
const vipActive = computed(() => !!(data.value && data.value.vip_active))
const lockedActionLabel = computed(() => guest.value ? '登录后解锁查看' : (!vipActive.value ? '开通会员解锁查看' : (creditBalance.value < viewCost.value ? '礼遇值不足 · 去充值' : '消耗 ' + viewCost.value + ' 礼遇值查看')))
function genderLabel(g) { return g === 1 ? '男' : (g === 2 ? '女' : '性别未填') }
function trustStatus(s) { return { approved: '已核验', expired: '已到期·待更新', pending: '审核中', declared: '已声明', missing: '未提交' }[s] || '未提交' }
function ageOf(y) { return y ? new Date().getFullYear() - y : '?' }
function isShared(t) { return !!(p.value && p.value.fusion && (p.value.fusion.shared || []).includes(t)) }
function photoTypeLabel(t) { return { closeup: '近身照', half: '半身照', full: '全身照', scene: '场景照' }[t] || '' }
function goCredits() { router.push('/me?recharge=1') }
function goMembership() { router.push('/me/membership') }
function lockedAction() {
  if (guest.value) return requireLogin('登录后可开通会员并消耗礼遇值查看清晰照片与资料')
  if (!vipActive.value) return goMembership()
  if (creditBalance.value < viewCost.value) return goCredits()
  return unlock()
}
function openGift() {
  if (guest.value) return requireLogin('登录并解锁对方资料后可赠送礼物')
  if (!giftEligibility.value.ok) {
    if (giftEligibility.value.code === 'MEMBERSHIP_REQUIRED') return goMembership()
    if (giftEligibility.value.code === 'VIEW_LOCKED') return lockedAction()
    return toast(giftEligibility.value.message)
  }
  if (!selectedGift.value && giftCatalog.value.length) selectedGift.value = giftCatalog.value[0].code
  giftOpen.value = true
}
async function load() {
  loading.value = true
  try {
    data.value = await api.get('/profile/' + route.params.id)
    const cat = await api.get('/gifts/catalog', { silentAuth: true })
    commissionRate.value = cat.commission_rate === undefined ? 0.1 : cat.commission_rate
    if (!guest.value) {
      const m = await api.get('/membership/mine', { silentAuth: true })
      viewCost.value = m.credit_view_cost || data.value.view_cost || 20
      creditBalance.value = m.credit_balance || 0
    }
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
async function unlock() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.post('/access/unlock', { target_id: route.params.id })
    toast('已解锁，可查看清晰照片与资料（不含联系方式）· 剩余 ' + r.balance + ' 礼遇值')
    await load()
  } catch (e) {
    toast(e.message)
    if (e.code === 'MEMBERSHIP_REQUIRED') goMembership()
    else if (e.code === 'CREDIT_NOT_ENOUGH') goCredits()
  } finally { busy.value = false }
}
async function interest() {
  if (guest.value) return requireLogin('登录并解锁对方资料后即可表达中意')
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/interests', { to_user: route.params.id })
    toast('已表达中意，将交由双方红娘组织面约见')
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function sendGift() {
  if (guest.value) { giftOpen.value = false; return requireLogin('登录并解锁对方资料后可赠送礼物') }
  if (busy.value || !selectedGift.value) return
  busy.value = true
  try {
    const r = await api.post('/gifts/send', { to_user: route.params.id, gift_code: selectedGift.value, note: giftNote.value })
    toast('已赠送「' + r.send.gift_name + '」，平台抽佣 ' + r.send.platform_fee_credits + '、对方实得 ' + r.send.net_credits + ' 礼遇值' + (r.level_up ? ('，解锁「' + r.level_up.name + '」') : ''))
    giftOpen.value = false; giftNote.value = ''
    await load()
  } catch (e) {
    toast(e.message)
    if (e.code === 'CREDIT_NOT_ENOUGH') { giftOpen.value = false; goCredits() }
    else if (e.code === 'MEMBERSHIP_REQUIRED') { giftOpen.value = false; goMembership() }
  } finally { busy.value = false }
}
async function dateRequest() {
  if (guest.value) return requireLogin('登录后可发起约见申请')
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates', { to_user: route.params.id })
    toast('约见申请已发送，等待对方回应；同意后由双方归属红娘协调面约见')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<style scoped>
.gift-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; margin-bottom: 12px; }
.gift-item { border: 1px solid var(--t-line); border-radius: 10px; padding: 10px 6px; background: var(--t-card); text-align: center; cursor: pointer; color: inherit; }
.gift-item.active { border: 2px solid var(--t-accent); }
.gift-item:disabled { opacity: .6; }
.gift-icon { font-size: 24px; line-height: 1.2; }
.gift-name { font-weight: 600; font-size: 14px; margin: 4px 0 2px; }
.trust-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.trust-check { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 8px; border: 1px solid var(--t-line); border-radius: 8px; font-size: 13px; }
.trust-mark { font-size: 11px; border-radius: 999px; padding: 1px 7px; background: #eceff1; color: #607d8b; }
.trust-approved { background: rgba(46, 125, 50, 0.12); color: #2e7d32; }
.trust-pending { background: rgba(217, 119, 6, 0.12); color: #b45309; }
.trust-declared { background: rgba(54, 116, 183, 0.12); color: #2b5f9e; }
.trust-method { width: 100%; font-size: 11px; }
.trust-tips { margin-top: 10px; padding: 8px 10px; background: rgba(0, 0, 0, 0.025); border-radius: 8px; font-size: 12px; line-height: 1.7; }
.fusion-line { font-size: 13px; line-height: 1.6; padding: 6px 10px; margin-top: 5px; border-radius: 8px; }
.fusion-common { background: rgba(46, 125, 50, 0.08); color: #2e7d32; }
.fusion-diff { background: rgba(217, 119, 6, 0.08); color: #8a5a13; }
</style>
