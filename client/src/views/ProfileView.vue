<template>
  <div class="page">
    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="!data" class="empty">资料不可用</div>
    <template v-else>
      <!-- 信息展示区：只放信息（基础条件 + 认证勋章 + 服务端模糊照片），绝不展示联系信息 -->
      <template v-if="data.locked">
        <div class="card">
          <div class="row">
            <img v-if="data.brief.avatar" class="avatar" :src="data.brief.avatar" style="width:72px;height:72px" alt="" />
            <div v-else class="avatar" style="width:72px;height:72px">{{ (data.brief.nickname || '?').slice(0, 1) }}</div>
            <div>
              <div style="font-size:20px;font-weight:600">{{ data.brief.nickname }} <span class="tag">未解锁</span><span v-if="data.fusion" class="tag tag-gray">{{ data.fusion.level_label }}</span></div>
              <div class="muted">{{ genderLabel(data.brief.gender) }} · {{ data.brief.age || '?' }}岁 · {{ data.brief.city || '未填城市' }}</div>
            </div>
          </div>
          <div style="margin-top:10px">
            <span v-for="b in data.brief.badges" :key="b.type" class="tag">{{ b.label }}</span>
          </div>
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
              <div style="font-size:20px;font-weight:600">{{ p.nickname }} <span v-if="p.vip_level >= 2" class="tag">SVIP</span><span v-else-if="p.vip_level === 1" class="tag">VIP</span><span v-if="p.fusion" class="tag tag-gray">{{ p.fusion.level_label }}</span></div>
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
        <div v-if="(p.values_tags && p.values_tags.length) || (p.lifestyle_tags && p.lifestyle_tags.length) || (p.partner_expect && p.partner_expect.length)" class="card">
          <h3 class="title" style="font-size:16px">价值观与期待</h3>
          <div v-if="p.values_tags && p.values_tags.length" style="margin-top:6px"><span class="muted">价值观：</span><span v-for="t in p.values_tags" :key="t" class="tag" :class="isShared(t) ? '' : 'tag-gray'">{{ t }}</span></div>
          <div v-if="p.lifestyle_tags && p.lifestyle_tags.length" style="margin-top:6px"><span class="muted">生活方式：</span><span v-for="t in p.lifestyle_tags" :key="t" class="tag" :class="isShared(t) ? '' : 'tag-gray'">{{ t }}</span></div>
          <div v-if="p.partner_expect && p.partner_expect.length" style="margin-top:6px"><span class="muted">择偶期待：</span><span v-for="t in p.partner_expect" :key="t" class="tag tag-gray">{{ t }}</span></div>
          <div v-if="p.fusion && p.fusion.shared && p.fusion.shared.length" class="muted" style="margin-top:8px">共同标签：{{ p.fusion.shared.join('、') }}</div>
        </div>
        <div v-if="p.most_highlight || p.most_embarrassing" class="card">
          <h3 class="title" style="font-size:16px">趣味问答</h3>
          <p v-if="p.most_highlight"><b>最精彩的事：</b>{{ p.most_highlight }}</p>
          <p v-if="p.most_embarrassing"><b>最糗的事：</b>{{ p.most_embarrassing }}</p>
        </div>
        <div v-if="p.marriage_view || p.family_bg || p.future_plan || p.about" class="card">
          <h3 class="title" style="font-size:16px">关于我</h3>
          <p v-if="p.marriage_view"><b>婚恋观：</b>{{ p.marriage_view }}</p>
          <p v-if="p.family_bg"><b>家庭背景：</b>{{ p.family_bg }}</p>
          <p v-if="p.future_plan"><b>未来规划：</b>{{ p.future_plan }}</p>
          <p v-if="p.about"><b>自我介绍：</b>{{ p.about }}</p>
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
      <!-- 操作层统一收进 dock -->
      <div v-if="!p || !p.isOwner" class="dock">
        <div class="dock-inner">
          <button v-if="data.locked" class="btn" :disabled="busy" @click="lockedAction">
            {{ busy ? '处理中…' : lockedActionLabel }}
          </button>
          <button v-else class="btn" :disabled="busy" @click="interest">表达中意</button>
          <button v-if="giftTiers.length" class="btn btn-ghost" :disabled="busy" @click="giftOpen = true">赠礼约见</button>
        </div>
      </div>
      <template v-if="guideOpen">
        <!-- 引导只在弹层出现，只认按钮关闭 -->
        <div class="mask"></div>
        <div class="sheet">
          <div class="row-between" style="margin-bottom:10px"><strong>查看清晰照片与完整资料</strong><button class="btn btn-ghost btn-sm" @click="guideOpen = false">关闭</button></div>
          <div class="muted" style="margin-bottom:12px">{{ data.tip }}；每次查看消耗 {{ viewCost }} 权益值（不含联系方式），开通会员时赠送权益值，会员到期后可续费。</div>
          <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="guideOpen = false; lockedAction()">{{ lockedActionLabel }}</button>
        </div>
      </template>
      <template v-if="giftOpen">
        <!-- 表单弹层只认按钮关闭 -->
        <div class="mask"></div>
        <div class="sheet">
          <div class="row-between" style="margin-bottom:10px"><strong>赠礼约见</strong><button class="btn btn-ghost btn-sm" @click="giftOpen = false">关闭</button></div>
          <div class="muted" style="margin-bottom:10px">选择一档赠礼发起约见；对方拒绝或超时未回应将自动退还赠礼，同意后赠礼锁约至约见完成。</div>
          <div class="field"><label>赠礼档位</label><BottomSelect v-model="tierIndex" :options="giftOptions" /></div>
          <div class="field"><label>约见留言（选填）</label><input v-model.trim="giftNote" placeholder="想对 TA 说的话" /></div>
          <button class="btn btn-sm" style="width:100%" :disabled="busy" @click="sendGiftDate">{{ busy ? '提交中…' : '赠送并提交约见' }}</button>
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
import BottomSelect from '../components/BottomSelect.vue'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const guest = computed(() => !getToken())
const data = ref(null), loading = ref(true), busy = ref(false), viewCost = ref(20), creditBalance = ref(0)
const guideOpen = ref(false), giftOpen = ref(false), tierIndex = ref(0), giftNote = ref('')
const p = computed(() => data.value && !data.value.locked ? data.value.profile : null)
const giftTiers = computed(() => (data.value && data.value.gift_tiers) || [])
const giftOptions = computed(() => giftTiers.value.map((t, i) => ({ value: i, label: t.name + ' · ' + t.credits + ' 权益值' })))
const vipActive = computed(() => !!(data.value && data.value.vip_active))
const lockedActionLabel = computed(() => guest.value ? '登录后解锁查看' : (!vipActive.value ? '开通会员解锁查看' : (creditBalance.value < viewCost.value ? '权益值不足 · 去充值' : '消耗 ' + viewCost.value + ' 权益值查看')))
function genderLabel(g) { return g === 1 ? '男' : (g === 2 ? '女' : '性别未填') }
function ageOf(y) { return y ? new Date().getFullYear() - y : '?' }
function isShared(t) { return !!(p.value && p.value.fusion && (p.value.fusion.shared || []).includes(t)) }
function photoTypeLabel(t) { return { closeup: '近身照', half: '半身照', full: '全身照', scene: '场景照' }[t] || '' }
function goCredits() { router.push('/me/credits') }
function goMembership() { router.push('/me/membership') }
function lockedAction() {
  if (guest.value) return requireLogin('登录后可开通会员并消耗权益值查看清晰照片与完整资料')
  if (!vipActive.value) return goMembership()
  if (creditBalance.value < viewCost.value) return goCredits()
  return unlock()
}
async function load() {
  loading.value = true
  try {
    data.value = await api.get('/profile/' + route.params.id)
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
    toast('已解锁，可查看清晰照片与完整资料（不含联系方式）· 剩余 ' + r.balance + ' 权益值')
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
async function sendGiftDate() {
  if (guest.value) { giftOpen.value = false; return requireLogin('登录后可发起赠礼约见') }
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/access/direct-dates', { to_user: route.params.id, tier_index: tierIndex.value, note: giftNote.value })
    toast('赠礼约见已发送，等待对方回应（拒绝将自动退还赠礼）')
    giftOpen.value = false; giftNote.value = ''
    await load()
  } catch (e) {
    toast(e.message)
    if (e.code === 'CREDIT_NOT_ENOUGH') { giftOpen.value = false; goCredits() }
  } finally { busy.value = false }
}
onMounted(load)
</script>
