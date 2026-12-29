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
    <div class="card row">
      <img v-if="acc.avatar" class="avatar" :src="acc.avatar" style="width:60px;height:60px" />
      <div v-else class="avatar" style="width:60px;height:60px">{{ (acc.nickname || '会').slice(0, 1) }}</div>
      <div style="flex:1">
        <div style="font-weight:600;font-size:17px">{{ acc.nickname || '未设置昵称' }} <span class="tag">{{ acc.role === 'matchmaker' ? '红娘' : '相亲者' }}</span></div>
        <div class="muted">{{ roleLine }} · 积分 {{ acc.points || 0 }}</div>
      </div>
      <router-link to="/me/membership" class="btn btn-sm">会员</router-link>
    </div>
    <div v-if="acc.agent" class="card muted">归属红娘：{{ acc.agent.nickname }}（{{ acc.agent.invite_code }}）</div>
    <div v-if="acc.role === 'seeker'" class="card">
      <div class="row-between" style="flex-wrap:wrap;gap:10px">
        <div>
          <div class="muted">我的礼遇值</div>
          <strong style="font-size:26px;color:var(--t-accent)">{{ acc.credit_balance || 0 }}</strong>
          <div class="muted" style="margin-top:4px">查看一位相亲者资料消耗 {{ viewCost }} 礼遇值 · 会员订阅另赠礼遇值</div>
        </div>
        <div class="row">
          <button class="btn btn-sm" :disabled="payBusy" @click="openRecharge">立即充值</button>
          <router-link to="/me/credits" class="btn btn-sm btn-ghost">明细</router-link>
        </div>
      </div>
    </div>
    <div class="card">
      <router-link class="row-between" to="/me/profile" style="padding:10px 0;color:inherit"><span>编辑婚恋资料</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/account" style="padding:10px 0;color:inherit"><span>账户资料（昵称/头像）</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/notifications" style="padding:10px 0;color:inherit"><span>通知中心</span><span class="muted">{{ unread > 0 ? unread + ' 条未读 ›' : '›' }}</span></router-link>
      <router-link class="row-between" to="/arrangements" style="padding:10px 0;color:inherit"><span>中意与面约见</span><span class="muted">›</span></router-link>
      <router-link class="row-between" to="/me/membership" style="padding:10px 0;color:inherit"><span>会员与订单</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'seeker'" class="row-between" to="/me/credits" style="padding:10px 0;color:inherit"><span>礼遇值明细</span><span class="muted">›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="signin"><span>每日签到</span><span class="muted">+5 积分 ›</span></div>
      <router-link v-if="acc.role === 'seeker'" class="row-between" to="/me/become-matchmaker" style="padding:10px 0;color:inherit"><span>成为红娘（付费 / CDK 兑换）</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'matchmaker'" class="row-between" to="/workbench" style="padding:10px 0;color:inherit"><span>红娘工作台</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.role === 'matchmaker'" class="row-between" to="/circle" style="padding:10px 0;color:inherit"><span>相亲团</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.can_distribute" class="row-between" to="/earnings" style="padding:10px 0;color:inherit"><span>我的收益</span><span class="muted">›</span></router-link>
      <router-link v-if="acc.is_admin" class="row-between" to="/admin" style="padding:10px 0;color:inherit"><span>管理后台</span><span class="muted">›</span></router-link>
      <div class="row-between" style="padding:10px 0;cursor:pointer" @click="logout"><span style="color:var(--t-accent)">退出登录</span><span class="muted">›</span></div>
    </div>
  </div>
  <template v-if="rechargeOpen">
    <div class="mask"></div>
    <div class="sheet">
      <div class="row-between" style="margin-bottom:8px"><strong>充值礼遇值</strong><button class="btn btn-ghost btn-sm" @click="rechargeOpen = false">关闭</button></div>
      <div class="muted" style="margin-bottom:10px">当前 {{ acc.credit_balance || 0 }} 礼遇值 · 查看资料按次消耗，会员订阅另赠礼遇值</div>
      <div v-if="!packs.length" class="muted">暂无可充值档位，可在管理后台配置</div>
      <div v-for="p in packs" :key="p.code" class="row-between" style="padding:12px 6px;border-bottom:1px solid var(--t-line);cursor:pointer"
        :style="selected === p.code ? 'background:rgba(166,43,43,.06)' : ''" @click="selected = p.code">
        <div><strong>{{ p.name }}</strong><div class="muted">¥{{ (p.amount_cents / 100).toFixed(2) }}</div></div>
        <span class="tag" :class="selected === p.code ? '' : 'tag-gray'">{{ selected === p.code ? '已选择' : '选择' }}</span>
      </div>
      <button class="btn btn-sm" style="margin-top:12px;width:100%" :disabled="payBusy || !selected" @click="recharge">{{ payBusy ? '充值中…' : '立即充值' }}</button>
    </div>
  </template>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { api } from '../api'
import { clearToken, saveUser, getToken } from '../utils/auth'
import { unread } from '../utils/notifications'
const router = useRouter(), route = useRoute(), toast = inject('toast')
const acc = ref({}), signing = ref(false), token = ref(getToken())
const packs = ref([]), selected = ref(''), rechargeOpen = ref(false), payBusy = ref(false), viewCost = ref(20)
const roleLine = computed(() => {
  const vip = acc.value.vip_level >= 2 ? 'SVIP 会员' : (acc.value.vip_level === 1 ? 'VIP 会员' : '免费会员')
  return (acc.value.is_admin ? '平台运营 · ' : '') + vip
})
async function load() {
  try {
    acc.value = (await api.get('/auth/me')).user
    saveUser(acc.value)
    if (acc.value.role === 'seeker') {
      const c = await api.get('/membership/credits')
      packs.value = c.packs || []
      if (c.view_cost) viewCost.value = c.view_cost
      if (typeof c.balance === 'number') acc.value = Object.assign({}, acc.value, { credit_balance: c.balance })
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
  try { const r = await api.post('/auth/signin'); toast(r.done ? '今日已签到' : ('签到成功 +' + r.added + ' 积分')); load() }
  catch (e) { toast(e.message) }
  finally { signing.value = false }
}
function logout() { clearToken(); saveUser(null); token.value = false; router.push('/discover') }
onMounted(async () => {
  if (token.value) await load()
  if (route.query.recharge === '1' && acc.value.role === 'seeker') await openRecharge()
})
</script>
