<template>
  <div v-if="!token" class="page">
    <div class="card" style="text-align:center;padding:28px 16px">
      <h2 style="color:var(--t-accent);margin:0 0 6px">同城缘</h2>
      <div class="muted">真实 · 严肃 · 以婚姻为导向</div>
      <p class="muted" style="margin:18px 0">游客可先浏览发现与圈层广场；登录后即可完善资料、解锁清晰照片、表达中意并参与红娘面约见。</p>
      <router-link to="/login" class="btn" style="width:100%">登录 / 注册</router-link>
      <router-link to="/discover" class="btn btn-ghost" style="width:100%;margin-top:8px">继续逛逛</router-link>
    </div>
  </div>
  <div v-else class="page">
    <div class="card me-profile">
      <img v-if="acc.avatar" class="avatar" :src="acc.avatar" style="width:62px;height:62px" />
      <div v-else class="avatar" style="width:62px;height:62px">{{ (acc.nickname || '会').slice(0, 1) }}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:17px">{{ acc.nickname || '未设置昵称' }} <span class="tag">{{ acc.role === 'matchmaker' ? '红娘' : '相亲者' }}</span></div>
        <div class="muted me-meta">{{ roleLine }}</div>
        <div v-if="acc.agent" class="muted me-meta">归属红娘：{{ acc.agent.nickname }}（{{ acc.agent.invite_code }}）</div>
      </div>
      <router-link to="/me/membership" class="btn btn-sm">{{ overview.credits && overview.credits.vip_active ? '续费' : '开通会员' }}</router-link>
    </div>

    <TodosCard :todos="overview.todos || []" title="今日待办"
      :empty-text="acc.role === 'matchmaker' ? '今日没有待办，可以去发现页看看新成员' : '今日没有待办，资料与约见都跟进好了'"
      :subtitle="acc.role === 'matchmaker' ? '复核、约见与相亲团待跟进事项，点选直达' : '认证、约见与会员相关事项，点选直达'" />

    <div v-if="acc.role === 'seeker'" class="card me-credit">
      <div class="row-between" style="flex-wrap:wrap;gap:10px">
        <div>
          <div class="muted">我的礼遇值</div>
          <div class="me-credit-num">{{ overview.credits ? overview.credits.balance : (acc.credit_balance || 0) }} <span>礼遇值</span></div>
          <div class="muted me-credit-hint">
            {{ overview.credits && overview.credits.vip_active
              ? ('可查看约 ' + (overview.credits.can_view || 0) + ' 位相亲者清晰资料 · 每次 ' + viewCost + ' 礼遇值（不含联系方式）')
              : '开通会员后可用礼遇值查看清晰照片与完整资料（不含联系方式）' }}
          </div>
          <div v-if="overview.credits && overview.credits.vip_active && overview.credits.vip_expires_at" class="muted" style="margin-top:3px">
            会员有效期至 {{ String(overview.credits.vip_expires_at).slice(0, 10) }}
          </div>
        </div>
        <div class="row">
          <button class="btn btn-sm" :disabled="payBusy" @click="openRecharge">立即充值</button>
          <router-link to="/me/credits" class="btn btn-sm btn-ghost">明细</router-link>
        </div>
      </div>
    </div>

    <router-link v-if="acc.role === 'seeker'" to="/me/become-matchmaker" class="card me-summary">
      <div>
        <div class="muted">成为红娘 · 组建相亲团</div>
        <strong style="font-size:16px">提交结业资质，开通红娘入驻</strong>
        <div class="muted">凭机构结业编号取得准入资格，再支付入驻费（种子抵扣码可抵付）</div>
      </div>
      <span class="todo-cta">立即申请 ›</span>
    </router-link>

    <router-link v-if="overview.earnings" to="/earnings" class="card me-summary">
      <div>
        <div class="muted">我的收益 · 可提现</div>
        <strong class="me-money">¥{{ ((overview.earnings.available_cents || 0) / 100).toFixed(2) }}</strong>
        <div class="muted">累计 ¥{{ ((overview.earnings.total_cents || 0) / 100).toFixed(2) }} · 审核/打款中 ¥{{ ((overview.earnings.pending_cents || 0) / 100).toFixed(2) }}</div>
      </div>
      <span class="todo-cta">查看收益与提现 ›</span>
    </router-link>

    <div class="card me-group" v-if="acc.role === 'matchmaker'">
      <div class="me-group-title">红娘工作</div>
      <router-link class="row-between me-link" to="/workbench"><span>红娘工作台</span><span class="muted">待办 · 约见 · 复核 ›</span></router-link>
      <router-link class="row-between me-link" to="/circle"><span>相亲团</span><span class="muted">名下相亲者与进度 ›</span></router-link>
      <router-link class="row-between me-link" to="/earnings"><span>我的收益</span><span class="muted">明细与提现 ›</span></router-link>
    </div>

    <div class="card me-group">
      <div class="me-group-title">我的资料与关系</div>
      <router-link class="row-between me-link" to="/me/profile"><span>编辑婚恋资料</span><span class="muted">›</span></router-link>
      <router-link class="row-between me-link" to="/me/personality"><span>性格测试</span><span class="muted">相处画像 · 契合对照 ›</span></router-link>
      <router-link class="row-between me-link" to="/arrangements"><span>中意与面约见</span><span class="muted">›</span></router-link>
      <router-link class="row-between me-link" to="/me/membership"><span>会员与订单</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'seeker'" class="row-between me-link" to="/me/credits"><span>礼遇值明细</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'seeker'" class="row-between me-link" to="/me/become-matchmaker"><span>成为红娘</span><span class="muted">结业资质 · 入驻 ›</span></router-link>
    </div>

    <div class="card me-group">
      <div class="me-group-title">账户与服务</div>
      <router-link class="row-between me-link" to="/me/account"><span>账户资料（昵称/头像）</span><span class="muted">›</span></router-link>
      <router-link class="row-between me-link" to="/notifications"><span>通知中心</span><span class="muted">{{ unread > 0 ? unread + ' 条未读 ›' : '›' }}</span></router-link>
      <div class="row-between me-link" style="cursor:pointer" @click="signin">
        <span>每日签到</span>
        <span class="muted">{{ overview.signin && overview.signin.done ? '今日已签到' : ('+' + signinPoints + ' 积分 ›') }}</span>
      </div>
      <div v-if="!pc" class="row-between me-link" style="cursor:pointer" @click="logout"><span style="color:var(--t-accent)">退出登录</span><span class="muted">›</span></div>
    </div>
  </div>
  <template v-if="rechargeOpen">
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between" style="margin-bottom:8px"><strong>充值礼遇值</strong><button class="btn btn-ghost btn-sm" @click="rechargeOpen = false">关闭</button></div>
      <div class="muted" style="margin-bottom:10px">当前 {{ overview.credits ? overview.credits.balance : (acc.credit_balance || 0) }} 礼遇值 · 查看资料按次消耗，会员订阅另赠礼遇值</div>
      <div v-if="!packs.length" class="muted">暂无可充值档位，可稍后再试</div>
      <div v-for="p in packs" :key="p.code" class="row-between" style="padding:12px 6px;border-bottom:1px solid var(--t-line);cursor:pointer"
        :style="selected === p.code ? 'background:rgba(166,43,43,.06)' : ''" @click="selected = p.code">
        <div><strong>{{ p.name }}</strong><div class="muted">¥{{ (p.amount_cents / 100).toFixed(2) }}<span v-if="viewCost > 0"> · 约可查看 {{ Math.floor((p.credits || 0) / viewCost) }} 位</span></div></div>
        <span class="tag" :class="selected === p.code ? '' : 'tag-gray'">{{ selected === p.code ? '已选择' : '选择' }}</span>
      </div>
      <button class="btn btn-sm" style="margin-top:12px;width:100%" :disabled="payBusy || !selected" @click="recharge">{{ payBusy ? '充值中…' : '立即充值' }}</button>
    </div>
  </template>
</template>
<script setup>
import { ref, computed, onMounted, watch, inject } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { api } from '../api'
import { clearToken, saveUser, getToken } from '../utils/auth'
import { unread } from '../utils/notifications'
import { isPC, onDeviceChange } from '../utils/device'
import TodosCard from '../components/TodosCard.vue'
const router = useRouter(), route = useRoute(), toast = inject('toast')
const pc = ref(isPC())
onDeviceChange(() => { pc.value = isPC() })
const acc = ref({}), overview = ref({}), signing = ref(false), token = ref(getToken())
const packs = ref([]), selected = ref(''), rechargeOpen = ref(false), payBusy = ref(false), viewCost = ref(20)
const signinPoints = computed(() => (overview.value.signin && overview.value.signin.points) || 5)
const roleLine = computed(() => {
  const vip = acc.value.vip_level >= 2 ? 'SVIP 会员' : (acc.value.vip_level === 1 ? 'VIP 会员' : '免费会员')
  return (acc.value.is_admin ? '平台运营 · ' : '') + vip + ' · 积分 ' + (acc.value.points || 0)
})
async function load() {
  try {
    const [me, ov] = await Promise.all([api.get('/auth/me'), api.get('/auth/todos')])
    acc.value = me.user
    overview.value = ov || {}
    saveUser(acc.value)
    if (acc.value.role === 'seeker') {
      const c = await api.get('/membership/credits')
      packs.value = c.packs || []
      if (c.view_cost) viewCost.value = c.view_cost
    }
  } catch (e) { toast(e.message) }
}
async function openRecharge() {
  if (payBusy.value) return
  if (!packs.value.length) await load()
  if (!selected.value && packs.value.length) selected.value = packs.value[0].code
  rechargeOpen.value = true
}
async function recharge() {
  if (payBusy.value || !selected.value) return
  payBusy.value = true
  try {
    const o = await api.post('/membership/orders/credits', { pack_code: selected.value })
    const pay = await api.post('/membership/orders/' + o.id + '/pay', {})
    if (pay && pay.status === 'paid') {
      toast('充值成功，到账 ' + o.credits + ' 礼遇值')
      rechargeOpen.value = false
      await load()
    } else {
      // 真实支付网关下仅创建待支付订单，绝不误报充值成功；重复点击复用同一 pending 单
      const url = (pay && pay.payment && (pay.payment.pay_url || pay.payment.url)) || ''
      toast(url ? '请完成支付后返回查看礼遇值到账' : '充值订单已创建，请稍后完成支付')
      if (url) { rechargeOpen.value = false; location.href = url }
    }
  } catch (e) { toast(e.message) }
  finally { payBusy.value = false }
}
async function signin() {
  if (signing.value) return
  signing.value = true
  try { const r = await api.post('/auth/signin'); toast(r.done ? '今日已签到' : ('签到成功 +' + r.added + ' 积分')); await load() }
  catch (e) { toast(e.message) }
  finally { signing.value = false }
}
function logout() { clearToken(); saveUser(null); token.value = false; router.push('/discover') }
watch(() => route.query.recharge, v => { if (v === '1' && acc.value.role === 'seeker') openRecharge() })
onMounted(async () => {
  if (token.value) await load()
  if (route.query.recharge === '1' && acc.value.role === 'seeker') await openRecharge()
})
</script>
<style scoped>
.me-profile { align-items: center; }
.me-meta { font-size: 12px; margin-top: 3px; }
.me-credit { background: linear-gradient(135deg, rgba(166,43,43,0.08), rgba(166,43,43,0.02)); }
.me-credit-num { font-size: 30px; font-weight: 700; color: var(--t-accent); line-height: 1.2; margin-top: 2px; }
.me-credit-num span { font-size: 13px; font-weight: 500; }
.me-credit-hint { font-size: 12px; margin-top: 5px; }
.me-summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; color: inherit; text-decoration: none; }
.me-money { font-size: 22px; color: var(--t-accent); }
.me-group { padding-top: 10px; padding-bottom: 6px; }
.me-group-title { font-size: 12px; font-weight: 600; color: #8a8f98; margin-bottom: 4px; letter-spacing: 0.5px; }
.me-link { padding: 10px 2px; color: inherit; text-decoration: none; font-size: 14px; }
.me-link + .me-link { border-top: 1px solid var(--t-line); }
</style>
