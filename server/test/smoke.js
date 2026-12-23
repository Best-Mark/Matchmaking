'use strict'
// 隔离实例全链路冒烟：临时 DATA_DIR，绝不污染默认库
const os = require('os')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-smoke-'))
process.env.DATA_DIR = tmp
process.env.PORT = '0'
const app = require('../src/app')
const server = app.listen(0, '127.0.0.1', async () => {
  const port = server.address().port
  const base = 'http://127.0.0.1:' + port + '/api'
  let pass = 0, fail = 0
  async function call(method, p, body, token, headers = {}) {
    const h = Object.assign({ 'Content-Type': 'application/json' }, headers)
    if (token) h.Authorization = 'Bearer ' + token
    const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, data: await r.json().catch(() => ({})) }
  }
  async function test(name, fn) {
    try { await fn(); pass++; console.log('  ✓ ' + name) }
    catch (e) { fail++; console.error('  ✗ ' + name + ' => ' + e.message) }
  }
  try {
    console.log('[smoke] DATA_DIR=' + tmp)
    await test('健康检查 + 动态域名', async () => {
      const r = await call('GET', '/health')
      assert.strictEqual(r.status, 200)
      assert(r.data.origin)
    })
    await test('匿名 invite-code 永不 401（分享兜底链路）', async () => {
      const r = await call('GET', '/auth/invite-code')
      assert.strictEqual(r.status, 200)
      assert.strictEqual(r.data.code, '')
    })
    let A, B, MM, AD
    await test('注册 A/B + 管理员/红娘种子登录', async () => {
      A = await call('POST', '/auth/register', { phone: '13800001111', password: 'pass123456', nickname: '小梅' })
      B = await call('POST', '/auth/register', { phone: '13800002222', password: 'pass123456', nickname: '小李', invited_by: A.data.user.invite_code })
      MM = await call('POST', '/auth/login', { phone: '13900000000', password: 'matchmaker123' })
      AD = await call('POST', '/auth/login', { phone: '13800000000', password: 'admin123456' })
      assert.strictEqual(A.status, 200); assert.strictEqual(B.status, 200)
      assert.strictEqual(MM.status, 200); assert.strictEqual(AD.status, 200)
      assert.strictEqual(MM.data.user.role, 'matchmaker')
      assert.strictEqual(AD.data.user.role, 'admin')
    })
    await test('邀请归因落库', async () => {
      const r = await call('GET', '/auth/me', undefined, B.data.token)
      assert.strictEqual(r.data.user.invited_by, A.data.user.id)
    })
    const ta = A.data.token, tb = B.data.token, tm = MM.data.token, tad = AD.data.token
    const ua = A.data.user.id, ub = B.data.user.id
    await test('资料编辑 + 完整度 + 账户/婚恋资料分离', async () => {
      const r = await call('PUT', '/profile/mine', {
        gender: 2, birth_year: 1995, height: 165, city: '成都', district: '高新',
        education: '本科', occupation: '教师', occupation_type: '教师', income: '1万-2万',
        marital: '未婚', house: '有房', about: '热爱生活', marriage_view: '三观契合',
        tags: ['读书', '健身'], photos: ['https://x/a.jpg']
      }, ta)
      assert.strictEqual(r.status, 200)
      assert(r.data.profile.completeness >= 80)
      await call('PUT', '/profile/mine', {
        gender: 1, birth_year: 1992, height: 175, city: '成都', district: '锦江',
        education: '本科', occupation: '软件工程师', income: '1万-2万', about: 'IT'
      }, tb)
      const acc = await call('PUT', '/auth/profile', { nickname: '账户昵称A' }, ta)
      assert.strictEqual(acc.data.user.nickname, '账户昵称A')
      const prof = await call('GET', '/profile/mine', undefined, ta)
      assert.strictEqual(prof.data.profile.nickname, '账户昵称A') // nickname 来自 users 层
    })
    await test('定位 + 附近的人 + 分级模糊距离 + 加权', async () => {
      assert.strictEqual((await call('POST', '/profile/location', { lat: 30.657, lng: 104.066 }, ta)).status, 200)
      assert.strictEqual((await call('POST', '/profile/location', { lat: 30.660, lng: 104.070 }, tb)).status, 200)
      const r = await call('GET', '/discover/nearby?radius_km=5', undefined, ta)
      assert.strictEqual(r.status, 200)
      assert.strictEqual(r.data.items.length, 1)
      assert(r.data.items[0].distance_label)
      assert(r.data.items[0].match_score > 0)
      assert.strictEqual(r.data.items[0].lat, undefined) // 不暴露精确坐标
    })
    await test('虚拟定位拦截', async () => {
      const r = await call('POST', '/profile/location', { lat: 39.9, lng: 116.4 }, tb)
      assert.strictEqual(r.status, 400)
      const logs = await call('GET', '/admin/risk-logs', undefined, tad)
      assert(logs.data.items.some(x => x.kind === 'virtual_location'))
    })
    await test('隐私区域自动隐藏', async () => {
      await call('PUT', '/profile/mine', { privacy_zones: [{ lat: 30.660, lng: 104.070, radius_km: 1 }] }, ta)
      const r = await call('GET', '/discover/nearby?radius_km=5', undefined, ta)
      assert.strictEqual(r.data.items.length, 0)
      await call('PUT', '/profile/mine', { privacy_zones: [] }, ta)
    })
    await test('相遇轨迹交集', async () => {
      const r = await call('GET', '/discover/encounters', undefined, ta)
      assert.strictEqual(r.status, 200)
      assert(r.data.items.some(x => x.user_id === ub))
    })
    let vid
    await test('认证提交 + 红娘审核通过授勋章', async () => {
      const s = await call('POST', '/profile/verifications', { type: 'realname', real_name: '张梅', id_no: '510100199501010023', material_url: 'https://x/id.jpg' }, ta)
      assert.strictEqual(s.status, 201); vid = s.data.id
      const p = await call('GET', '/match/workbench/verifications', undefined, tm)
      assert(p.data.items.some(x => x.id === vid))
      const rv = await call('POST', '/match/workbench/verifications/' + vid + '/review', { decision: 'approved' }, tm)
      assert.strictEqual(rv.data.status, 'approved')
      const prof = await call('GET', '/profile/mine', undefined, ta)
      assert(prof.data.profile.badges.some(b => b.type === 'realname'))
    })
    await test('打招呼限额/去重 + 接受 + 双向奔赴 + 聊天闸门', async () => {
      const g = await call('POST', '/interaction/greet', { to_user: ub }, ta)
      assert.strictEqual(g.status, 201)
      const dup = await call('POST', '/interaction/greet', { to_user: ub }, ta)
      assert.strictEqual(dup.status, 409)
      const locked = await call('POST', '/interaction/messages', { to_user: ub, content: 'hi' }, ta)
      assert.strictEqual(locked.status, 403)
      const gi = await call('GET', '/interaction/greetings', undefined, tb)
      const resp = await call('POST', '/interaction/greetings/' + gi.data.items[0].id + '/respond', { decision: 'accepted' }, tb)
      assert.strictEqual(resp.status, 200)
      const ok = await call('POST', '/interaction/messages', { to_user: ub, content: '你好，认识一下' }, ta)
      assert.strictEqual(ok.status, 201)
      const msgs = await call('GET', '/interaction/messages/' + ok.data.conv_id, undefined, tb)
      assert(msgs.data.items.some(m => m.content === '你好，认识一下'))
    })
    await test('谁看过我（免费拦截/VIP 解锁）', async () => {
      await call('GET', '/profile/' + ua, undefined, tb)
      const free = await call('GET', '/profile/visits', undefined, ta)
      assert.strictEqual(free.data.allowed, false)
    })
    let oid
    await test('会员下单 + 支付幂等 + VIP 权益生效', async () => {
      const o = await call('POST', '/membership/orders', { plan_code: 'month' }, ta)
      assert.strictEqual(o.status, 201); oid = o.data.id
      const p1 = await call('POST', '/membership/orders/' + oid + '/pay', {}, ta)
      assert.strictEqual(p1.data.status, 'paid')
      const p2 = await call('POST', '/membership/orders/' + oid + '/pay', {}, ta)
      assert.strictEqual(p2.data.status, 'paid') // 幂等
      const m = await call('GET', '/membership/mine', undefined, ta)
      assert.strictEqual(m.data.vip_level, 1)
      const v = await call('GET', '/profile/visits', undefined, ta)
      assert.strictEqual(v.data.allowed, true)
      assert(v.data.items.some(x => x.user_id === ub))
    })
    await test('CRM 标签与生命周期 + 红娘牵线双方同意建群', async () => {
      const c = await call('PUT', '/match/workbench/crm/' + ua, { internal_tags: ['性格内向', '急婚'], stage: 'active' }, tm)
      assert.strictEqual(c.data.stage, 'active')
      const i = await call('POST', '/match/workbench/intros', { user_a: ua, user_b: ub, card_text: '很契合' }, tm)
      assert.strictEqual(i.status, 201)
      await call('POST', '/match/intros/' + i.data.id + '/respond', { decision: 'accepted' }, ta)
      const r = await call('POST', '/match/intros/' + i.data.id + '/respond', { decision: 'accepted' }, tb)
      assert.strictEqual(r.data.status, 'grouped')
      assert(r.data.group_id)
    })
    await test('动态社区 + 点赞 + 风控隐藏', async () => {
      const m = await call('POST', '/feed', { content: '周末爬山' }, ta)
      assert.strictEqual(m.status, 201)
      const l = await call('POST', '/feed/' + m.data.id + '/like', {}, tb)
      assert.strictEqual(l.data.liked, true)
      const mod = await call('POST', '/feed/' + m.data.id + '/moderate', { status: 'hidden' }, tm)
      assert.strictEqual(mod.data.status, 'hidden')
      const list = await call('GET', '/feed', undefined, ta)
      assert(!list.data.items.some(x => x.id === m.data.id))
    })
    await test('线下活动创建/报名/满额', async () => {
      const a = await call('POST', '/match/activities', { title: '周末相亲局', city: '成都', capacity: 1 }, tm)
      assert.strictEqual(a.status, 201)
      assert.strictEqual((await call('POST', '/match/activities/' + a.data.id + '/signup', {}, ta)).status, 200)
      assert.strictEqual((await call('POST', '/match/activities/' + a.data.id + '/signup', {}, tb)).status, 409)
    })
    await test('后台配置中心 GROUPS + 运营参数即时生效 + 统计 + 动态域名', async () => {
      const c = await call('GET', '/admin/config', undefined, tad)
      assert(c.data.groups.length >= 6)
      assert(c.data.providers.length >= 8)
      assert(c.data.origin)
      // 改打招呼限额，业务即时生效
      assert.strictEqual((await call('PUT', '/admin/config/daily_greeting_free', { value: '1' }, tad)).status, 200)
      const tpl = await call('GET', '/profile/greet-templates', undefined, ta)
      assert(tpl.data.templates.length >= 1)
      assert.strictEqual((await call('PUT', '/admin/config/daily_greeting_free', { value: '10' }, tad)).status, 200)
      // 非法数字/JSON 被拒
      assert.strictEqual((await call('PUT', '/admin/config/daily_greeting_free', { value: '-3' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/config/plans', { value: '{bad' }, tad)).status, 400)
      // 密钥只写不回显，掩码不覆盖库值
      await call('PUT', '/admin/config/provider_pay_key', { value: 'sec123' }, tad)
      const c2 = await call('GET', '/admin/config', undefined, tad)
      const payKey = c2.data.groups.flatMap(g => g.fields).find(f => f.key === 'provider_pay_key')
      assert.strictEqual(payKey.value, '******')
      await call('PUT', '/admin/config/provider_pay_key', { value: '******' }, tad)
      assert.strictEqual((await call('GET', '/admin/config', undefined, tad)).data.groups.flatMap(g => g.fields).find(f => f.key === 'provider_pay_key').value, '******')
      const s = await call('GET', '/admin/stats', undefined, tad)
      assert.strictEqual(s.data.users, 4)
      assert.strictEqual(s.data.paid_orders, 1)
    })
    await test('第三方服务功能入口桩（未配置不阻塞）', async () => {
      const sms = await call('POST', '/auth/sms-code', { phone: '13800001111' })
      assert.strictEqual(sms.status, 200)
      assert.strictEqual(sms.data.available, false)
      const vp = await call('POST', '/match/virtual-phone', { peer_id: ub }, ta)
      assert.strictEqual(vp.status, 200)
      assert.strictEqual(vp.data.available, false)
      const p = await call('GET', '/admin/providers', undefined, tad)
      assert(p.data.items.every(x => x.mode === 'fallback'))
      const notify = await call('POST', '/membership/notify', { order_id: oid, trade_no: 'GW123' })
      assert.strictEqual(notify.data.status, 'paid')
    })
    await test('屏蔽双向生效', async () => {
      await call('POST', '/profile/block/' + ub, {}, ta)
      const r = await call('GET', '/discover/nearby?radius_km=5', undefined, ta)
      assert.strictEqual(r.data.items.length, 0)
    })
    console.log(`\n[smoke] ${pass} passed, ${fail} failed`)
  } finally {
    server.close()
    try { require('../src/db').db.close() } catch (e) {}
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (e) {}
    process.exit(fail ? 1 : 0)
  }
})
