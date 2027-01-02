'use strict'
// 隔离实例全链路冒烟：临时 DATA_DIR，绝不污染默认库
const os = require('os')
const path = require('path')
const fs = require('fs')
const assert = require('assert')

// 隔离临时目录可由 SMOKE_TMPDIR 指定（例如受限沙箱下指向工程内临时目录）
const tmpBase = process.env.SMOKE_TMPDIR || os.tmpdir()
fs.mkdirSync(tmpBase, { recursive: true })
const tmp = fs.mkdtempSync(path.join(tmpBase, 'mm-smoke-'))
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
  function assertNoContact(obj, label) {
    const s = JSON.stringify(obj)
    for (const bad of ['"phone"', '13800001111', '13800002222', '13800003333', '"wx_openid"', '"id_no"']) {
      assert(!s.includes(bad), `${label} 泄漏联系/敏感字段 ${bad}`)
    }
  }
  // 直接约见状态机用例的前置准备：写入已达约见档位的礼物打赏流水（不涉及约见预扣）
  const { run: dbRun } = require('../src/db')
  let seedSeq = 0
  function grantDateEligibility(fromUserId, toUserId, credits = 60) {
    dbRun(`INSERT INTO gift_sends(id,from_user,to_user,gift_code,gift_name,credits,platform_fee_credits,net_credits,note,reached_level,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      ['gf_seed_' + (++seedSeq), fromUserId, toUserId, 'book', '一本好书', credits, 0, credits, '', 2, new Date().toISOString()])
  }
  async function test(name, fn) {
    const t0 = Date.now()
    try { await fn(); pass++; const ms = Date.now() - t0; console.log('  ✓ ' + name + (ms > 5000 ? ' (' + (ms / 1000).toFixed(1) + 's)' : '')) }
    catch (e) { fail++; console.error('  ✗ ' + name + ' => ' + e.message + '\n' + (e.stack || '').split('\n').slice(1, 8).join('\n')) }
  }
  const W = [7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2], C = '10X98765432'
  function idCard(prefix17) {
    let sum = 0
    for (let i = 0; i < 17; i++) sum += Number(prefix17[i]) * W[i]
    return prefix17 + C[sum % 11]
  }
  // 认证材料必须是真实上传图片（禁止外链/图片地址），统一生成棋盘格测试图上传
  let materialDataUrl = null
  async function uploadMaterial(token) {
    if (!materialDataUrl) {
      const sharp = require('sharp')
      const raw = Buffer.alloc(400 * 400 * 3)
      for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) {
        const v = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 220 : 40
        const i = (y * 400 + x) * 3
        raw[i] = v; raw[i + 1] = v; raw[i + 2] = v
      }
      const png = await sharp(raw, { raw: { width: 400, height: 400, channels: 3 } }).png().toBuffer()
      materialDataUrl = 'data:image/png;base64,' + png.toString('base64')
    }
    const up = await call('POST', '/upload', { dataUrl: materialDataUrl }, token)
    assert.strictEqual(up.status, 201, JSON.stringify(up.data))
    return up.data.url
  }
  let credentialInstitutionId = '', orgToken = '', bindSeq = 0
  async function bindCertificate(token) {
    const issued = await call('POST', '/org/certificates', { count: 1, student_name: '红娘学员' + (++bindSeq) }, orgToken)
    assert.strictEqual(issued.status, 201, 'issue certificate: ' + JSON.stringify(issued.data))
    const v = await call('POST', '/auth/credentials/verify', { code: issued.data.items[0].code }, token)
    assert.strictEqual(v.status, 200, 'verify certificate: ' + JSON.stringify(v.data))
  }
  try {
    console.log('[smoke] DATA_DIR=' + tmp)
    await test('健康检查 + 动态域名 + 匿名邀请码永不 401', async () => {
      const r = await call('GET', '/health')
      assert.strictEqual(r.status, 200); assert(r.data.origin)
      const c = await call('GET', '/auth/invite-code')
      assert.strictEqual(c.status, 200); assert.strictEqual(c.data.code, '')
    })
    let A, B, C, M1, M2, AD
    await test('注册必须归属红娘（邀请码必填 + 有效性校验）', async () => {
      const noAgent = await call('POST', '/auth/register', { phone: '13800001111', password: 'pass123456' })
      assert.strictEqual(noAgent.status, 400)
      const badAgent = await call('POST', '/auth/register', { phone: '13800001111', password: 'pass123456', agent_code: 'BAD' })
      assert.strictEqual(badAgent.status, 400)
    })
    await test('注册 A/B/C 分别归属红娘 M1/M2/M1 + 管理员登录', async () => {
      M1 = await call('POST', '/auth/login', { phone: '13900000000', password: 'matchmaker123' })
      M2 = await call('POST', '/auth/login', { phone: '13900000001', password: 'matchmaker123' })
      AD = await call('POST', '/auth/login', { phone: '13800000000', password: 'admin123456' })
      A = await call('POST', '/auth/register', { phone: '13800001111', password: 'pass123456', nickname: '小梅', agent_code: ' m0000024 ' })
      B = await call('POST', '/auth/register', { phone: '13800002222', password: 'pass123456', nickname: '小李', agent_code: 'M0000036' })
      C = await call('POST', '/auth/register', { phone: '13800003333', password: 'pass123456', nickname: '小张', agent_code: 'M0000024' })
      for (const r of [M1, M2, AD, A, B, C]) assert.strictEqual(r.status, 200)
      assert.strictEqual(A.data.user.role, 'seeker'); assert.strictEqual(M1.data.user.role, 'matchmaker')
      assert.strictEqual(AD.data.user.is_admin, true); assert.strictEqual(M1.data.user.is_admin, false)
      assert.strictEqual(A.data.user.agent_matchmaker_id, M1.data.user.id)
      assert.strictEqual(B.data.user.agent_matchmaker_id, M2.data.user.id)
    })
    await test('红娘码简码结构：升序序号+校验位+实时查询+相亲者码隔离', async () => {
      const commissions = require('../src/services/commissions')
      const hit = await call('GET', '/auth/matchmaker-by-code?code=M0000024')
      assert.strictEqual(hit.status, 200); assert.strictEqual(hit.data.matchmaker.nickname, '红娘·林老师')
      assert.strictEqual((await call('GET', '/auth/matchmaker-by-code?code=%20m0000024%20')).status, 200)
      assert.strictEqual((await call('GET', '/auth/matchmaker-by-code?code=M0000025')).status, 404)
      const c1 = commissions.genInviteCode(), c2 = commissions.genInviteCode()
      assert(/^M\d{7}$/.test(c1) && /^M\d{7}$/.test(c2), '红娘码应为 M + 6 位升序 + 1 位校验')
      assert.strictEqual(c1.slice(-1), commissions.inviteCheckDigit(c1.slice(1, -1)))
      assert.strictEqual(Number(c2.slice(1, -1)), Number(c1.slice(1, -1)) + 1, '红娘码序号应严格升序')
      assert(/^S\d{7}$/.test(A.data.user.invite_code), '相亲者邀请码用独立 S 序号，不消耗红娘码')
    })
    const ta = A.data.token, tb = B.data.token, tc = C.data.token
    const tm1 = M1.data.token, tm2 = M2.data.token, tad = AD.data.token
    const ua = A.data.user.id, ub = B.data.user.id, uc = C.data.user.id
    await test('资料编辑 + 本地审核拦截联系方式外泄 + 本地审核日志', async () => {
      const leak = await call('PUT', '/profile/mine', { about: '联系我 13800001111' }, ta)
      assert.strictEqual(leak.status, 400)
      const bad = await call('PUT', '/profile/mine', { about: '加微信私聊 wx:abc12345' }, ta)
      assert.strictEqual(bad.status, 400)
      const ok = await call('PUT', '/profile/mine', {
        gender: 2, birth_year: 1995, height: 165, city: '成都', district: '高新',
        education: '本科', occupation: '教师', occupation_type: '教师', income: '1万-2万',
        marital: '未婚', house: '有房', about: '热爱读书与旅行', marriage_view: '三观契合',
        tags: ['读书'], photos: ['https://x/a.jpg']
      }, ta)
      assert.strictEqual(ok.status, 200)
      assertNoContact(ok.data, '我的资料')
      await call('PUT', '/profile/mine', {
        gender: 1, birth_year: 1992, height: 175, city: '成都', education: '本科',
        occupation: '软件工程师', income: '1万-2万', about: 'IT 从业者'
      }, tb)
      await call('PUT', '/profile/mine', { gender: 1, birth_year: 1993, city: '成都', about: '本地工作' }, tc)
      const logs = await call('GET', '/profile/mine', undefined, ta)
      assert(logs.data.audit_logs.length >= 3)
    })
    await test('本地审核：身份证校验位/性别一致性自动判 + 正确证件自动通过授勋章', async () => {
      const badId = await call('POST', '/profile/verifications', { type: 'realname', real_name: '张梅', id_no: '510100199501010029' }, ta)
      assert.strictEqual(badId.status, 400, '无认证材料必须拒绝')
      const badId2 = await call('POST', '/profile/verifications', {
        type: 'realname', real_name: '张梅', id_no: '510100199501010029', material_url: await uploadMaterial(ta)
      }, ta)
      assert.strictEqual(badId2.status, 201); assert.strictEqual(badId2.data.status, 'rejected')
      const good = await call('POST', '/profile/verifications', {
        type: 'realname', real_name: '张梅', id_no: idCard('51010019950101002'), material_url: await uploadMaterial(ta)
      }, ta)
      assert.strictEqual(good.status, 201); assert.strictEqual(good.data.status, 'approved')
      const prof = await call('GET', '/profile/mine', undefined, ta)
      assert(prof.data.profile.badges.some(b => b.type === 'realname'))
      assertNoContact(good.data, '认证结果')
    })
    await test('动态本地审核：联系方式外泄与敏感词拦截', async () => {
      const bad = await call('POST', '/feed', { content: '加微信聊 13800001111' }, ta)
      assert.strictEqual(bad.status, 400)
      const block = await call('POST', '/feed', { content: '这里有婚托' }, ta)
      assert.strictEqual(block.status, 400)
      const ok = await call('POST', '/feed', { content: '周末爬山，记录生活' }, ta)
      assert.strictEqual(ok.status, 201)
      // 动态图片审核：非法外链拒绝、上传图规格校验通过、后台动态复核可下架/恢复
      const badImg = await call('POST', '/feed', { content: '图片动态', images: ['https://x/not-allowed.jpg'] }, ta)
      assert.strictEqual(badImg.status, 400)
      assert.strictEqual((badImg.data.error || '').includes('无效'), true)
      const goodImg = await uploadMaterial(ta)
      const withImg = await call('POST', '/feed', { content: '上传图片动态', images: [goodImg] }, ta)
      assert.strictEqual(withImg.status, 201, JSON.stringify(withImg.data))
      assert.strictEqual(withImg.data.review_status, 'published')
      const adminMoments = await call('GET', '/admin/moments', undefined, tad)
      assert(adminMoments.data.items.some(m => m.id === withImg.data.id))
      assert.strictEqual((await call('POST', '/admin/moments/' + withImg.data.id + '/moderate', { status: 'hidden' }, tad)).data.status, 'hidden')
      assert.strictEqual((await call('POST', '/admin/moments/' + withImg.data.id + '/moderate', { status: 'published' }, tad)).data.status, 'published')
    })
    await test('查看资料闸门：未订阅仅基础摘要+模糊照片、无权解锁、中意被拦', async () => {
      const v = await call('GET', '/profile/' + ub, undefined, ta)
      assert.strictEqual(v.status, 200); assert.strictEqual(v.data.locked, true)
      assert.strictEqual(v.data.vip_active, false)
      assert(v.data.brief); assert.strictEqual(v.data.profile, undefined)
      assert(!JSON.stringify(v.data).includes('https://x/a.jpg')) // 原图 URL 绝不下发
      assertNoContact(v.data, '未解锁资料')
      const noVip = await call('POST', '/access/unlock', { target_id: ub }, ta)
      assert.strictEqual(noVip.status, 403); assert.strictEqual(noVip.data.code, 'MEMBERSHIP_REQUIRED')
      const it = await call('POST', '/access/interests', { to_user: ub }, ta)
      assert.strictEqual(it.status, 403); assert.strictEqual(it.data.code, 'VIEW_LOCKED')
    })
    let rechargeOrder
    await test('充值获得礼遇值 + 订阅后按次扣费查看 + 幂等 + 归属红娘分佣 + 无联系信息', async () => {
      const o = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, ta)
      assert.strictEqual(o.status, 201); assert.strictEqual(o.data.order_type, 'credit_recharge')
      assert.strictEqual(o.data.credits, 100); rechargeOrder = o.data
      assert.strictEqual((await call('POST', '/membership/orders/' + o.data.id + '/pay', {}, ta)).data.status, 'paid')
      const cr = await call('GET', '/membership/credits', undefined, ta)
      assert.strictEqual(cr.data.balance, 100)
      assert(cr.data.items.some(l => l.delta === 100 && l.reason.includes('充值')))
      // 有礼遇值但未订阅仍不可解锁
      assert.strictEqual((await call('POST', '/access/unlock', { target_id: ub }, ta)).data.code, 'MEMBERSHIP_REQUIRED')
      const sub = await call('POST', '/membership/orders', { plan_code: 'month' }, ta)
      assert.strictEqual((await call('POST', '/membership/orders/' + sub.data.id + '/pay', {}, ta)).data.status, 'paid')
      assert.strictEqual((await call('GET', '/membership/credits', undefined, ta)).data.balance, 200) // 充值 100 + VIP 赠送 100
      const v0 = await call('GET', '/profile/' + ub, undefined, ta)
      assert.strictEqual(v0.data.vip_active, true); assert.strictEqual(v0.data.view_cost, 20)
      const u = await call('POST', '/access/unlock', { target_id: ub }, ta)
      assert.strictEqual(u.status, 200); assert.strictEqual(u.data.cost, 20); assert.strictEqual(u.data.balance, 180)
      const again = await call('POST', '/access/unlock', { target_id: ub }, ta)
      assert.strictEqual(again.data.already, true); assert.strictEqual(again.data.balance, 180)
      const v = await call('GET', '/profile/' + ub, undefined, ta)
      assert.strictEqual(v.data.locked, false)
      assert.strictEqual(v.data.profile.occupation, '软件工程师')
      assertNoContact(v.data, '已解锁资料')
      const dist = await call('GET', '/auth/distribution', undefined, tm1)
      assert(dist.data.total_cents > 0)
    })
    await test('中意 + 双红娘面约见（M1/M2 各自确认后生效）', async () => {
      const it = await call('POST', '/access/interests', { to_user: ub }, ta)
      assert.strictEqual(it.status, 201)
      assert.strictEqual(it.data.matchmaker_a, M1.data.user.id)
      assert.strictEqual(it.data.matchmaker_b, M2.data.user.id)
      const ar = await call('POST', '/match/workbench/arrangements', { interest_id: it.data.id }, tm1)
      assert.strictEqual(ar.status, 201)
      assert.strictEqual(ar.data.status, 'pending')
      assert.strictEqual(ar.data.two_matchmakers, true)
      assert.strictEqual(ar.data.ma_status, 'confirmed')
      assert.strictEqual(ar.data.mb_status, 'pending')
      const c2 = await call('POST', '/match/workbench/arrangements/' + ar.data.id + '/confirm', { decision: 'confirmed' }, tm2)
      assert.strictEqual(c2.data.status, 'confirmed')
      const sch = await call('POST', '/match/workbench/arrangements/' + ar.data.id + '/schedule',
        { meeting_at: '2026-12-28 14:00', meeting_place: '成都太古里' }, tm1)
      assert.strictEqual(sch.data.status, 'scheduled')
      const fin = await call('POST', '/match/workbench/arrangements/' + ar.data.id + '/finish', { feedback: '双方印象不错' }, tm2)
      assert.strictEqual(fin.data.status, 'met')
      const crm = await call('GET', '/match/workbench/crm', undefined, tm1)
      assert(crm.data.items.some(x => x.user_id === ua && x.stage === 'met'))
    })
    await test('同一红娘下双相亲者约见（单红娘一次确认即生效）', async () => {
      const co = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, tc)
      await call('POST', '/membership/orders/' + co.data.id + '/pay', {}, tc)
      const cs = await call('POST', '/membership/orders', { plan_code: 'month' }, tc)
      await call('POST', '/membership/orders/' + cs.data.id + '/pay', {}, tc)
      const u = await call('POST', '/access/unlock', { target_id: ua }, tc)
      assert.strictEqual(u.status, 200); assert.strictEqual(u.data.balance, 180)
      const it = await call('POST', '/access/interests', { to_user: ua }, tc)
      assert.strictEqual(it.data.matchmaker_a, M1.data.user.id)
      assert.strictEqual(it.data.matchmaker_b, M1.data.user.id)
      const ar = await call('POST', '/match/workbench/arrangements', { interest_id: it.data.id }, tm1)
      assert.strictEqual(ar.data.status, 'confirmed')
      assert.strictEqual(ar.data.two_matchmakers, false)
    })
    await test('礼物打赏：项目目录/前置订阅与解锁/即时结算/累计递进解锁深度档案与约见资格', async () => {
      const cat = await call('GET', '/gifts/catalog')
      assert.strictEqual(cat.status, 200); assert.strictEqual(cat.data.enabled, true)
      assert.strictEqual(cat.data.commission_rate, 0.1)
      assert.strictEqual(cat.data.items.length, 5); assert.strictEqual(cat.data.levels.length, 3)
      assert(cat.data.levels[0].unlocks.includes('deep_profile'))
      assert(cat.data.levels.some(l => l.unlocks.includes('date_request')))
      // 深度档案与约见资格在累计礼物前均不开放
      const v0 = await call('GET', '/profile/' + ub, undefined, ta)
      assert.strictEqual(v0.data.locked, false)
      assert.strictEqual(v0.data.deep_profile, null)
      assert.strictEqual(v0.data.can_request_date, false)
      assert(v0.data.profile.most_highlight === undefined)
      assertNoContact(v0.data, '基础解锁资料')
      // 无订阅 / 未解锁查看均不可赠送
      const noVip = await call('POST', '/gifts/send', { to_user: ua, gift_code: 'rose' }, tb)
      assert.strictEqual(noVip.status, 403); assert.strictEqual(noVip.data.code, 'MEMBERSHIP_REQUIRED')
      const noUnlock = await call('POST', '/gifts/send', { to_user: uc, gift_code: 'rose' }, ta)
      assert.strictEqual(noUnlock.status, 403); assert.strictEqual(noUnlock.data.code, 'VIEW_LOCKED')
      assert.strictEqual((await call('POST', '/gifts/send', { to_user: ub, gift_code: 'not_exist' }, ta)).status, 400)
      const aBefore = (await call('GET', '/membership/credits', undefined, ta)).data.balance
      const bBefore = (await call('GET', '/membership/credits', undefined, tb)).data.balance
      // rose 10：即时结算不可退，开放 L1 深度档案
      const g1 = await call('POST', '/gifts/send', { to_user: ub, gift_code: 'rose', note: '认识你很高兴' }, ta)
      assert.strictEqual(g1.status, 201); assert.strictEqual(g1.data.send.gift_code, 'rose')
      assert.strictEqual(g1.data.send.credits, 10); assert.strictEqual(g1.data.send.platform_fee_credits, 1)
      assert.strictEqual(g1.data.send.net_credits, 9)
      assert.strictEqual(g1.data.progress.current_level, 1)
      assert(g1.data.progress.privileges.includes('deep_profile'))
      assert.strictEqual(g1.data.level_up.level, 1)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, ta)).data.balance, aBefore - 10)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, tb)).data.balance, bBefore + 9)
      const v1 = await call('GET', '/profile/' + ub, undefined, ta)
      assert.strictEqual('values_tags' in v1.data.deep_profile, true)
      assert.strictEqual(v1.data.can_request_date, false)
      assertNoContact(v1.data, '深度档案开放后资料')
      assert.strictEqual((await call('POST', '/access/direct-dates', { to_user: ub }, ta)).data.code, 'DATE_LOCKED')
      // coffee 20 → 累计 30，不跨档；book 50 → 累计 80，跨 L2 解锁约见资格
      assert.strictEqual((await call('POST', '/gifts/send', { to_user: ub, gift_code: 'coffee' }, ta)).data.level_up, null)
      const g3 = await call('POST', '/gifts/send', { to_user: ub, gift_code: 'book' }, ta)
      assert.strictEqual(g3.status, 201); assert.strictEqual(g3.data.progress.total_credits, 80)
      assert.strictEqual(g3.data.progress.current_level, 2)
      assert(g3.data.progress.privileges.includes('date_request'))
      assert.strictEqual(g3.data.level_up.level, 2)
      const hist = await call('GET', '/gifts/history?box=outgoing', undefined, ta)
      assert.strictEqual(hist.data.items.length, 3); assertNoContact(hist.data, '礼物送出记录')
      const rec = await call('GET', '/gifts/received', undefined, tb)
      assert.strictEqual(rec.data.gross_credits, 80); assert.strictEqual(rec.data.net_credits, 72)
      assert.strictEqual(rec.data.platform_fee_credits, 8)
      const prog = await call('GET', '/gifts/progress/' + ub, undefined, ta)
      assert.strictEqual(prog.data.progress.total_credits, 80)
      assert.strictEqual((await call('GET', '/gifts/catalog')).data.items[0].code, 'rose')
      // 凭累计礼物解锁约见资格发起直接约见，无需预扣赠礼，拒绝不退还已结算礼物
      const d = await call('POST', '/access/direct-dates', { to_user: ub, note: '周末有空吗' }, ta)
      assert.strictEqual(d.status, 201); assert.strictEqual(d.data.gift_credits, 0)
      assert.strictEqual(d.data.status, 'pending')
      const balanceAfterGifts = (await call('GET', '/membership/credits', undefined, ta)).data.balance
      assert.strictEqual(balanceAfterGifts, aBefore - 80)
      assert.strictEqual((await call('POST', '/access/direct-dates', { to_user: ub }, ta)).status, 409)
      // 被约方可免费查看约方完整资料（不含联系信息）
      const pp = await call('GET', '/access/direct-dates/' + d.data.id + '/peer-profile', undefined, tb)
      assert.strictEqual(pp.status, 200)
      assert.strictEqual(pp.data.profile.occupation, '教师')
      assertNoContact(pp.data, '约方资料')
      const vp = await call('GET', '/profile/' + ua, undefined, tb)
      assert.strictEqual(vp.data.locked, false)
      assertNoContact(vp.data, '被约方查看约方资料')
      const box = await call('GET', '/access/direct-dates?box=incoming', undefined, tb)
      assert.strictEqual(box.data.items.length, 1)
      assert.strictEqual(box.data.catalog.length, 5)
      assert.strictEqual(box.data.tiers, undefined)
      // 拒绝约见申请，礼物打赏维持已结算不退还
      const dec = await call('POST', '/access/direct-dates/' + d.data.id + '/respond', { decision: 'declined' }, tb)
      assert.strictEqual(dec.data.status, 'declined'); assert.strictEqual(dec.data.refunded, 0)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, ta)).data.balance, balanceAfterGifts)
      assert.strictEqual((await call('POST', '/access/direct-dates/' + d.data.id + '/respond', { decision: 'accepted' }, tb)).status, 409)
      // 再次发起并由被约方同意 → 锁约，约方确认完成后不重复结算礼物
      const bBalanceAfterGifts = (await call('GET', '/membership/credits', undefined, tb)).data.balance
      const d2 = await call('POST', '/access/direct-dates', { to_user: ub }, ta)
      assert.strictEqual(d2.status, 201)
      const acc = await call('POST', '/access/direct-dates/' + d2.data.id + '/respond',
        { decision: 'accepted', meeting_at: '2026-12-30 15:00', meeting_place: '成都太古里' }, tb)
      assert.strictEqual(acc.data.status, 'locked')
      assert(acc.data.locked_at && acc.data.complete_due_at)
      const lockedView = await call('GET', '/profile/' + ua, undefined, tb)
      assert.strictEqual(lockedView.data.locked, false)
      assertNoContact(lockedView.data, '锁约期被约方查看约方资料')
      assert.strictEqual((await call('POST', '/access/direct-dates/' + d2.data.id + '/schedule',
        { meeting_at: '2026-12-31 15:00', meeting_place: '春熙路' }, ta)).data.meeting_place, '春熙路')
      assert.strictEqual((await call('POST', '/access/direct-dates/' + d2.data.id + '/complete', {}, tb)).status, 404)
      const done = await call('POST', '/access/direct-dates/' + d2.data.id + '/complete', {}, ta)
      assert.strictEqual(done.data.status, 'completed')
      assert.strictEqual(done.data.complete_source, 'manual')
      assert.strictEqual(done.data.settled_credits, 0)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, tb)).data.balance, bBalanceAfterGifts)
      assert.strictEqual((await call('POST', '/access/direct-dates/' + d2.data.id + '/complete', {}, ta)).status, 409)
      // 未累计礼物到约见档位者不可发起约见
      assert.strictEqual((await call('POST', '/access/direct-dates', { to_user: ub }, tc)).status, 403)
    })
    await test('邀请相亲者名单 + 注册/资料/实名/付费/中意/面约进度跟踪', async () => {
      const r = await call('GET', '/match/workbench/invitees', undefined, tm1)
      assert.strictEqual(r.status, 200)
      assert(r.data.stats.total >= 2)
      const a = r.data.items.find(x => x.user_id === ua)
      const c = r.data.items.find(x => x.user_id === uc)
      assert(a && c)
      assert.strictEqual(a.progress, 'met')
      assert.strictEqual(a.steps.verified, true)
      assert.strictEqual(a.steps.paid, true)
      assert.strictEqual(c.progress, 'arranged')
      assert(!r.data.items.some(x => x.user_id === ub))
      const onlyMet = await call('GET', '/match/workbench/invitees?stage=met', undefined, tm1)
      assert.strictEqual(onlyMet.data.total, 1)
      assert.strictEqual(onlyMet.data.items[0].user_id, ua)
      const onlyPaid = await call('GET', '/match/workbench/invitees?stage=paid', undefined, tm1)
      assert.strictEqual(onlyPaid.data.total, 0)
      const kw = await call('GET', '/match/workbench/invitees?keyword=' + encodeURIComponent('小张'), undefined, tm1)
      assert.strictEqual(kw.data.items.length, 1)
      assert.strictEqual(kw.data.items[0].user_id, uc)
    })
    await test('红娘佣金提现：余额预占 + 最低额 + 后台审核打款幂等 + 账号脱敏', async () => {
      assert.strictEqual((await call('PUT', '/admin/config/withdraw_min_cents', { value: '300' }, tad)).status, 200)
      const before = await call('GET', '/match/workbench/withdrawals', undefined, tm1)
      assert(before.data.available_cents >= 300, JSON.stringify(before.data))
      const low = await call('POST', '/match/workbench/withdrawals',
        { amount_cents: 100, channel: 'wechat', account: 'wx_m1_8888', real_name: '林老师' }, tm1)
      assert.strictEqual(low.status, 400)
      const amt = before.data.available_cents
      const w = await call('POST', '/match/workbench/withdrawals',
        { amount_cents: amt, channel: 'wechat', account: 'wx_m1_8888', real_name: '林老师' }, tm1)
      assert.strictEqual(w.status, 201)
      assert.strictEqual(w.data.status, 'pending')
      const defaultFee = Math.floor(amt * 0.01)
      assert.strictEqual(w.data.fee_cents, defaultFee)
      assert.strictEqual(w.data.actual_cents, amt - defaultFee)
      assert((await call('GET', '/admin/platform-fees?kind=withdraw_fee', undefined, tad)).data.items.some(x => x.ref_id === w.data.id && x.amount === defaultFee))
      assert(!w.data.account.includes('wx_m1_8888') && w.data.account.includes('****'))
      const dup = await call('POST', '/match/workbench/withdrawals',
        { amount_cents: amt, channel: 'wechat', account: 'wx_m1_8888', real_name: '林老师' }, tm1)
      assert.strictEqual(dup.status, 400)
      const adminList = await call('GET', '/admin/withdrawals', undefined, tad)
      const aw = adminList.data.items.find(x => x.id === w.data.id)
      assert(aw && aw.account === 'wx_m1_8888')
      const ap = await call('POST', '/admin/withdrawals/' + w.data.id + '/review', { decision: 'approved' }, tad)
      assert.strictEqual(ap.data.status, 'approved')
      const paid = await call('POST', '/admin/withdrawals/' + w.data.id + '/pay', { trade_no: 'WD1' }, tad)
      assert.strictEqual(paid.data.status, 'paid')
      assert.strictEqual((await call('POST', '/admin/withdrawals/' + w.data.id + '/pay', { trade_no: 'WD1' }, tad)).data.status, 'paid')
      const after = await call('GET', '/match/workbench/withdrawals', undefined, tm1)
      assert.strictEqual(after.data.available_cents, 0)
      assert.strictEqual(after.data.paid_cents, amt)
    })
    await test('结业编号机构入口：独立登录、日/周/月配额、编号唯一不可复用、自动准入', async () => {
      const inst = await call('POST', '/admin/credentials/institutions', { name: '示例婚恋培训学院', prefix: 'PX', website: 'https://example.org' }, tad)
      assert.strictEqual(inst.status, 201)
      credentialInstitutionId = inst.data.id
      const admin = await call('POST', '/admin/credentials/admins', {
        institution_id: credentialInstitutionId, phone: '13700008888', password: 'org123456', name: '教务处'
      }, tad)
      assert.strictEqual(admin.status, 201)
      const login = await call('POST', '/org/login', { phone: '13700008888', password: 'org123456' })
      assert.strictEqual(login.status, 200)
      orgToken = login.data.token
      // 令牌命名空间隔离：机构令牌不能碰用户/后台接口，用户令牌不能碰机构接口
      assert.strictEqual((await call('GET', '/auth/me', undefined, orgToken)).status, 401)
      assert.strictEqual((await call('GET', '/admin/stats', undefined, orgToken)).status, 401)
      assert.strictEqual((await call('GET', '/org/me', undefined, tad)).status, 401)
      // 按日上限 2 配额拦截
      assert.strictEqual((await call('PUT', '/admin/config/certificate_quota_period', { value: 'day' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/certificate_quota_limit', { value: '2' }, tad)).status, 200)
      const q0 = await call('GET', '/org/quota', undefined, orgToken)
      assert.strictEqual(q0.data.period, 'day'); assert.strictEqual(q0.data.limit, 2)
      const issue1 = await call('POST', '/org/certificates', { count: 2, student_name: '学员A' }, orgToken)
      assert.strictEqual(issue1.status, 201); assert.strictEqual(issue1.data.items.length, 2)
      assert(/^PX\d{7}$/.test(issue1.data.items[0].code))
      assert.strictEqual((await call('GET', '/org/quota', undefined, orgToken)).data.remaining, 0)
      assert.strictEqual((await call('POST', '/org/certificates', { count: 1 }, orgToken)).status, 409)
      assert.strictEqual((await call('PUT', '/admin/config/certificate_quota_limit', { value: '100' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/certificate_quota_period', { value: 'month' }, tad)).status, 200)
      const c1 = issue1.data.items[0].code, c2 = issue1.data.items[1].code
      assert.strictEqual((await call('GET', '/auth/credentials/lookup?code=' + c1)).data.valid, true)
      const cdk0 = await call('POST', '/admin/cdks', { count: 1, batch: '闸门' }, tad)
      assert.strictEqual((await call('POST', '/auth/become-matchmaker/cdk', { code: cdk0.data.codes[0] }, ta)).status, 403)
      assert.strictEqual((await call('POST', '/auth/become-matchmaker/pay', {}, tb)).status, 403)
      assert.strictEqual((await call('POST', '/auth/credentials/verify', { code: 'PX9999999' }, ta)).status, 400)
      // 编号即凭证：核验通过自动准入，无需图片与人工审核
      const v1 = await call('POST', '/auth/credentials/verify', { code: c1 }, ta)
      assert.strictEqual(v1.status, 200); assert.strictEqual(v1.data.certificate_no, c1)
      assert((await call('GET', '/auth/credentials/mine', undefined, ta)).data.approved)
      assert.strictEqual((await call('POST', '/auth/credentials/verify', { code: c1 }, tb)).status, 400)
      assert.strictEqual((await call('GET', '/auth/credentials/lookup?code=' + c1)).data.valid, false)
      assert.strictEqual((await call('POST', '/org/certificates/' + issue1.data.items[1].id + '/revoke', {}, orgToken)).status, 200)
      assert.strictEqual((await call('POST', '/auth/credentials/verify', { code: c2 }, tb)).status, 400)
      const issue2 = await call('POST', '/org/certificates', { count: 1 }, orgToken)
      assert.strictEqual(issue2.status, 201)
      assert.strictEqual((await call('POST', '/auth/credentials/verify', { code: issue2.data.items[0].code }, tb)).status, 200)
      assert.strictEqual((await call('POST', '/auth/become-matchmaker/pay', {}, tb)).status, 201, '编号核验通过后应放行付费入驻')
      assert((await call('GET', '/admin/credentials/certificates?status=used', undefined, tad)).data.items.length >= 2)
      assert.strictEqual((await call('GET', '/org/certificates', undefined, orgToken)).data.quota.issued, 3)
    })
    await test('红娘注册：结业编号唯一准入 + 种子入驻费抵扣码 + 付费入驻 + 分销归因', async () => {
      const cdk = await call('POST', '/admin/cdks', { count: 2, batch: '冒烟批次' }, tad)
      assert.strictEqual(cdk.status, 201); assert.strictEqual(cdk.data.codes.length, 2)
      // 抵扣码仅平台后台发放；结业编号仍是唯一准入凭证
      const selfIssue = await call('POST', '/match/workbench/cdks', { count: 1 }, tm1)
      assert.strictEqual(selfIssue.status, 403); assert.strictEqual(selfIssue.data.code, 'SEED_CDK_ADMIN_ONLY')
      assert.strictEqual((await call('GET', '/membership/mine', undefined, ta)).data.seed_cdk_enabled, true)
      assert.strictEqual((await call('PUT', '/admin/config/seed_cdk_enabled', { value: '0' }, tad)).status, 200)
      const off = await call('POST', '/auth/become-matchmaker/cdk', { code: cdk.data.codes[0] }, ta)
      assert.strictEqual(off.status, 403); assert.strictEqual(off.data.code, 'SEED_CDK_DISABLED')
      assert.strictEqual((await call('PUT', '/admin/config/seed_cdk_enabled', { value: '1' }, tad)).status, 200)
      const dup = await call('POST', '/auth/become-matchmaker/cdk', { code: cdk.data.codes[0] }, tm1)
      assert.strictEqual(dup.status, 409)
      const ok = await call('POST', '/auth/become-matchmaker/cdk', { code: cdk.data.codes[0] }, ta)
      assert.strictEqual(ok.status, 200); assert.strictEqual(ok.data.role, 'matchmaker')
      assert(/^M\d{7}$/.test(ok.data.invite_code), '升级为红娘后分配全新简码')
      assert.strictEqual((await call('POST', '/auth/become-matchmaker/cdk', { code: cdk.data.codes[0] }, tb)).status, 409)
      const order = await call('POST', '/auth/become-matchmaker/pay', {}, tb)
      assert.strictEqual(order.status, 201); assert.strictEqual(order.data.order_type, 'matchmaker')
      const paid = await call('POST', '/membership/orders/' + order.data.id + '/pay', {}, tb)
      assert.strictEqual(paid.data.status, 'paid')
      const meB = await call('GET', '/auth/me', undefined, tb)
      assert.strictEqual(meB.data.user.role, 'matchmaker')
      const distM1 = await call('GET', '/auth/distribution', undefined, tm1)
      assert(distM1.data.subagents >= 1)
      const distM2 = await call('GET', '/auth/distribution', undefined, tm2)
      assert(distM2.data.subagents >= 1)
    })
    await test('会员订阅 + 佣金结算', async () => {
      const o = await call('POST', '/membership/orders', { plan_code: 'month' }, tc)
      const p = await call('POST', '/membership/orders/' + o.data.id + '/pay', {}, tc)
      assert.strictEqual(p.data.status, 'paid')
      const m = await call('GET', '/membership/mine', undefined, tc)
      assert.strictEqual(m.data.vip_level, 1)
      assert.strictEqual(m.data.credit_balance, 280) // 充值 100 + 首次订阅赠送 100 - 查看 20 + 续费赠送 100
      const cr = await call('GET', '/membership/credits', undefined, tc)
      assert(cr.data.items.some(l => l.delta === 100 && l.reason.includes('订阅')))
      // 订阅后查看另一位相亲者仍需消耗礼遇值
      const d = await call('POST', '/auth/register', { phone: '13800004444', password: 'pass123456', nickname: '小陈', agent_code: 'M0000024' })
      assert.strictEqual(d.status, 200)
      const u = await call('POST', '/access/unlock', { target_id: d.data.user.id }, tc)
      assert.strictEqual(u.status, 200); assert.strictEqual(u.data.cost, 20); assert.strictEqual(u.data.balance, 260)
      const dist = await call('GET', '/auth/distribution', undefined, tm1)
      assert(dist.data.items.some(x => x.kind === 'seeker_pay'))
    })
    await test('后台配置中心 GROUPS/即时生效/密钥掩码 + 本地审核日志 + 统计', async () => {
      const c = await call('GET', '/admin/config', undefined, tad)
      assert(c.data.groups.length >= 8)
      assert(c.data.providers.length >= 8)
      assert(c.data.origin)
      assert.strictEqual(c.data.groups.flatMap(g => g.fields).find(f => f.key === 'gift_tip_commission_rate').value, '0.1')
      const seedPlans = JSON.parse(c.data.groups.flatMap(g => g.fields).find(f => f.key === 'plans').value)
      assert.strictEqual(seedPlans.find(p => p.code === 'svip_month').name, 'SVIP 月卡')
      assert(!seedPlans.some(p => String(p.name).includes('红娘会员')))
      // 枚举/地域/城市参数一律由服务端下发下拉选项，杜绝手填记忆
      const fieldsOf = r => r.data.groups.flatMap(g => g.fields)
      const byKey = (r, k) => fieldsOf(r).find(f => f.key === k)
      const enumKeys = ['oss_provider', 'oss_region', 'map_provider', 'map_default_city', 'provider_sms_region',
        'provider_realname_provider', 'provider_ocr_provider', 'provider_education_provider', 'provider_pay_provider',
        'provider_sms_provider', 'provider_virtual_phone_provider', 'provider_content_audit_provider', 'provider_photo_ai_provider']
      for (const k of enumKeys) assert(Array.isArray(byKey(c, k).options) && byKey(c, k).options.length > 0, '缺少下拉选项 ' + k)
      for (const f of fieldsOf(c)) {
        for (const o of (f.options || [])) assert(/[\u4e00-\u9fa5]/.test(o.label), '下拉选项须中文标签：' + f.key + '=' + o.value)
      }
      assert(byKey(c, 'oss_provider').options.some(o => o.value === 'aliyun'))
      assert(byKey(c, 'map_default_city').options.some(o => o.value === '成都'))
      assert.strictEqual(byKey(c, 'oss_region').options.length, 1, '本地存储不需选地域')
      assert.strictEqual((await call('PUT', '/admin/config/oss_provider', { value: 'aliyun' }, tad)).status, 200)
      assert(byKey(await call('GET', '/admin/config', undefined, tad), 'oss_region').options.some(o => o.value === 'oss-cn-hangzhou'), '阿里云地域应随存储方式联动')
      assert.strictEqual((await call('PUT', '/admin/config/oss_provider', { value: 'local' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/credit_view_cost', { value: '30' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/credit_view_cost', { value: '-1' }, tad)).status, 400)
      await call('PUT', '/admin/config/provider_pay_key', { value: 'sec123' }, tad)
      const c2 = await call('GET', '/admin/config', undefined, tad)
      const keyField = c2.data.groups.flatMap(g => g.fields).find(f => f.key === 'provider_pay_key')
      assert.strictEqual(keyField.value, '******')
      const logs = await call('GET', '/admin/audit-logs', undefined, tad)
      assert(logs.data.items.length >= 3)
      const s = await call('GET', '/admin/stats', undefined, tad)
      assert.strictEqual(s.data.users, 7)
      assert(s.data.arrangements >= 2)
      // 动态看板：近 7 日趋势与待办直达口径
      assert.strictEqual(s.data.trend.length, 7)
      assert(s.data.trend.every(d => d.date && d.day && typeof d.users === 'number' && typeof d.new_subscribers === 'number'))
      assert.strictEqual(s.data.trend.reduce((a, d) => a + d.users, 0), 7, '近 7 日新增用户合计应等于总用户数')
      assert.strictEqual(s.data.trend.reduce((a, d) => a + d.new_subscribers, 0), s.data.new_subscribers, '近 7 日新增订阅者合计应等于总新增')
      assert.strictEqual(s.data.active_subscribers, 1, '正式订阅者只统计有效订阅中的相亲者（去重，排除充值与红娘入驻订单）')
      assert.strictEqual(s.data.paid_cents, s.data.service_cents + s.data.recharge_cents, '实收 = 服务成交 + 礼遇值充值')
      assert.strictEqual(s.data.trend.reduce((a, d) => a + d.paid_cents, 0), s.data.paid_cents, '近 7 日实收合计应等于总实收')
      assert(Array.isArray(s.data.todos))
      if (s.data.verifications_pending > 0) {
        assert.strictEqual(s.data.todos.find(t => t.key === 'verifications').count, s.data.verifications_pending)
      } else {
        assert(!s.data.todos.some(t => t.key === 'verifications'))
      }
      assert(s.data.withdrawals_pending >= 0 && s.data.disputes_open >= 0)
      assert(s.data.todos.every(t => t.count > 0 && t.tab))
      // 套餐代码为内部主键：运营表单不填 code，服务端自动生成且存量订单关联 code 不变
      const plansField = c2.data.groups.flatMap(g => g.fields).find(f => f.key === 'plans')
      const originalPlans = plansField.value
      const plansArr = JSON.parse(originalPlans)
      const added = await call('PUT', '/admin/config/plans', {
        value: JSON.stringify(plansArr.concat([{ name: '自动编码年卡', days: 365, amount_cents: 69900, level: 1 }]))
      }, tad)
      assert.strictEqual(added.status, 200)
      const after = JSON.parse((await call('GET', '/admin/config', undefined, tad)).data.groups.flatMap(g => g.fields).find(f => f.key === 'plans').value)
      assert.strictEqual(after.length, plansArr.length + 1)
      assert.strictEqual(after.find(p => p.name === 'VIP 月卡').code, 'month', '存量套餐代码不得变化')
      const auto = after.find(p => p.name === '自动编码年卡')
      assert(/^plan_[0-9a-f]{8}$/.test(auto.code), '新增套餐应自动生成唯一代码')
      assert.strictEqual(new Set(after.map(p => p.code)).size, after.length)
      assert.strictEqual((await call('PUT', '/admin/config/plans', { value: originalPlans }, tad)).status, 200)
    })
    await test('第三方服务桩不阻塞 + 支付回调幂等', async () => {
      const sms = await call('POST', '/auth/sms-code', { phone: '13800001111' })
      assert.strictEqual(sms.data.available, false)
      const vp = await call('POST', '/match/virtual-phone', { peer_id: ub }, tc)
      assert.strictEqual(vp.data.available, false)
      // 匿名支付回调必须拒绝；启用真实网关后带正确 HMAC 签名才可激活且幂等
      const anonNotify = await call('POST', '/membership/notify', { order_id: rechargeOrder.id, trade_no: 'GW1' })
      assert.strictEqual(anonNotify.status, 403)
      const settings = require('../src/services/settings')
      const crypto = require('crypto')
      const cfgSecret = require('../src/config')
      const http = require('http')
      let capturedNotify = ''
      const payGateway = http.createServer((req, res) => {
        let raw = ''
        req.on('data', c => { raw += c })
        req.on('end', () => {
          try { capturedNotify = JSON.parse(raw).notify_url || '' } catch (e) {}
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ pay_url: 'https://pay.example.test/checkout' }))
        })
      })
      await new Promise(r => payGateway.listen(0, '127.0.0.1', r))
      settings.set('provider_pay_enabled', '1')
      settings.set('provider_pay_url', 'http://127.0.0.1:' + payGateway.address().port)
      // 真实网关：连点复用同一 pending 单，pay 明确要求支付而非误报成功
      const fresh = await call('POST', '/auth/register', { phone: '13800007777', password: 'pass123456', nickname: '支付测试', agent_code: 'M0000024' })
      assert.strictEqual(fresh.status, 200)
      const o1 = await call('POST', '/membership/orders', { plan_code: 'month' }, fresh.data.token)
      const o2 = await call('POST', '/membership/orders', { plan_code: 'month' }, fresh.data.token)
      assert.strictEqual(o1.data.id, o2.data.id, '重复下单应复用 pending 订单')
      const payRes = await call('POST', '/membership/orders/' + o1.data.id + '/pay', {}, fresh.data.token)
      assert.strictEqual(payRes.data.payment_required, true)
      assert.strictEqual(payRes.data.status, 'pending')
      assert(capturedNotify.endsWith('/api/membership/notify'), '回调地址必须透出 notify 路径')
      const origin = require('../src/utils/origin')
      const dynUrl = origin.requestUrl({ headers: { host: 'card.example.com' } }, '/api/membership/notify')
      assert(dynUrl.includes('card.example.com/api/membership/notify') && !dynUrl.includes('localhost'), '公网域名须动态推导: ' + dynUrl)
      // 本机 Nginx/宝塔反代自动识别 HTTPS，公网直连伪造转发头绝不采信
      const loopProxy = origin.requestUrl({
        headers: { host: '127.0.0.1:3000', 'x-forwarded-host': 'mm.microeco.net', 'x-forwarded-proto': 'https' },
        socket: { remoteAddress: '127.0.0.1' }
      }, '/api/membership/notify')
      assert.strictEqual(loopProxy, 'https://mm.microeco.net/api/membership/notify')
      const spoof = origin.requestUrl({
        headers: { host: 'mm.microeco.net', 'x-forwarded-host': 'evil.example.com', 'x-forwarded-proto': 'https' },
        socket: { remoteAddress: '203.0.113.9' }
      }, '/api/membership/notify')
      assert(!spoof.includes('evil.example.com') && spoof.startsWith('http://mm.microeco.net'), '公网请求不得采信伪造转发头: ' + spoof)
      process.env.TRUST_PROXY = '1'
      try {
        const proxyUrl = require('../src/utils/origin').requestUrl({ headers: { host: 'card.example.com', 'x-forwarded-proto': 'https' } }, '/api/membership/notify')
        assert.strictEqual(proxyUrl, 'https://card.example.com/api/membership/notify')
      } finally { delete process.env.TRUST_PROXY }
      const tsPay = Date.now()
      const signPay = crypto.createHmac('sha256', String(settings.cfg('provider_pay_notify_secret', '') || cfgSecret.TOKEN_SECRET))
        .update([o1.data.id, 'GW2', tsPay].join('|')).digest('hex')
      const paidNotify = await call('POST', '/membership/notify', { order_id: o1.data.id, trade_no: 'GW2' }, undefined, { 'x-pay-timestamp': String(tsPay), 'x-pay-sign': signPay })
      assert.strictEqual(paidNotify.data.status, 'paid')
      const ts = Date.now()
      const secret = String(settings.cfg('provider_pay_notify_secret', '') || cfgSecret.TOKEN_SECRET)
      const sign = crypto.createHmac('sha256', secret).update([rechargeOrder.id, 'GW1', ts].join('|')).digest('hex')
      const badNotify = await call('POST', '/membership/notify', { order_id: rechargeOrder.id, trade_no: 'GW1' }, undefined, { 'x-pay-timestamp': String(ts), 'x-pay-sign': 'bad' })
      assert.strictEqual(badNotify.status, 401)
      const notify = await call('POST', '/membership/notify', { order_id: rechargeOrder.id, trade_no: 'GW1' }, undefined, { 'x-pay-timestamp': String(ts), 'x-pay-sign': sign })
      assert.strictEqual(notify.status, 200); assert.strictEqual(notify.data.status, 'paid')
      settings.set('provider_pay_enabled', '0')
      settings.set('provider_pay_url', '')
      await new Promise(r => payGateway.close(r))
    })
    await test('全局通知中心：事件触达 + 未读角标 + 已读标记', async () => {
      const na = await call('GET', '/notifications', undefined, ta)
      assert.strictEqual(na.status, 200)
      assert(na.data.items.some(n => n.type === 'gift_level_reached'))
      assert(na.data.items.some(n => n.type === 'direct_date_declined'))
      assert(na.data.items.some(n => n.type === 'direct_date_locked'))
      assert(na.data.items.some(n => n.type === 'direct_date_completed'))
      assert(na.data.items.some(n => n.type === 'order_activated'))
      const nb = await call('GET', '/notifications', undefined, tb)
      assert(nb.data.items.some(n => n.type === 'gift_received'))
      assert(nb.data.items.some(n => n.type === 'gift_level_reached'))
      assert(nb.data.items.some(n => n.type === 'direct_date_incoming'))
      assert(nb.data.items.some(n => n.type === 'order_activated'))
      const nm1 = await call('GET', '/notifications', undefined, tm1)
      assert(nm1.data.items.some(n => n.type === 'withdrawal_reviewed'))
      assert(nm1.data.items.some(n => n.type === 'withdrawal_paid'))
      assert(nm1.data.items.some(n => n.type === 'interest_received'))
      assert(nm1.data.items.some(n => n.type === 'arrangement_confirmed'))
      assert(na.data.unread_count > 0)
      // 四类归类唯一真相源 + 分类未读角标 + 重要互动优先排序
      const ntSvc = require('../src/services/notifications')
      assert.deepStrictEqual(Object.keys(ntSvc.CATEGORIES), ['interaction', 'arrangement', 'finance', 'system'])
      assert.strictEqual(ntSvc.categoryOf('gift_received'), 'interaction')
      assert.strictEqual(ntSvc.categoryOf('direct_date_incoming'), 'arrangement')
      assert.strictEqual(ntSvc.categoryOf('order_activated'), 'finance')
      assert.strictEqual(ntSvc.categoryOf('verification_reviewed'), 'system')
      for (const t of Object.keys(ntSvc.TYPES)) assert(ntSvc.CATEGORIES[ntSvc.categoryOf(t)])
      assert.strictEqual(Object.values(na.data.by_category).reduce((a, b) => a + b, 0), na.data.unread_count)
      const cnt = await call('GET', '/notifications/unread-count', undefined, ta)
      assert.deepStrictEqual(cnt.data.by_category, na.data.by_category)
      for (const cat of Object.keys(ntSvc.CATEGORIES)) {
        const byCat = await call('GET', '/notifications?category=' + cat, undefined, ta)
        assert.strictEqual(byCat.status, 200)
        assert(byCat.data.items.every(n => n.category === cat && n.category_label === ntSvc.CATEGORIES[cat]))
      }
      assert.strictEqual((await call('GET', '/notifications?category=bogus', undefined, ta)).data.items.length, na.data.items.length)
      const rank = n => n.read ? 3 : (n.important ? 0 : 1)
      for (let i = 1; i < na.data.items.length; i++) {
        assert(rank(na.data.items[i - 1]) <= rank(na.data.items[i]), '重要未读互动应排在已读与其他通知之前')
      }
      const first = na.data.items[0]
      const rd = await call('POST', '/notifications/read', { id: first.id }, ta)
      assert.strictEqual(rd.data.ok, true)
      assert.strictEqual(rd.data.unread_count, na.data.unread_count - 1)
      assert.strictEqual((await call('POST', '/notifications/read', { id: first.id }, ta)).data.ok, false)
      const all = await call('POST', '/notifications/read-all', undefined, ta)
      assert.strictEqual(all.data.unread_count, 0)
      assert.strictEqual((await call('GET', '/notifications?unread=1', undefined, ta)).data.items.length, 0)
      assert.strictEqual((await call('GET', '/notifications/unread-count', undefined, ta)).data.unread_count, 0)
    })
    await test('直接约见超时自动关闭（后台可配 48h，无预扣赠礼、礼物打赏不退还）', async () => {
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const field = cfg.data.groups.flatMap(g => g.fields).find(f => f.key === 'direct_date_timeout_hours')
      assert(field); assert.strictEqual(field.value, '48')
      const d = await call('POST', '/auth/register', { phone: '13800005555', password: 'pass123456', nickname: '小吴', agent_code: 'M0000024' })
      assert.strictEqual(d.status, 200)
      const td = d.data.token
      const o = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, td)
      assert.strictEqual((await call('POST', '/membership/orders/' + o.data.id + '/pay', {}, td)).data.status, 'paid')
      const sub = await call('POST', '/membership/orders', { plan_code: 'month' }, td)
      assert.strictEqual((await call('POST', '/membership/orders/' + sub.data.id + '/pay', {}, td)).data.status, 'paid')
      assert.strictEqual((await call('POST', '/access/unlock', { target_id: uc }, td)).status, 200)
      assert.strictEqual((await call('POST', '/gifts/send', { to_user: uc, gift_code: 'book' }, td)).status, 201)
      const before = (await call('GET', '/membership/credits', undefined, td)).data.balance
      const dd = await call('POST', '/access/direct-dates', { to_user: uc }, td)
      assert.strictEqual(dd.status, 201); assert.strictEqual(dd.data.gift_credits, 0)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, td)).data.balance, before)
      const { run } = require('../src/db')
      const old = new Date(Date.now() - 49 * 3600 * 1000).toISOString()
      run('UPDATE direct_dates SET created_at=? WHERE id=?', [old, dd.data.id])
      const list = await call('GET', '/access/direct-dates', undefined, td)
      const expired = list.data.items.find(x => x.id === dd.data.id)
      assert.strictEqual(expired.status, 'expired')
      assert.strictEqual(expired.status_label, '已超时关闭')
      assert.strictEqual(expired.refunded, 0)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, td)).data.balance, before)
      assert(!(await call('GET', '/membership/credits', undefined, td)).data.items.some(l => l.reason.includes('约见超时')))
      assert((await call('GET', '/notifications', undefined, td)).data.items.some(n => n.type === 'direct_date_expired'))
      assert((await call('GET', '/notifications', undefined, tc)).data.items.some(n => n.type === 'direct_date_expired'))
      assert.strictEqual((await call('POST', '/access/direct-dates/' + dd.data.id + '/respond', { decision: 'accepted' }, tc)).status, 409)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, td)).data.balance, before)
    })
    await test('资金类风控留痕 + 只读账目守恒自检（不自动改账）', async () => {
      const logs = await call('GET', '/admin/risk-logs', undefined, tad)
      assert(logs.data.items.some(r => r.kind === 'gift_send'))
      assert(logs.data.items.some(r => r.kind === 'direct_date_create'))
      assert(logs.data.items.some(r => r.kind === 'direct_date_expire'))
      assert(logs.data.items.some(r => r.kind === 'withdraw_review'))
      assert(logs.data.items.some(r => r.kind === 'withdraw_pay'))
      const ok = await call('GET', '/admin/audit/self-check', undefined, tad)
      assert.strictEqual(ok.data.ok, true, JSON.stringify(ok.data.issues))
      const { get, run } = require('../src/db')
      const du = get("SELECT id, credit_balance FROM users WHERE phone='13800005555'")
      run('UPDATE users SET credit_balance=? WHERE id=?', [du.credit_balance + 5, du.id])
      const bad = await call('GET', '/admin/audit/self-check', undefined, tad)
      assert.strictEqual(bad.data.ok, false)
      assert(bad.data.issues.some(i => i.kind === 'credit_balance_mismatch' && i.user_id === du.id))
      assert.strictEqual(get('SELECT credit_balance FROM users WHERE id=?', [du.id]).credit_balance, du.credit_balance + 5)
      run('UPDATE users SET credit_balance=? WHERE id=?', [du.credit_balance, du.id])
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
    })
    await test('锁约超时视为完成（72h 可配，自见面时间起算，不重复结算礼物）', async () => {
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const fields = cfg.data.groups.flatMap(g => g.fields)
      assert.strictEqual(fields.find(f => f.key === 'direct_date_complete_timeout_hours').value, '72')
      assert.strictEqual(fields.find(f => f.key === 'direct_date_dispute_window_days').value, '7')
      const { run } = require('../src/db')
      const td = (await call('POST', '/auth/login', { phone: '13800005555', password: 'pass123456' })).data.token
      const ud = (await call('GET', '/auth/me', undefined, td)).data.user.id
      grantDateEligibility(ud, uc)
      const cBefore = (await call('GET', '/membership/credits', undefined, tc)).data.balance
      const dd = await call('POST', '/access/direct-dates', { to_user: uc }, td)
      assert.strictEqual(dd.status, 201)
      const acc = await call('POST', '/access/direct-dates/' + dd.data.id + '/respond',
        { decision: 'accepted', meeting_at: '2027-01-10 15:00', meeting_place: '天府广场' }, tc)
      assert.strictEqual(acc.data.status, 'locked')
      assert(acc.data.dispute_until === null)
      const due = new Date(Date.parse('2027-01-10T15:00') + 72 * 3600 * 1000).toISOString()
      assert.strictEqual(acc.data.complete_due_at, due)
      run('UPDATE direct_dates SET complete_due_at=? WHERE id=?', [new Date(Date.now() - 1000).toISOString(), dd.data.id])
      const list = await call('GET', '/access/direct-dates?box=outgoing', undefined, td)
      const done = list.data.items.find(x => x.id === dd.data.id)
      assert.strictEqual(done.status, 'completed')
      assert.strictEqual(done.complete_source, 'timeout')
      assert.strictEqual(done.settled_credits, 0)
      assert(done.dispute_until)
      assert.strictEqual((await call('GET', '/membership/credits', undefined, tc)).data.balance, cBefore)
      assert((await call('GET', '/notifications', undefined, td)).data.items.some(n => n.type === 'direct_date_completed'))
    })
    await test('纠纷申诉与平台仲裁：锁约/完成后窗口 + 无预扣资金仅裁决约定 + 存量预扣兼容', async () => {
      const { run } = require('../src/db')
      const credits = require('../src/services/credits')
      const { uid, now } = require('../src/utils/helpers')
      const td = (await call('POST', '/auth/login', { phone: '13800005555', password: 'pass123456' })).data.token
      const ud = (await call('GET', '/auth/me', undefined, td)).data.user.id
      grantDateEligibility(ud, uc)
      const dBal = async () => (await call('GET', '/membership/credits', undefined, td)).data.balance
      const cBal = async () => (await call('GET', '/membership/credits', undefined, tc)).data.balance
      async function newLocked() {
        const dd = await call('POST', '/access/direct-dates', { to_user: uc }, td)
        assert.strictEqual(dd.status, 201)
        const acc = await call('POST', '/access/direct-dates/' + dd.data.id + '/respond',
          { decision: 'accepted', meeting_at: '2027-01-10 15:00' }, tc)
        assert.strictEqual(acc.data.status, 'locked')
        return dd.data.id
      }
      // A 锁约中申诉：无预扣资金，资金退还裁决被拒，仅支持维持约定
      const beforeA = await dBal()
      const idA = await newLocked()
      const dpA = await call('POST', '/access/direct-dates/' + idA + '/dispute', { reason: '对方临时失联' }, td)
      assert.strictEqual(dpA.status, 201)
      assert.strictEqual(dpA.data.request.status, 'disputed')
      assert.strictEqual((await call('POST', '/access/direct-dates/' + idA + '/complete', {}, td)).status, 409)
      assert((await call('GET', '/admin/disputes', undefined, tad)).data.items.some(x => x.id === dpA.data.dispute.id))
      assert.strictEqual((await call('POST', '/admin/disputes/' + dpA.data.dispute.id + '/resolve', { decision: 'refund_full' }, tad)).status, 400)
      const resA = await call('POST', '/admin/disputes/' + dpA.data.dispute.id + '/resolve', { decision: 'uphold', note: '核实未见面' }, tad)
      assert.strictEqual(resA.data.dispute.decision, 'uphold')
      assert.strictEqual(resA.data.request.status, 'completed')
      assert.strictEqual(resA.data.request.refunded_credits, 0)
      assert.strictEqual(await dBal(), beforeA)
      assert.strictEqual((await call('POST', '/admin/disputes/' + dpA.data.dispute.id + '/resolve', { decision: 'uphold' }, tad)).status, 409)
      // B 完成后 7 天窗口内申诉维持约定，不影响已即时结算的礼物
      const beforeB = await dBal(), cBeforeB = await cBal()
      const idB = await newLocked()
      assert.strictEqual((await call('POST', '/access/direct-dates/' + idB + '/complete', {}, td)).data.status, 'completed')
      const dpB = await call('POST', '/access/direct-dates/' + idB + '/dispute', { reason: '约见过程有分歧' }, tc)
      assert.strictEqual(dpB.status, 201)
      assert.strictEqual((await call('POST', '/admin/disputes/' + dpB.data.dispute.id + '/resolve', { decision: 'uphold' }, tad)).data.request.status, 'completed')
      assert.strictEqual(await dBal(), beforeB); assert.strictEqual(await cBal(), cBeforeB)
      // C 完成后超过 7 天窗口不可申诉
      const idC = await newLocked()
      await call('POST', '/access/direct-dates/' + idC + '/complete', {}, td)
      run('UPDATE direct_dates SET dispute_until=? WHERE id=?', [new Date(Date.now() - 1000).toISOString(), idC])
      assert.strictEqual((await call('POST', '/access/direct-dates/' + idC + '/dispute', { reason: '过期申诉' }, td)).status, 409)
      // D 存量预扣赠礼约见兼容：退还与账目守恒仍按旧口径执行
      const beforeD = await dBal()
      const legacyId = uid('dd_legacy_')
      run(`INSERT INTO direct_dates(id,from_user,to_user,tier_index,gift_name,gift_credits,note,status,refunded,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [legacyId, ud, uc, 0, '一杯茶', 20, '', 'locked', 0, now(), now()])
      credits.change(ud, -20, '赠礼约见·一杯茶', legacyId)
      const dpD = await call('POST', '/access/direct-dates/' + legacyId + '/dispute', { reason: '存量预扣约见争议' }, td)
      assert.strictEqual(dpD.status, 201)
      const resD = await call('POST', '/admin/disputes/' + dpD.data.dispute.id + '/resolve', { decision: 'refund_full' }, tad)
      assert.strictEqual(resD.data.request.status, 'arbitrated')
      assert.strictEqual(resD.data.request.refunded_credits, 20)
      assert.strictEqual(await dBal(), beforeD)
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
      assert((await call('GET', '/admin/risk-logs', undefined, tad)).data.items.some(r => r.kind === 'direct_date_dispute_resolve'))
    })
    await test('抽佣与手续费：默认关闭可启用 + 赠礼/分佣抽佣 + 提现手续费参数化 + 台账守恒', async () => {
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const fields = cfg.data.groups.flatMap(g => g.fields)
      assert.strictEqual(fields.find(f => f.key === 'gift_tip_commission_rate').value, '0.1')
      assert.strictEqual(fields.find(f => f.key === 'gift_settle_commission_rate').value, '0')
      assert.strictEqual(fields.find(f => f.key === 'commission_settle_fee_rate').value, '0')
      assert.strictEqual(fields.find(f => f.key === 'withdraw_fee_rate').value, '0.01')
      assert.strictEqual(fields.find(f => f.key === 'withdraw_fee_fixed_cents').value, '0')
      assert(cfg.data.groups.some(g => g.key === 'fees'))
      assert(cfg.data.groups.find(g => g.key === 'gifts').fields.some(f => f.key === 'gift_tip_commission_rate'))
      const { run } = require('../src/db')
      const td = (await call('POST', '/auth/login', { phone: '13800005555', password: 'pass123456' })).data.token
      const dBal = async () => (await call('GET', '/membership/credits', undefined, td)).data.balance
      const cBal = async () => (await call('GET', '/membership/credits', undefined, tc)).data.balance
      // 礼物赠送专用抽佣：默认 10%，后台可改即时生效，超上限收敛 50%，向下取整；历史流水不受影响
      assert.strictEqual(require('../src/services/fees').giftTipRate(), 0.1)
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '0.9' }, tad)).status, 400, '后台保存即拒绝超上限比例')
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '0.5' }, tad)).status, 200)
      assert.strictEqual(require('../src/services/fees').giftTipRate(), 0.5)
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '-1' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '0.1' }, tad)).status, 200)
      assert.strictEqual((await call('GET', '/gifts/catalog')).data.commission_rate, 0.1)
      assert.strictEqual((await call('PUT', '/admin/config/commission_settle_fee_rate', { value: '0.2' }, tad)).status, 200)
      // 礼物赠送即时结算抽佣：coffee 20 礼遇值抽 2，对方实得 18，赠送即结算不可退
      const cBefore = await cBal()
      const dBefore = await dBal()
      const g = await call('POST', '/gifts/send', { to_user: uc, gift_code: 'coffee' }, td)
      assert.strictEqual(g.status, 201)
      assert.strictEqual(g.data.send.credits, 20)
      assert.strictEqual(g.data.send.platform_fee_credits, 2)
      assert.strictEqual(g.data.send.net_credits, 18)
      assert.strictEqual(await dBal(), dBefore - 20)
      assert.strictEqual(await cBal(), cBefore + 18)
      assert((await call('GET', '/admin/platform-fees?kind=gift_tip', undefined, tad)).data.items.some(x => x.ref_id === g.data.send.id && x.amount === 2 && x.rate === 0.1))
      // 后台改抽佣比例至 25% 后仅影响此后新赠送
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '0.25' }, tad)).status, 200)
      const g2 = await call('POST', '/gifts/send', { to_user: uc, gift_code: 'coffee' }, td)
      assert.strictEqual(g2.data.send.platform_fee_credits, 5)
      assert.strictEqual(g2.data.send.net_credits, 15)
      assert.strictEqual(await cBal(), cBefore + 18 + 15)
      assert.strictEqual((await call('GET', '/gifts/catalog')).data.commission_rate, 0.25)
      assert.strictEqual((await call('PUT', '/admin/config/gift_tip_commission_rate', { value: '0.1' }, tad)).status, 200)
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
      // 红娘分佣结算抽佣：C 充值 990 分，归属 M1 佣金 198 分，抽 20%=39，净额 159 分
      const beforeM1 = (await call('GET', '/auth/distribution', undefined, tm1)).data.available_cents
      const o = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, tc)
      assert.strictEqual((await call('POST', '/membership/orders/' + o.data.id + '/pay', {}, tc)).data.status, 'paid')
      const com = await call('GET', '/auth/distribution', undefined, tm1)
      const hit = com.data.items.find(x => x.order_id === o.data.id && x.kind === 'seeker_pay')
      assert(hit)
      assert.strictEqual(hit.amount_cents, 198)
      assert.strictEqual(hit.platform_fee_cents, 39)
      assert.strictEqual(hit.net_cents, 159)
      assert.strictEqual(com.data.available_cents, beforeM1 + 159)
      assert((await call('GET', '/admin/platform-fees?kind=commission_settle', undefined, tad)).data.items.some(x => x.ref_id === o.data.id && x.amount === 39))
      // 提现手续费参数化：5% + 固定 100 分，申请 300 分→手续费 115 分、实到 185 分
      assert.strictEqual((await call('PUT', '/admin/config/withdraw_fee_rate', { value: '0.05' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/withdraw_fee_fixed_cents', { value: '100' }, tad)).status, 200)
      const wd = await call('POST', '/match/workbench/withdrawals',
        { amount_cents: 300, channel: 'wechat', account: 'wx_m1_8888', real_name: '林老师' }, tm1)
      assert.strictEqual(wd.status, 201)
      assert.strictEqual(wd.data.fee_cents, 115)
      assert.strictEqual(wd.data.actual_cents, 185)
      assert((await call('GET', '/admin/platform-fees?kind=withdraw_fee', undefined, tad)).data.items.some(x => x.ref_id === wd.data.id && x.amount === 115))
      assert((await call('GET', '/admin/risk-logs', undefined, tad)).data.items.some(r => r.kind === 'commission_settle_fee' || r.kind === 'withdraw_fee'))
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
    })
    await test('三级分销：邀请链逐级计提 + 每级开关比例 + 相亲者分销开关不影响层级', async () => {
      const setCfg = (k, v) => call('PUT', '/admin/config/' + k, { value: String(v) }, tad)
      for (const [k, v] of [
        ['distribution_enabled', '1'],
        ['distribution_level1_enabled', '1'], ['distribution_level1_rate', '0.20'],
        ['distribution_level2_enabled', '1'], ['distribution_level2_rate', '0.10'],
        ['distribution_level3_enabled', '1'], ['distribution_level3_rate', '0.05'],
        ['commission_settle_fee_rate', '0'], ['seeker_distribution_enabled', '0'], ['seeker_distribution_rate', '0.05']
      ]) assert.strictEqual((await setCfg(k, v)).status, 200)
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const distFields = cfg.data.groups.find(g => g.key === 'distribution').fields
      assert.strictEqual(distFields.length, 9)
      assert.strictEqual(distFields.find(f => f.key === 'distribution_level3_rate').value, '0.05')
      const reg = async (phone, agentCode, inviterCode) => {
        const r = await call('POST', '/auth/register', {
          phone, password: 'pass123456', nickname: '链' + phone.slice(-4), agent_code: agentCode, inviter_code: inviterCode
        })
        assert.strictEqual(r.status, 200, 'register ' + phone + ': ' + JSON.stringify(r.data))
        return r.data
      }
      const become = async (auth) => {
        await bindCertificate(auth.token)
        const cdk = await call('POST', '/admin/cdks', { count: 1, batch: '三级链' }, tad)
        assert.strictEqual(cdk.status, 201, 'issue cdk: ' + JSON.stringify(cdk.data))
        const r = await call('POST', '/auth/become-matchmaker/cdk', { code: cdk.data.codes[0] }, auth.token)
        assert.strictEqual(r.status, 200, 'redeem cdk: ' + JSON.stringify(r.data))
        auth.user.invite_code = r.data.invite_code
      }
      const pay = async (auth, plan = 'trial7') => {
        const o = await call('POST', '/membership/orders', { plan_code: plan }, auth)
        assert.strictEqual(o.status, 201)
        assert.strictEqual((await call('POST', '/membership/orders/' + o.data.id + '/pay', {}, auth)).data.status, 'paid')
        return o.data.id
      }
      // 构造 M1 -> V1 -> V2 -> V3 三级红娘邀请链，S 归属 V3
      const v1 = await reg('13700001001', 'M0000024'); await become(v1)
      const v2 = await reg('13700001002', v1.user.invite_code); await become(v2)
      const v3 = await reg('13700001003', v2.user.invite_code); await become(v3)
      const s = await reg('13700001004', v3.user.invite_code)
      assert.strictEqual((await call('GET', '/auth/me', undefined, v1.token)).data.user.invited_by, (await call('GET', '/auth/me', undefined, tm1)).data.user.id)
      assert.strictEqual((await call('GET', '/auth/me', undefined, v2.token)).data.user.invited_by, v1.user.id)
      assert.strictEqual((await call('GET', '/auth/me', undefined, v3.token)).data.user.invited_by, v2.user.id)
      // 1990 分订单：L1=398 / L2=199 / L3=100（Math.round(1990*0.05)=100）
      const oid1 = await pay(s.token)
      for (const [auth, level, amount] of [[v3.token, 1, 398], [v2.token, 2, 199], [v1.token, 3, 100]]) {
        const d = await call('GET', '/auth/distribution', undefined, auth)
        const hit = d.data.items.find(x => x.order_id === oid1 && x.level === level)
        assert(hit, '缺少 ' + level + ' 级佣金')
        assert.strictEqual(hit.amount_cents, amount)
        assert.strictEqual(hit.net_cents, amount)
      }
      // 关闭三级：仅三级不结算，一/二级按设定照常，层级关系不变
      assert.strictEqual((await setCfg('distribution_level3_enabled', '0')).status, 200)
      const oid2 = await pay(s.token, 'trial3') // 990 分：L1=198 / L2=99
      const dV1Off = await call('GET', '/auth/distribution', undefined, v1.token)
      assert(!dV1Off.data.items.some(x => x.order_id === oid2))
      const dV3Off = await call('GET', '/auth/distribution', undefined, v3.token)
      assert.strictEqual(dV3Off.data.items.find(x => x.order_id === oid2 && x.level === 1).amount_cents, 198)
      assert.strictEqual((await call('GET', '/auth/me', undefined, v3.token)).data.user.invited_by, v2.user.id)
      // 开启相亲者分销：独立 distributor_id 归因，红娘三级层级照常结算
      assert.strictEqual((await setCfg('distribution_level3_enabled', '1')).status, 200)
      assert.strictEqual((await setCfg('seeker_distribution_enabled', '1')).status, 200)
      assert.strictEqual((await call('GET', '/meta')).data.seeker_distribution_enabled, true)
      const d1 = await reg('13700001005', 'M0000024')
      const s2 = await reg('13700001006', v3.user.invite_code, d1.user.invite_code)
      const oid3 = await pay(s2.token, 'trial7')
      const dSeeker = await call('GET', '/auth/distribution', undefined, d1.token)
      assert.strictEqual(dSeeker.status, 200)
      const seekerHit = dSeeker.data.items.find(x => x.order_id === oid3 && x.kind === 'seeker_distribution')
      assert(seekerHit); assert.strictEqual(seekerHit.level, 0); assert.strictEqual(seekerHit.amount_cents, 100)
      assert.strictEqual((await call('GET', '/match/workbench/withdrawals', undefined, d1.token)).status, 200)
      for (const [auth, level, amount] of [[v3.token, 1, 398], [v2.token, 2, 199], [v1.token, 3, 100]]) {
        const hit = (await call('GET', '/auth/distribution', undefined, auth)).data.items.find(x => x.order_id === oid3 && x.level === level)
        assert(hit, '相亲者分销开启后缺少 ' + level + ' 级佣金')
        assert.strictEqual(hit.amount_cents, amount)
      }
      // 关闭相亲者分销：不再给相亲者结算，但三级红娘层级与提成照常
      assert.strictEqual((await setCfg('seeker_distribution_enabled', '0')).status, 200)
      assert.strictEqual((await call('GET', '/meta')).data.seeker_distribution_enabled, false)
      assert.strictEqual((await call('GET', '/auth/distribution', undefined, d1.token)).status, 403)
      assert.strictEqual((await call('GET', '/match/workbench/withdrawals', undefined, d1.token)).status, 403)
      const s3 = await reg('13700001007', v3.user.invite_code, d1.user.invite_code)
      const oid4 = await pay(s3.token, 'trial7')
      assert.strictEqual(require('../src/db').all('SELECT id FROM commissions WHERE order_id=? AND agent_id=?', [oid4, d1.user.id]).length, 0)
      for (const [auth, level, amount] of [[v3.token, 1, 398], [v2.token, 2, 199], [v1.token, 3, 100]]) {
        const hit = (await call('GET', '/auth/distribution', undefined, auth)).data.items.find(x => x.order_id === oid4 && x.level === level)
        assert(hit, '相亲者分销关闭后缺少 ' + level + ' 级佣金')
        assert.strictEqual(hit.amount_cents, amount)
      }
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
    })
    await test('未解锁摘要与服务端真模糊：仅基础条件+勋章、原图零泄漏、订阅闸门与到期续费', async () => {
      const http = require('http')
      const sharp = require('sharp')
      const SIDE = 400
      const raw = Buffer.alloc(SIDE * SIDE * 3)
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        const i = (y * SIDE + x) * 3
        const red = (Math.floor(x / 24) + Math.floor(y / 24)) % 2 === 0
        raw[i] = red ? 240 : 30; raw[i + 1] = 30; raw[i + 2] = red ? 30 : 240
      }
      const png = await sharp(raw, { raw: { width: SIDE, height: SIDE, channels: 3 } }).png().toBuffer()
      const imgServer = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length })
        res.end(png)
      })
      await new Promise(r => imgServer.listen(0, '127.0.0.1', r))
      const photoUrl = 'http://127.0.0.1:' + imgServer.address().port + '/photo.png'
      process.env.BLUR_ALLOW_PRIVATE = '1'
      try {
        const e = await call('POST', '/auth/register', { phone: '13700002001', password: 'pass123456', nickname: '棋盘', agent_code: 'M0000024' })
        const f = await call('POST', '/auth/register', { phone: '13700002002', password: 'pass123456', nickname: '访客', agent_code: 'M0000024' })
        const g = await call('POST', '/auth/register', { phone: '13700002003', password: 'pass123456', nickname: '目标', agent_code: 'M0000024' })
        assert.strictEqual(e.status, 200, 'reg e: ' + JSON.stringify(e.data))
        assert(e.data.token, 'e.data.token missing: ' + JSON.stringify(e.data))
        assert.strictEqual(f.status, 200, 'reg f: ' + JSON.stringify(f.data))
        assert.strictEqual(g.status, 200, 'reg g: ' + JSON.stringify(g.data))
        const pUp = await call('PUT', '/profile/mine', {
          gender: 2, birth_year: 1996, height: 163, city: '成都', education: '本科', occupation: '设计师', marital: '未婚',
          about: '热爱摄影与旅行', tags: ['摄影'], photos: [photoUrl]
        }, e.data.token)
        assert.strictEqual(pUp.status, 200, 'profile update: ' + JSON.stringify(pUp.data))
        const vid = await call('POST', '/profile/verifications', {
          type: 'realname', real_name: '棋盘', id_no: idCard('51010019960101002'), material_url: await uploadMaterial(e.data.token)
        }, e.data.token)
        assert.strictEqual(vid.data.status, 'approved')
        // F 充值但未订阅：只能看基础条件 + 勋章 + 模糊照片，无权解锁
        const fo = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, f.data.token)
        assert.strictEqual((await call('POST', '/membership/orders/' + fo.data.id + '/pay', {}, f.data.token)).data.status, 'paid')
        const v = await call('GET', '/profile/' + e.data.user.id, undefined, f.data.token)
        assert.strictEqual(v.status, 200, 'view locked: ' + JSON.stringify(v.data)); assert.strictEqual(v.data.locked, true); assert.strictEqual(v.data.vip_active, false)
        assert(v.data.brief.badges.some(b => b.type === 'realname'))
        assert.strictEqual(v.data.brief.height, 163); assert.strictEqual(v.data.brief.education, '本科')
        assert.strictEqual(v.data.brief.occupation, '设计师'); assert.strictEqual(v.data.brief.marital, '未婚')
        assert.strictEqual(v.data.brief.photo_count, 1)
        assert.strictEqual(v.data.brief.about, undefined); assert.strictEqual(v.data.brief.tags, undefined)
        assert(!JSON.stringify(v.data).includes(photoUrl)) // 原图地址零泄漏
        const bp = v.data.brief.photos[0]
        assert(bp && bp.includes('/api/profile/blur?'))
        assert.strictEqual((await call('POST', '/access/unlock', { target_id: e.data.user.id }, f.data.token)).data.code, 'MEMBERSHIP_REQUIRED')
        // 模糊端点签名校验 + 真实模糊（红蓝棋盘方差大幅下降）
        const badSig = await fetch('http://127.0.0.1:' + port + bp.replace(/sig=[^&]+/, 'sig=bad'))
        assert.strictEqual(badSig.status, 403)
        const br = await fetch('http://127.0.0.1:' + port + bp)
        assert.strictEqual(br.status, 200, 'blur status: ' + br.status + ' ' + (await br.clone().text()).slice(0, 120))
        assert(br.headers.get('content-type').includes('image/png'))
        const bbuf = Buffer.from(await br.arrayBuffer())
        assert.strictEqual((await sharp(bbuf).metadata()).width, 240)
        const origVar = (await sharp(png).stats()).channels[0].stdev
        const blurVar = (await sharp(bbuf).stats()).channels[0].stdev
        assert(blurVar < origVar * 0.5, '模糊后方差未显著下降 ' + blurVar + ' vs ' + origVar)
        // 订阅后按次扣礼遇值解锁，解锁后可见原图与完整资料
        const fs = await call('POST', '/membership/orders', { plan_code: 'month' }, f.data.token)
        assert.strictEqual((await call('POST', '/membership/orders/' + fs.data.id + '/pay', {}, f.data.token)).data.status, 'paid')
        const u = await call('POST', '/access/unlock', { target_id: e.data.user.id }, f.data.token)
        assert.strictEqual(u.status, 200, 'unlock: ' + JSON.stringify(u.data)); assert.strictEqual(u.data.cost, 30)
        const full = await call('GET', '/profile/' + e.data.user.id, undefined, f.data.token)
        assert.strictEqual(full.data.locked, false)
        assert.deepStrictEqual(full.data.profile.photos, [photoUrl])
        assert.strictEqual(full.data.profile.about, '热爱摄影与旅行')
        assertNoContact(full.data, '解锁后资料')
        // 订阅到期：新解锁被拦，已付费解锁仍可回看；续费后恢复
        require('../src/db').run('UPDATE users SET vip_expires_at=? WHERE id=?', ['2020-01-01T00:00:00.000Z', f.data.user.id])
        const expired = await call('POST', '/access/unlock', { target_id: g.data.user.id }, f.data.token)
        assert.strictEqual(expired.status, 403); assert.strictEqual(expired.data.code, 'MEMBERSHIP_REQUIRED')
        assert.strictEqual((await call('GET', '/profile/' + e.data.user.id, undefined, f.data.token)).data.locked, false)
        const renew = await call('POST', '/membership/orders', { plan_code: 'month' }, f.data.token)
        assert.strictEqual((await call('POST', '/membership/orders/' + renew.data.id + '/pay', {}, f.data.token)).data.status, 'paid')
        assert.strictEqual((await call('POST', '/access/unlock', { target_id: g.data.user.id }, f.data.token)).status, 200, 'renew unlock: ' + JSON.stringify((await call('GET', '/auth/me', undefined, f.data.token)).data))
        assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
      } finally {
        delete process.env.BLUR_ALLOW_PRIVATE
        await new Promise(r => imgServer.close(r))
      }
    })
    await test('资料规范化 + 价值观/趣味问答 + 照片自标与质量校验 + 融合度等级/明细', async () => {
      const http = require('http'), sharp = require('sharp')
      const makePng = async (side, cell, blank) => {
        const raw = Buffer.alloc(side * side * 3)
        for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
          const i = (y * side + x) * 3
          const bright = blank ? true : (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0
          raw[i] = bright ? 235 : 35; raw[i + 1] = 35; raw[i + 2] = bright ? 35 : 235
        }
        return sharp(raw, { raw: { width: side, height: side, channels: 3 } }).png().toBuffer()
      }
      const files = {
        '/good.png': await makePng(400, 24, false),
        '/tiny.png': await makePng(80, 10, false),
        '/blank.png': await makePng(400, 400, true)
      }
      const imgServer = http.createServer((req, res) => {
        const b = files[req.url]
        if (!b) { res.writeHead(404); return res.end() }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': b.length }); res.end(b)
      })
      await new Promise(r => imgServer.listen(0, '127.0.0.1', r))
      const ph = name => 'http://127.0.0.1:' + imgServer.address().port + '/' + name
      process.env.BLUR_ALLOW_PRIVATE = '1'
      try {
        const meta = await call('GET', '/meta')
        const opts = await call('GET', '/profile/options')
        assert(meta.data.profile_options.values.length > 3)
        assert.strictEqual(opts.data.photo_types.length, 4)
        const s1 = await call('POST', '/auth/register', { phone: '13700003001', password: 'pass123456', nickname: '同好甲', agent_code: 'M0000024' })
        const s2 = await call('POST', '/auth/register', { phone: '13700003002', password: 'pass123456', nickname: '同好乙', agent_code: 'M0000024' })
        assert.strictEqual(s1.status, 200); assert.strictEqual(s2.status, 200)
        const t1 = s1.data.token, t2 = s2.data.token, id1 = s1.data.user.id, id2 = s2.data.user.id
        assert.strictEqual((await call('PUT', '/profile/mine', { values_tags: ['字典外的值'] }, t1)).status, 400)
        assert.strictEqual((await call('PUT', '/profile/mine', { most_highlight: '联系我 wx:abcdef123' }, t1)).status, 400)
        const tiny = await call('PUT', '/profile/mine', { photos: [ph('tiny.png')], photo_types: ['closeup'] }, t1)
        assert.strictEqual(tiny.status, 400); assert(tiny.data.error.includes('分辨率'))
        const blank = await call('PUT', '/profile/mine', { photos: [ph('blank.png')], photo_types: ['closeup'] }, t1)
        assert.strictEqual(blank.status, 400); assert(blank.data.error.includes('模糊'))
        const shared = ['家庭优先', '稳定踏实', '孝顺顾家']
        const baseProfile = {
          gender: 2, birth_year: 1996, height: 164, city: '成都', education: '本科',
          occupation: '设计师', income: '1万-2万', marital: '未婚', about: '喜欢摄影与阅读',
          marriage_view: '三观契合', tags: ['摄影'],
          values_tags: shared, lifestyle_tags: ['阅读观影', '旅行探索'], partner_expect: ['情绪稳定', '有责任心'],
          most_highlight: '独自完成了一次川西骑行', most_embarrassing: '把盐当糖撒进了蛋糕'
        }
        const p1 = await call('PUT', '/profile/mine', Object.assign({}, baseProfile, {
          photos: [ph('good.png'), 'https://x/unreachable.jpg'], photo_types: ['closeup', '']
        }), t1)
        assert.strictEqual(p1.status, 200, 'p1: ' + JSON.stringify(p1.data))
        assert.deepStrictEqual(p1.data.profile.values_tags, shared)
        assert.deepStrictEqual(p1.data.profile.photo_types, ['closeup', ''])
        assert(p1.data.profile.completeness >= 80)
        const p2 = await call('PUT', '/profile/mine', Object.assign({}, baseProfile, { gender: 1, birth_year: 1995 }), t2)
        assert.strictEqual(p2.status, 200, 'p2: ' + JSON.stringify(p2.data))
        assertNoContact(p1.data, '结构化资料')
        // C 端只拿等级与共同标签，绝不暴露分数/明细
        const briefFusion = await call('GET', '/profile/' + id2, undefined, t1)
        assert.strictEqual(briefFusion.status, 200)
        assert(briefFusion.data.fusion && briefFusion.data.fusion.level_label)
        assert.strictEqual(briefFusion.data.fusion.score, undefined)
        assert.strictEqual(briefFusion.data.fusion.details, undefined)
        assert(briefFusion.data.fusion.shared.includes('家庭优先'))
        // 订阅 + 解锁后可见完整趣味资料与照片类型
        const cr = await call('POST', '/membership/orders/credits', { pack_code: 'c100' }, t1)
        assert.strictEqual((await call('POST', '/membership/orders/' + cr.data.id + '/pay', {}, t1)).data.status, 'paid')
        const sub = await call('POST', '/membership/orders', { plan_code: 'month' }, t1)
        assert.strictEqual((await call('POST', '/membership/orders/' + sub.data.id + '/pay', {}, t1)).data.status, 'paid')
        assert.strictEqual((await call('POST', '/access/unlock', { target_id: id2 }, t1)).status, 200)
        const fullOther = await call('GET', '/profile/' + id2, undefined, t1)
        assert.strictEqual(fullOther.data.locked, false)
        assert.strictEqual(fullOther.data.deep_profile, null)
        assert.strictEqual(fullOther.data.profile.most_highlight, undefined)
        assert.strictEqual(fullOther.data.profile.values_tags, undefined)
        assertNoContact(fullOther.data, '解锁后基础资料')
        assert.strictEqual((await call('POST', '/gifts/send', { to_user: id2, gift_code: 'rose' }, t1)).status, 201)
        const deepOther = await call('GET', '/profile/' + id2, undefined, t1)
        assert.strictEqual(deepOther.data.deep_profile.most_highlight, baseProfile.most_highlight)
        assert.deepStrictEqual(deepOther.data.deep_profile.values_tags, shared)
        assertNoContact(deepOther.data, '礼物开放深度档案')
        // 红娘工作台：精确分 + 逐项明细 + 候选按融合度排序
        const fd = await call('GET', '/match/workbench/fusion?user_a=' + id1 + '&user_b=' + id2, undefined, tm1)
        assert.strictEqual(fd.status, 200, 'fusion detail: ' + JSON.stringify(fd.data))
        assert(typeof fd.data.score === 'number' && fd.data.score >= 80, '高分融合度: ' + fd.data.score)
        assert.strictEqual(fd.data.details.length, 5)
        assert(fd.data.shared.includes('家庭优先'))
        assert(fd.data.analysis && fd.data.analysis.common_points.length && fd.data.analysis.differences.length, '红娘端应有共同点与可沟通差异')
        assert.strictEqual(fd.data.analysis.dimensions.length, 5, '红娘端应有五维指数明细')
        assert(!/扣分|不合适|不匹配/.test(JSON.stringify(fd.data.analysis)), '差异措辞须中性')
        const cand = await call('GET', '/match/workbench/candidates?for_user=' + id1, undefined, tm1)
        assert.strictEqual(cand.status, 200)
        assert(cand.data.items.length >= 2 && cand.data.items.every(x => x.fusion && typeof x.fusion.score === 'number'))
        for (let i = 1; i < cand.data.items.length; i++) {
          assert(cand.data.items[i - 1].fusion.score >= cand.data.items[i].fusion.score)
        }
        // 发现页携带融合度等级，后台开关可关闭
        const near = await call('GET', '/discover/nearby?radius_km=5', undefined, t1)
        const hit = (near.data.items || []).find(x => x.user_id === id2)
        assert(hit && hit.fusion && hit.fusion.level_label && hit.fusion.score === undefined)
        assert.strictEqual((await call('PUT', '/admin/config/fusion_enabled', { value: '0' }, tad)).status, 200)
        const nearOff = await call('GET', '/discover/nearby?radius_km=5', undefined, t1)
        const hitOff = (nearOff.data.items || []).find(x => x.user_id === id2)
        assert(hitOff && hitOff.fusion === null)
        assert.strictEqual((await call('PUT', '/admin/config/fusion_enabled', { value: '1' }, tad)).status, 200)
        assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
      } finally {
        delete process.env.BLUR_ALLOW_PRIVATE
        await new Promise(r => imgServer.close(r))
      }
    })
    await test('游客模式：匿名只读脱敏概览 + 写操作引导登录 + 后台开关可关闭', async () => {
      const meta = await call('GET', '/meta')
      assert.strictEqual(meta.data.guest_mode_enabled, true)
      const near = await call('GET', '/discover/nearby')
      assert.strictEqual(near.status, 200, 'guest nearby: ' + JSON.stringify(near.data))
      assert.strictEqual(near.data.guest, true)
      assert(near.data.items.length >= 1)
      const first = near.data.items[0]
      assert.strictEqual(first.locked, true)
      assert.strictEqual(first.fusion, null)
      assert.strictEqual(first.about, undefined)
      assert.strictEqual(first.tags, undefined)
      assertNoContact(near.data, '游客附近概览')
      assert.strictEqual(near.data.origin.quality, 'default')
      const nearCity = await call('GET', '/discover/nearby?city=' + encodeURIComponent('北京'))
      assert.strictEqual(nearCity.status, 200)
      assert.strictEqual(nearCity.data.origin.city, '北京')
      assert.strictEqual(nearCity.data.origin.quality, 'manual')
      const enc = await call('GET', '/discover/encounters')
      assert.strictEqual(enc.status, 200); assert.strictEqual(enc.data.guest, true)
      const pv = await call('GET', '/profile/' + ua)
      assert.strictEqual(pv.status, 200, 'guest profile: ' + JSON.stringify(pv.data))
      assert.strictEqual(pv.data.locked, true); assert.strictEqual(pv.data.guest, true)
      assert.strictEqual(pv.data.fusion, null)
      assert(pv.data.brief.badges)
      assert(!JSON.stringify(pv.data).includes('https://x/a.jpg'))
      assertNoContact(pv.data, '游客他人资料')
      assert.strictEqual((await call('GET', '/match/activities')).status, 200)
      for (const [m, p, b] of [
        ['POST', '/access/unlock', { target_id: ua }],
        ['POST', '/access/interests', { to_user: ua }],
        ['POST', '/feed', { content: '游客发帖' }]
      ]) {
        const r = await call(m, p, b)
        assert.strictEqual(r.status, 401, m + ' ' + p + ' 应要求登录')
        assert.strictEqual(r.data.code, 'LOGIN_REQUIRED')
      }
      // 后台关闭游客模式：匿名只读回退强制登录，登录用户不受影响
      assert.strictEqual((await call('PUT', '/admin/config/guest_mode_enabled', { value: '0' }, tad)).status, 200)
      for (const p of ['/discover/nearby', '/discover/encounters', '/profile/' + ua, '/match/activities']) {
        const r = await call('GET', p)
        assert.strictEqual(r.status, 401, '关闭后 ' + p + ' 须 401')
        assert.strictEqual(r.data.code, 'LOGIN_REQUIRED')
      }
      assert.strictEqual((await call('GET', '/discover/nearby', undefined, ta)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/guest_mode_enabled', { value: '1' }, tad)).status, 200)
    })
    await test('自动更新与自愈：状态/版本比较/配置校验/权限隔离', async () => {
      const updater = require('../src/services/updater')
      const st = await call('GET', '/admin/update/status', undefined, tad)
      assert.strictEqual(st.status, 200, 'update status: ' + JSON.stringify(st.data))
      assert.strictEqual(st.data.current, updater.currentVersion())
      assert.strictEqual(st.data.config.repo, 'Best-Mark/Matchmaking')
      assert.strictEqual(st.data.config.branch, 'main')
      assert.strictEqual(st.data.config.autoCheck, true)
      assert.strictEqual(st.data.config.autoApply, false)
      assert.strictEqual(st.data.needsRestart, false)
      assert.strictEqual(st.data.progress.busy, false)
      assert.strictEqual((await call('GET', '/admin/update/status', undefined, tm1)).status, 403)
      assert.strictEqual((await call('PUT', '/admin/update/config', { repo: 'bad repo' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/update/config', { branch: '../evil' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/update/config', { autoApply: true, intervalHours: 2 }, tad)).status, 200)
      const st2 = await call('GET', '/admin/update/status', undefined, tad)
      assert.strictEqual(st2.data.config.autoApply, true)
      assert.strictEqual(st2.data.config.intervalHours, 2)
      await call('PUT', '/admin/update/config', { autoApply: false, intervalHours: 6 }, tad)
      assert.strictEqual(updater.compareVersion('1.2.0', '1.1.9'), 1)
      assert.strictEqual(updater.compareVersion('v0.1.0', '0.1.0'), 0)
      assert.strictEqual(updater.compareVersion('0.9.0', '1.0.0'), -1)
      assert.strictEqual((await call('GET', '/admin/audit/self-check', undefined, tad)).data.ok, true)
    })
    await test('仓库安装环境自愈：密钥生成/弱密钥轮换/依赖检测/版本与构建/实例识别', async () => {
      const E = require('../../scripts/lib/env')
      const envDir = fs.mkdtempSync(path.join(tmpBase, 'mm-env-'))
      try {
        fs.copyFileSync(path.join(__dirname, '..', '.env.example'), path.join(envDir, '.env.example'))
        // 首次生成 .env：自动填入随机强密钥与默认端口/数据目录
        const first = E.ensureEnvFile(envDir)
        assert.strictEqual(first.generated, true)
        assert.strictEqual(first.secret_regenerated, true)
        assert.strictEqual(E.isWeakSecret(first.values.TOKEN_SECRET), false)
        assert(first.values.TOKEN_SECRET.length >= 64)
        assert.strictEqual(first.values.PORT, '3000')
        assert.strictEqual(first.values.DATA_DIR, './data')
        // 强密钥绝不覆盖
        const keep = E.ensureEnvFile(envDir)
        assert.strictEqual(keep.generated, false)
        assert.strictEqual(keep.secret_regenerated, false)
        assert.strictEqual(keep.values.TOKEN_SECRET, first.values.TOKEN_SECRET)
        // 弱密钥自动轮换
        E.setEnvKey(path.join(envDir, '.env'), 'TOKEN_SECRET', 'change-me-insecure-value-123456')
        const rotated = E.ensureEnvFile(envDir)
        assert.strictEqual(rotated.secret_regenerated, true)
        assert.strictEqual(E.isWeakSecret(rotated.values.TOKEN_SECRET), false)
        assert.notStrictEqual(rotated.values.TOKEN_SECRET, 'change-me-insecure-value-123456')
        assert.strictEqual(E.parseEnv('PORT=3100\nTOKEN_SECRET="abcdefghijklmnopqrstuvwx"').PORT, '3100')
        assert(E.compareVersion('24.18.0', '22.5.0') > 0)
        assert.strictEqual(E.compareVersion('23.0.0', '22.5.0'), 1)
        assert.strictEqual(E.compareVersion('22.5.0', '22.5.0'), 0)
        // 依赖检测零误判（真实工程依赖齐备）
        assert.deepStrictEqual(E.checkDeps(E.SERVER_DIR, ['express/package.json', 'sharp/package.json']), [])
        assert.deepStrictEqual(E.checkDeps(E.CLIENT_DIR, ['vue/package.json', 'vite/package.json', '@vitejs/plugin-vue/package.json']), [])
        assert.strictEqual(E.checkNodeRuntime().ok, true)
        assert.strictEqual(E.checkWritableDir(tmp).ok, true)
        assert.strictEqual(E.isStaleBuild(), false)
        assert(require('../src/app').unixSocketPath().endsWith('matchmaking.sock'), 'Unix 反代套接字路径须固定可推导')
        // Nginx 反代配置幂等生成：保留其它 location，重复执行零改动
        const N = require('../../scripts/lib/nginx')
        const fakeSite = [
          'server {',
          '    listen 80;',
          '    server_name mm.microeco.net;',
          '    root /www/wwwroot/mm.microeco.net;',
          '    location / {',
          '        root /www/wwwroot/mm.microeco.net;',
          '        index index.html;',
          '    }',
          '    location ~ \\.php$ { return 404; }',
          '}'
        ].join('\n')
        const proxyBlock = N.proxyBlock({ socketPath: '/www/wwwroot/mm.microeco.net/server/data/matchmaking.sock' })
        const p1 = N.patchConfig(fakeSite, proxyBlock, '/www/wwwroot/mm.microeco.net')
        assert(p1 && p1.changed && p1.text.includes('proxy_pass http://unix:/www/wwwroot/mm.microeco.net/server/data/matchmaking.sock;'))
        assert(p1.text.includes('location ~ \\.php$') && p1.text.includes('proxy_set_header Host $host;'))
        assert(p1.text.includes('location ^~ /assets/') && p1.text.includes('location ^~ /uploads/'), '静态资源须优先走 Node')
        const p2 = N.patchConfig(p1.text, proxyBlock, '/www/wwwroot/mm.microeco.net')
        assert.strictEqual(p2.changed, false, '重复配置须幂等')
        const nr = await N.autoConfigure({ vhostDir: path.join(envDir, 'no-nginx') })
        assert.strictEqual(typeof nr.ok, 'boolean', 'autoConfigure 须返回 Promise 结果对象')
        assert(N.VHOST_DIRS.includes('/etc/nginx/conf.d') && N.VHOST_DIRS.includes('/etc/nginx/sites-enabled'), '须兼容通用 Nginx 目录')
        // 运行时自愈：兼容 Node 零下载、安装包名随平台/arch 自适应、pm2 解释器配置存在
        const rt = await E.ensureNodeRuntime()
        assert.strictEqual(rt.ok, true)
        assert.strictEqual(rt.needed, false)
        assert(E.archiveName().includes('node-v' + E.NODE_VERSION))
        assert.strictEqual(typeof E.runtimeNodePath(), 'string')
        const eco = require('../../ecosystem.config.cjs')
        assert.strictEqual(eco.apps[0].name, 'matchmaking')
        assert.strictEqual(eco.apps[0].script, 'scripts/start.js')
        // 识别当前冒烟实例为本项目（/api/health + /api/meta.name）
        const health = await E.checkProjectHealth(port)
        assert.strictEqual(health.isProject, true, JSON.stringify(health))
        assert.strictEqual(E.npmInvocation(E.SERVER_DIR, ['run', 'test']).shell, false)
      } finally {
        try { fs.rmSync(envDir, { recursive: true, force: true }) } catch (e) {}
      }
    })
    await test('LBS 地图定位管理：城市种子/CRUD/Key 掩码/降级原点/模糊距离', async () => {
      const meta = await call('GET', '/geo/meta')
      assert.strictEqual(meta.status, 200)
      assert.strictEqual(meta.data.default_city, '成都')
      assert.strictEqual(meta.data.provider, 'amap')
      assert(meta.data.radius_options.includes(5))
      assert(meta.data.cities.length >= 300)
      assert(!JSON.stringify(meta.data).includes('amap_key'))
      assert.strictEqual((await call('GET', '/admin/geo/cities')).status, 401)
      const list = await call('GET', '/admin/geo/cities', undefined, tad)
      assert.strictEqual(list.status, 200)
      assert(list.data.items.length >= 300)
      const created = await call('POST', '/admin/geo/cities', { code: 'TEST-CITY', name: '测试城', province: '测试省', py: 'TCS', lat: 30.6, lng: 104.1, sort: 999 }, tad)
      assert.strictEqual(created.status, 201)
      assert.strictEqual(created.data.name, '测试城')
      assert.strictEqual((await call('POST', '/admin/geo/cities', { name: '脏坐标', lat: 999, lng: 0 }, tad)).status, 400, '脏坐标应拒绝')
      const updated = await call('PUT', '/admin/geo/cities/TEST-CITY', Object.assign({}, created.data, { enabled: 0 }), tad)
      assert.strictEqual(updated.data.enabled, 0)
      assert.strictEqual((await call('DELETE', '/admin/geo/cities/' + encodeURIComponent('成都'), undefined, tad)).status, 400, '兜底城市不可删')
      assert.strictEqual((await call('DELETE', '/admin/geo/cities/TEST-CITY', undefined, tad)).status, 200)
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const lbs = cfg.data.groups.find(g => g.key === 'lbs')
      assert(lbs && lbs.fields.some(f => f.key === 'amap_key' && f.type === 'password'))
      assert.strictEqual((await call('PUT', '/admin/config/map_provider', { value: 'bad' }, tad)).status, 400, '非法服务商应拒绝')
      assert.strictEqual((await call('PUT', '/admin/config/map_default_city', { value: '不存在的城市' }, tad)).status, 400, '未登记兜底城市应拒绝')
      assert.strictEqual((await call('PUT', '/admin/config/nearby_radius_options', { value: JSON.stringify([1, 3, 8]) }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/amap_key', { value: 'test-amap-key-1234567890' }, tad)).status, 200)
      const cfg2 = await call('GET', '/admin/config', undefined, tad)
      assert.strictEqual(cfg2.data.groups.find(g => g.key === 'lbs').fields.find(f => f.key === 'amap_key').value, '******')
      assert.strictEqual((await call('PUT', '/admin/config/amap_key', { value: '******' }, tad)).data.kept, true)
      assert.strictEqual((await call('PUT', '/admin/config/amap_key', { value: '' }, tad)).data.kept, true, '空输入应保留旧密钥')
      assert.strictEqual((await call('GET', '/admin/geo/test', undefined, tad)).data.key_configured, true)
      assert.strictEqual((await call('PUT', '/admin/config/amap_key', { value: '', clear: true }, tad)).status, 200, '显式清除才可清空密钥')
      assert.strictEqual((await call('PUT', '/admin/config/nearby_radius_options', { value: JSON.stringify([1, 3, 5, 10, 50]) }, tad)).status, 200)
      const t = await call('GET', '/admin/geo/test', undefined, tad)
      assert.strictEqual(t.status, 200)
      assert.strictEqual(t.data.key_configured, false)
      assert(t.data.cities_count >= 300)
      assert(t.data.center && t.data.center.city === '成都')
      // 未上报坐标的用户不再出现「请先授权定位」，自动降级到兜底城市中心且零精确坐标下发
      const before = await call('GET', '/discover/nearby?radius_km=50', undefined, tc)
      assert.strictEqual(before.status, 200, JSON.stringify(before.data))
      assert(!JSON.stringify(before.data).includes('请先授权定位'))
      assert(before.data.origin && before.data.origin.city === '成都' && before.data.origin.quality === 'default')
      assert.strictEqual(before.data.origin.lat, undefined)
      assert(before.data.radius_options && before.data.radius_options.includes(5))
      assert(!JSON.stringify(before.data.items).includes('distance_km'))
      const byCity = await call('GET', '/discover/nearby?radius_km=5&city=' + encodeURIComponent('成都'), undefined, tc)
      assert.strictEqual(byCity.status, 200)
      assert.strictEqual(byCity.data.origin.city, '成都')
      const ip = await call('GET', '/geo/ip-locate')
      assert.strictEqual(ip.status, 200)
      assert(ip.data.city && ip.data.quality)
      assert.strictEqual(ip.data.lat, undefined)
      // 用户不参与坐标上报：GPS 上传接口已移除，附近的人仅由服务端城市中心/IP 推导
      assert.strictEqual((await call('POST', '/profile/location', { lat: 30.65, lng: 104.06, source: 'gps' }, ta)).status, 404)
      const byOtherCity = await call('GET', '/discover/nearby?radius_km=50&city=' + encodeURIComponent('北京'), undefined, tc)
      assert.strictEqual(byOtherCity.status, 200)
      assert.strictEqual(byOtherCity.data.origin.city, '北京')
      assert.strictEqual(byOtherCity.data.origin.quality, 'manual')
      assert.strictEqual(byOtherCity.data.origin.lat, undefined)
      assert(!JSON.stringify(byOtherCity.data.items).includes('distance_km'))
      // 外部 IP/逆地理返回英文或拼音城市名时归一到后台中文城市库，绝不把 Beijing 之类透传到界面
      const geo = require('../src/services/geo')
      assert.strictEqual(geo.canonicalCity('Beijing'), '北京')
      assert.strictEqual(geo.canonicalCity('beijing'), '北京')
      assert.strictEqual(geo.canonicalCity('BJ'), '北京')
      assert.strictEqual(geo.canonicalCity('北京市'), '北京')
      assert.strictEqual(geo.canonicalCity('Atlantis'), '')
      const byPinyin = await call('GET', '/discover/nearby?radius_km=50&city=Beijing', undefined, tc)
      assert.strictEqual(byPinyin.data.origin.city, '北京')
      assert(!/^[A-Za-z\s]+$/.test(ip.data.city), 'IP 定位城市名不得为英文/拼音')
    })
    await test('基础信息减负字典 + 本地图片上传 + 白名单与真模糊', async () => {
      const meta = await call('GET', '/meta')
      assert.strictEqual(meta.status, 200)
      const o = meta.data.profile_options || {}
      assert(o.birth_years.length >= 40 && o.heights.length >= 50)
      assert(o.occupations && o.occupations['互联网/IT'] && o.occupations['互联网/IT'].includes('软件工程师'))
      assert(o.tags && o.tags.includes('读书'))
      assert(o.story_examples && o.story_examples.most_highlight.length >= 2)
      assert(o.max_photos >= 1 && o.photo_max_mb >= 1)
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const content = cfg.data.groups.find(g => g.key === 'content')
      assert(content && ['profile_occupation_options', 'profile_tag_options', 'profile_story_examples'].every(k => content.fields.some(f => f.key === k)))

      assert.strictEqual((await call('POST', '/upload', { dataUrl: 'data:text/plain;base64,YQ==' }, ta)).status, 400)
      const sharp = require('sharp')
      const raw = Buffer.alloc(400 * 400 * 3)
      for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) {
        const v = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 220 : 40
        const i = (y * 400 + x) * 3
        raw[i] = v; raw[i + 1] = v; raw[i + 2] = v
      }
      const png = await sharp(raw, { raw: { width: 400, height: 400, channels: 3 } }).png().toBuffer()
      const dataUrl = 'data:image/png;base64,' + png.toString('base64')
      assert.strictEqual((await call('POST', '/upload', { dataUrl })).status, 401)
      const up = await call('POST', '/upload', { dataUrl }, ta)
      assert.strictEqual(up.status, 201, JSON.stringify(up.data))
      assert(/^\/uploads\/[A-Za-z0-9._-]+$/.test(up.data.url))
      assert(up.data.width <= 1600 && up.data.size > 0)
      const img = await fetch('http://127.0.0.1:' + port + up.data.url)
      assert.strictEqual(img.status, 200)
      assert((img.headers.get('content-type') || '').includes('image/'))
      assert.strictEqual((await fetch('http://127.0.0.1:' + port + '/uploads/..%2F..%2Fpackage.json')).status, 404)
      const badUrl = await call('PUT', '/profile/mine', { photos: ['data:image/png;base64,AAAA'] }, ta)
      assert.strictEqual(badUrl.status, 400, '非白名单图片地址应拒绝')
      const okPhoto = await call('PUT', '/profile/mine', { photos: [up.data.url], photo_types: ['half'] }, ta)
      assert.strictEqual(okPhoto.status, 200)
      assert.strictEqual(okPhoto.data.profile.photos[0], up.data.url)
      assert.strictEqual(okPhoto.data.profile.photo_types[0], 'half')
      const blur = require('../src/services/blur')
      const bu = blur.blurUrl(up.data.url)
      const blurred = await fetch('http://127.0.0.1:' + port + bu)
      assert.strictEqual(blurred.status, 200)
      assert((blurred.headers.get('content-type') || '').includes('image/'))
      assert.strictEqual((await fetch('http://127.0.0.1:' + port + '/api/profile/blur?u=' + encodeURIComponent(up.data.url) + '&sig=bad')).status, 403)
    })
    await test('实名通过后自动回填空缺出生年份与性别，已有值不被覆盖', async () => {
      const d = await call('POST', '/auth/register', { phone: '13800006666', password: 'pass123456', nickname: '小周', agent_code: 'M0000024' })
      assert.strictEqual(d.status, 200, JSON.stringify(d.data))
      const td = d.data.token
      const before = await call('GET', '/profile/mine', undefined, td)
      assert.strictEqual(before.data.profile.birth_year, null)
      assert.strictEqual(before.data.profile.gender, 0)
      const idNo = idCard('51010019920815001')
      const v = await call('POST', '/profile/verifications', { type: 'realname', real_name: '周敏', id_no: idNo, material_url: await uploadMaterial(td) }, td)
      assert.strictEqual(v.status, 201)
      assert.strictEqual(v.data.status, 'approved', JSON.stringify(v.data))
      const after = await call('GET', '/profile/mine', undefined, td)
      assert.strictEqual(after.data.profile.birth_year, 1992)
      assert.strictEqual(after.data.profile.gender, 1)
      assert(after.data.profile.badges.some(b => b.type === 'realname'))
      assertNoContact(v.data, '实名认证结果')
      // 手动改过的值不被二次实名覆盖
      assert.strictEqual((await call('PUT', '/profile/mine', { birth_year: 1992, gender: 1 }, td)).status, 200)
      const v2 = await call('POST', '/profile/verifications', { type: 'realname', real_name: '周敏', id_no: idNo, material_url: await uploadMaterial(td) }, td)
      assert.strictEqual(v2.data.status, 'approved')
      const after2 = await call('GET', '/profile/mine', undefined, td)
      assert.strictEqual(after2.data.profile.birth_year, 1992)
      assert.strictEqual(after2.data.profile.gender, 1)
    })
    await test('认证材料 OCR：本地离线识别证件并自动实名回填，明文身份证不落库', async () => {
      const reg = await call('POST', '/auth/register', { phone: '13800008888', password: 'pass123456', nickname: '小王', agent_code: 'M0000024' })
      assert.strictEqual(reg.status, 200, JSON.stringify(reg.data))
      const tocr = reg.data.token
      const E = require('../../scripts/lib/env')
      assert.strictEqual(E.verifyOcr().ok, true)
      assert.deepStrictEqual(E.checkDeps(E.SERVER_DIR, ['tesseract.js/package.json', '@tesseract.js-data/chi_sim/package.json']), [])
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const prov = cfg.data.groups.find(g => g.key === 'providers')
      assert(prov && prov.fields.some(f => f.key === 'provider_ocr_enabled' && f.value === '1'))

      const idNo = idCard('51010019930815002')
      const sharp = require('sharp')
      const svg = `<svg width="900" height="320" xmlns="http://www.w3.org/2000/svg"><rect width="900" height="320" fill="#fff"/>
        <text x="40" y="70" font-family="SimHei,Arial" font-size="44" fill="#000">姓名 王芳</text>
        <text x="40" y="140" font-family="SimHei,Arial" font-size="44" fill="#000">性别 女 民族 汉</text>
        <text x="40" y="210" font-family="SimHei,Arial" font-size="44" fill="#000">出生 1993年8月15日</text>
        <text x="40" y="280" font-family="SimHei,Arial" font-size="40" fill="#000">公民身份号码 ${idNo}</text></svg>`
      const png = await sharp(Buffer.from(svg)).png().toBuffer()
      const up = await call('POST', '/upload', { dataUrl: 'data:image/png;base64,' + png.toString('base64') }, tocr)
      assert.strictEqual(up.status, 201)
      const ocr = await call('POST', '/profile/ocr', { url: up.data.url, type: 'realname' }, tocr)
      assert.strictEqual(ocr.status, 200)
      assert.strictEqual(ocr.data.ok, true, JSON.stringify(ocr.data))
      assert.strictEqual(ocr.data.engine, 'local')
      assert.strictEqual(ocr.data.fields.id_no, idNo)
      assert.strictEqual(ocr.data.fields.real_name, '王芳')
      assert.strictEqual(ocr.data.fields.birth_year, 1993)
      assert.strictEqual(ocr.data.fields.gender, 2)
      assert.strictEqual(ocr.data.fields.id_valid, true)

      // 仅上传材料即可由 OCR 辅助完成实名，出生年份与性别自动回填
      const v = await call('POST', '/profile/verifications', { type: 'realname', material_url: up.data.url }, tocr)
      assert.strictEqual(v.status, 201)
      assert.strictEqual(v.data.status, 'approved', JSON.stringify(v.data))
      assert.strictEqual(v.data.real_name, '王芳')
      assert.strictEqual(v.data.ocr_status, 'done')
      assert.strictEqual(v.data.ocr.fields.id_no, undefined, 'OCR 明文身份证不得回显')
      assertNoContact(v.data, 'OCR 认证结果')
      const prof = await call('GET', '/profile/mine', undefined, tocr)
      assert.strictEqual(prof.data.profile.birth_year, 1993)
      assert.strictEqual(prof.data.profile.gender, 2)
      assert(prof.data.profile.badges.some(b => b.type === 'realname'))
      const row = require('../src/db').get('SELECT ocr_fields FROM verifications WHERE id=?', [v.data.id])
      assert(!String(row.ocr_fields).includes(idNo), 'OCR 明文身份证不得落库')

      // 后台关闭 OCR 时转人工复核，不阻断认证提交
      assert.strictEqual((await call('PUT', '/admin/config/provider_ocr_enabled', { value: '0' }, tad)).status, 200)
      const off = await call('POST', '/profile/ocr', { url: up.data.url, type: 'realname' }, tocr)
      assert.strictEqual(off.data.status, 'disabled')
      assert.strictEqual((await call('PUT', '/admin/config/provider_ocr_enabled', { value: '1' }, tad)).status, 200)
    })
    await test('对象存储 OSS 与第三方服务全参数化：状态/掩码/缺参诊断/降级兜底', async () => {
      const E = require('../../scripts/lib/env')
      assert.strictEqual(E.verifyOss().ok, true)
      const cfg = await call('GET', '/admin/config', undefined, tad)
      const ossGroup = cfg.data.groups.find(g => g.key === 'oss')
      assert(ossGroup && ossGroup.fields.length >= 8)
      assert(ossGroup.fields.some(f => f.key === 'oss_secret_key' && f.type === 'password'))
      const provGroup = cfg.data.groups.find(g => g.key === 'providers')
      for (const k of ['provider_sms_provider', 'provider_sms_access_key_secret', 'provider_pay_app_id', 'provider_ocr_provider', 'provider_realname_provider', 'provider_virtual_phone_key']) {
        assert(provGroup.fields.some(f => f.key === k), '缺少第三方参数 ' + k)
      }
      const st = await call('GET', '/admin/oss/status', undefined, tad)
      assert.strictEqual(st.status, 200)
      assert.strictEqual(st.data.provider, 'local')
      assert.strictEqual(st.data.configured, false)
      assert.strictEqual(st.data.synced, false)
      const probeLocal = await call('POST', '/admin/oss/probe', {}, tad)
      assert.strictEqual(probeLocal.data.ok, true)
      assert.strictEqual((await call('POST', '/admin/oss/sync', {}, tad)).data.ok, false, '本地模式不应同步 OSS')
      const pv = await call('GET', '/admin/providers', undefined, tad)
      assert(pv.data.items.length >= 12)
      assert(pv.data.items.some(p => p.key === 'oss' && p.mode === 'local'))
      assert(pv.data.items.some(p => p.key === 'ocr' && p.mode === 'local'))
      assert.strictEqual((await call('PUT', '/admin/config/oss_provider', { value: 'aws' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/config/oss_path_prefix', { value: '../evil' }, tad)).status, 400)
      assert.strictEqual((await call('PUT', '/admin/config/oss_provider', { value: 'aliyun' }, tad)).status, 200)
      const miss = await call('GET', '/admin/providers', undefined, tad)
      const ossDiag = miss.data.items.find(p => p.key === 'oss')
      assert.strictEqual(ossDiag.configured, false)
      assert(ossDiag.missing.includes('Bucket') && ossDiag.missing.includes('AccessKey ID'))
      // 状态/检测直通参数设置处：每项都带归位页签、字段定位与待补键
      assert(ossDiag.missing_keys.includes('oss_bucket') && ossDiag.config_tab === 'oss')
      const mapDiag = miss.data.items.find(p => p.key === 'map')
      assert.strictEqual(mapDiag.config_tab, 'lbs')
      assert(mapDiag.config_keys.includes('amap_key') && mapDiag.config_keys.includes('tencent_map_key'))
      assert.strictEqual(miss.data.items.find(p => p.key === 'pay').config_tab, 'payment')
      assert.strictEqual(miss.data.items.find(p => p.key === 'oauth').config_tab, 'oauth')
      for (const k of ['occupation', 'asset']) {
        const man = miss.data.items.find(p => p.key === k)
        assert.strictEqual(man.config_tab, '')
        assert.strictEqual(man.missing.length, 0)
      }
      assert.strictEqual((await call('PUT', '/admin/config/oss_bucket', { value: 'mm-test' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/oss_access_key', { value: 'AK-TEST-123' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/oss_secret_key', { value: 'SK-TEST-456' }, tad)).status, 200)
      const cfg2 = await call('GET', '/admin/config', undefined, tad)
      const ossFields = cfg2.data.groups.find(g => g.key === 'oss').fields
      assert.strictEqual(ossFields.find(f => f.key === 'oss_access_key').value, '******')
      assert.strictEqual(ossFields.find(f => f.key === 'oss_secret_key').value, '******')
      assert.strictEqual((await call('PUT', '/admin/config/oss_secret_key', { value: '******' }, tad)).data.kept, true)
      const ready = await call('GET', '/admin/oss/status', undefined, tad)
      assert.strictEqual(ready.data.configured, true)
      assert.strictEqual(ready.data.object_key_example, 'matchmaking/uploads/example.webp')
      assert.strictEqual((await call('POST', '/admin/providers/probe/oss', {}, tad)).data.provider, 'aliyun')
      assert.strictEqual((await call('PUT', '/admin/config/oss_provider', { value: 'local' }, tad)).status, 200)
      assert.strictEqual((await call('GET', '/admin/oss/status', undefined, tad)).data.configured, false)
      // 地图与短信服务商参数化：缺参诊断 + 自动兜底，未配置绝不外呼
      assert.strictEqual((await call('PUT', '/admin/config/map_provider', { value: 'tencent' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/tencent_map_key', { value: 'TMK-TEST-789' }, tad)).status, 200)
      const meta = await call('GET', '/geo/meta')
      assert.strictEqual(meta.data.provider, 'tencent')
      assert(!JSON.stringify(meta.data).includes('TMK-TEST-789'))
      assert.strictEqual((await call('PUT', '/admin/config/provider_sms_provider', { value: 'aliyun' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/provider_sms_enabled', { value: '1' }, tad)).status, 200)
      const sms = await call('POST', '/auth/sms-code', { phone: '13800001111' })
      assert.strictEqual(sms.data.available, false)
      assert(sms.data.missing && sms.data.missing.includes('短信签名'))
      const smsDiag = (await call('GET', '/admin/providers', undefined, tad)).data.items.find(p => p.key === 'sms')
      assert.strictEqual(smsDiag.provider, 'aliyun')
      assert.strictEqual(smsDiag.provider_label, '阿里云')
      assert(smsDiag.missing.length > 0)
      assert.strictEqual(smsDiag.config_tab, 'providers')
      assert.strictEqual(smsDiag.config_prefix, 'provider_sms_')
      assert(smsDiag.missing_keys.includes('provider_sms_sign_name'))
      assert.strictEqual((await call('PUT', '/admin/config/provider_sms_enabled', { value: '0' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/provider_sms_provider', { value: 'custom' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/map_provider', { value: 'amap' }, tad)).status, 200)
      assert.strictEqual((await call('PUT', '/admin/config/tencent_map_key', { value: '' }, tad)).status, 200)
    })
    await test('审计加固回归：CRM 归属隔离 / 模糊签名不可篡改 / OCR 明文不落库 / 驳回冲正手续费 / OSS 路径解析', async () => {
      const { all, run } = require('../src/db')
      // 红娘工作台数据归属隔离
      const crm1 = (await call('GET', '/match/workbench/crm?size=100', undefined, tm1)).data.items.map(x => x.user_id)
      const crm2 = (await call('GET', '/match/workbench/crm?size=100', undefined, tm2)).data.items.map(x => x.user_id)
      assert(crm1.length > 0, '红娘1应有名下相亲者')
      assert(!crm1.some(id => crm2.includes(id)), '不同红娘的 CRM 名单不得重叠')
      const forbid = await call('PUT', '/match/workbench/crm/' + crm1[0], { note: '越权修改' }, tm2)
      assert.strictEqual(forbid.status, 403, '不得修改其他红娘名下相亲者')
      assert.strictEqual((await call('GET', '/match/workbench/crm?size=100', undefined, tad)).status, 200, '管理员可查看全站')

      // 模糊图签名绑定参数/有效期/用户，私网 IPv6 一律拒绝
      const blur = require('../src/services/blur')
      assert.strictEqual(blur.safeUrl('http://[::1]/a.png'), null)
      assert.strictEqual(blur.safeUrl('http://[::ffff:127.0.0.1]/a.png'), null)
      assert.strictEqual(blur.safeUrl('http://[fc00::1]/a.png'), null)
      assert.strictEqual(blur.safeUrl('https://example.com/a.png') !== null, true)
      const mat = await uploadMaterial(ta)
      const addr = new URL(mat, 'http://127.0.0.1:' + port)
      const params = { u: addr.pathname, s: 240, b: 14, e: Math.floor(Date.now() / 1000) + 600, uid: '' }
      const okSig = blur.sign(params)
      const q = new URLSearchParams(Object.assign({}, params, { sig: okSig }))
      assert.strictEqual((await fetch('http://127.0.0.1:' + port + '/api/profile/blur?' + q.toString())).status, 200)
      const tampered = new URLSearchParams(Object.assign({}, params, { b: 4, sig: okSig }))
      assert.strictEqual((await fetch('http://127.0.0.1:' + port + '/api/profile/blur?' + tampered.toString())).status, 403)
      const expired = new URLSearchParams(Object.assign({}, params, { e: Math.floor(Date.now() / 1000) + 99999, sig: okSig }))
      assert.strictEqual((await fetch('http://127.0.0.1:' + port + '/api/profile/blur?' + expired.toString())).status, 403)

      // OCR 全文绝不落明文身份证
      const ocrRows = all('SELECT ocr_text FROM verifications WHERE ocr_text IS NOT NULL')
      assert(ocrRows.length > 0)
      for (const r of ocrRows) assert(!/\b\d{17}[\dXx]\b/.test(r.ocr_text), 'OCR 全文泄漏明文身份证')

      // 提现驳回同步冲正手续费台账
      run("INSERT INTO commissions(id,agent_id,from_user_id,order_id,amount_cents,platform_fee_cents,net_cents,rate,kind,level,created_at) VALUES('cm_revert_test',?,'', '',1000,0,1000,0,'subagent_join',1,?)",
        [getM2Id(), new Date().toISOString()])
      const wd = await call('POST', '/match/workbench/withdrawals',
        { amount_cents: 1000, channel: 'wechat', account: 'wx_m2_revert', real_name: '陈老师' }, tm2)
      assert.strictEqual(wd.status, 201, JSON.stringify(wd.data))
      assert.strictEqual((await call('POST', '/admin/withdrawals/' + wd.data.id + '/review', { decision: 'rejected' }, tad)).status, 200)
      const led = all("SELECT amount FROM platform_fees WHERE kind='withdraw_fee' AND ref_id IN (?,?)", [wd.data.id, wd.data.id + ':revert'])
      assert.strictEqual(led.length, 2)
      assert.strictEqual(led.reduce((s, x) => s + Number(x.amount), 0), 0, '驳回后手续费台账应净额归零')

      // OSS 静态挂载下文件名解析不依赖 req.params
      const oss = require('../src/services/oss')
      assert.strictEqual(oss.uploadNameOf({ path: '/abc.webp' }), 'abc.webp')
      assert.strictEqual(oss.uploadNameOf({ path: '/a/b.webp' }), '')
      assert.strictEqual(oss.uploadNameOf({ path: '/..%2Fpackage.json' }), '../package.json')
      assert.strictEqual(oss.objectKey('../package.json'), '', '路径穿越文件名不得生成对象键')

      function getM2Id() {
        return all('SELECT id FROM users WHERE phone=?', ['13900000001'])[0].id
      }
    })
    await test('红娘面约见流程跟踪：全量节点流水 + 取消原因 + 三段超时兜底 + 不涉及资金', async () => {
      const db = require('../src/db')
      const access = require('../src/services/access')
      const cfg0 = await call('GET', '/admin/config', undefined, tad)
      const arrGroup = cfg0.data.groups.find(g => g.key === 'arrangement')
      assert(arrGroup, '后台应归位「红娘面约见」设置组')
      assert.deepStrictEqual(arrGroup.fields.map(f => f.key).sort(),
        ['arrangement_confirm_timeout_hours', 'arrangement_meet_timeout_hours', 'arrangement_schedule_timeout_hours'])
      assert.strictEqual(arrGroup.fields.find(f => f.key === 'arrangement_confirm_timeout_hours').value, '24')
      const past = new Date(Date.now() - 60000).toISOString()
      let seq = 0
      function freshInterest() {
        const id = 'it_flow_' + (++seq) + '_' + Date.now()
        db.run("INSERT INTO interests(id,from_user,to_user,status,note,created_at,updated_at) VALUES(?,?,?,'pending','',?,?)",
          [id, ua, ub, past, past])
        return id
      }
      function closeNodes(id) {
        return db.all('SELECT node,source FROM date_arrangement_logs WHERE arrangement_id=? ORDER BY created_at ASC, rowid ASC', [id])
      }

      // ① 待确认超时自动关闭：节点流水、通知、状态与兴趣单同步收敛
      const it1 = freshInterest()
      const a1 = await call('POST', '/match/workbench/arrangements', { interest_id: it1 }, tm1)
      assert.strictEqual(a1.status, 201)
      assert.strictEqual(a1.data.status, 'pending')
      assert.strictEqual(a1.data.close_stage, 'confirm')
      assert(a1.data.close_due_at, '待确认阶段应有超时截止时刻')
      assert(a1.data.current_hint.includes('待双方红娘确认'))
      assert.deepStrictEqual(closeNodes(a1.data.id).map(x => x.node), ['created'])
      assert.strictEqual((await call('GET', '/access/arrangements', undefined, ta)).data.items.find(x => x.id === a1.data.id).logs.length, 1)
      assert.strictEqual((await call('GET', '/match/workbench/arrangements', undefined, tm2)).data.items.find(x => x.id === a1.data.id).current_hint.includes('待双方红娘确认'), true)
      const feesBefore = db.get('SELECT COUNT(*) AS n FROM platform_fees').n
      db.run('UPDATE date_arrangements SET close_due_at=? WHERE id=?', [past, a1.data.id])
      assert.strictEqual(access.expireArrangements(), 1)
      const a1After = db.get('SELECT * FROM date_arrangements WHERE id=?', [a1.data.id])
      assert.strictEqual(a1After.status, 'cancelled')
      assert.strictEqual(a1After.auto_closed, 1)
      assert.strictEqual(a1After.cancel_source, 'timeout_confirm')
      assert(a1After.cancel_reason.includes('确认超时'))
      assert.strictEqual(a1After.close_stage, '')
      assert.strictEqual(db.get('SELECT status FROM interests WHERE id=?', [it1]).status, 'declined')
      assert(closeNodes(a1.data.id).some(x => x.node === 'timeout_closed' && x.source === 'timeout'))
      const n1 = await call('GET', '/notifications', undefined, ta)
      assert(n1.data.items.some(n => n.type === 'arrangement_auto_closed' && n.ref_id === a1.data.id))
      assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM platform_fees').n, feesBefore, '红娘面约见超时不得产生资金台账')

      // ② 已确认待排期超时自动关闭 + 重复确认防重入
      const it2 = freshInterest()
      const a2 = await call('POST', '/match/workbench/arrangements', { interest_id: it2 }, tm1)
      const c2 = await call('POST', '/match/workbench/arrangements/' + a2.data.id + '/confirm', { decision: 'confirmed' }, tm2)
      assert.strictEqual(c2.data.status, 'confirmed')
      assert.strictEqual(c2.data.close_stage, 'schedule')
      assert.strictEqual((await call('POST', '/match/workbench/arrangements/' + a2.data.id + '/confirm', { decision: 'confirmed' }, tm2)).status, 409)
      db.run('UPDATE date_arrangements SET close_due_at=? WHERE id=?', [past, a2.data.id])
      assert.strictEqual(access.expireArrangements(), 1)
      const a2After = db.get('SELECT * FROM date_arrangements WHERE id=?', [a2.data.id])
      assert.strictEqual(a2After.cancel_source, 'timeout_schedule')
      assert(closeNodes(a2.data.id).some(x => x.node === 'mm_confirmed'))
      assert(closeNodes(a2.data.id).some(x => x.node === 'timeout_closed'))

      // ③ 已排期见面时间起超时自动结单（不涉及资金）
      const it3 = freshInterest()
      const a3 = await call('POST', '/match/workbench/arrangements', { interest_id: it3 }, tm1)
      assert.strictEqual((await call('POST', '/match/workbench/arrangements/' + a3.data.id + '/confirm', { decision: 'confirmed' }, tm2)).status, 200)
      const sch3 = await call('POST', '/match/workbench/arrangements/' + a3.data.id + '/schedule',
        { meeting_at: '2026-12-30 14:00', meeting_place: '成都太古里' }, tm1)
      assert.strictEqual(sch3.data.status, 'scheduled')
      assert.strictEqual(sch3.data.close_stage, 'meet')
      assert(sch3.data.close_due_at.startsWith('2027-01-02T'), '超时结单截止应按见面时间 + 72h 推导')
      assert(closeNodes(a3.data.id).some(x => x.node === 'scheduled'))
      db.run('UPDATE date_arrangements SET close_due_at=? WHERE id=?', [past, a3.data.id])
      assert.strictEqual(access.expireArrangements(), 1)
      const a3After = db.get('SELECT * FROM date_arrangements WHERE id=?', [a3.data.id])
      assert.strictEqual(a3After.status, 'met')
      assert.strictEqual(a3After.auto_closed, 1)
      assert.strictEqual(db.get('SELECT status FROM interests WHERE id=?', [it3]).status, 'met')
      assert(closeNodes(a3.data.id).some(x => x.node === 'timeout_met'))
      const n3 = await call('GET', '/notifications', undefined, tb)
      assert(n3.data.items.some(n => n.type === 'arrangement_auto_met' && n.ref_id === a3.data.id))
      assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM platform_fees').n, feesBefore)

      // ④ 红娘主动取消留痕，取消后不可再记录反馈
      const it4 = freshInterest()
      const a4 = await call('POST', '/match/workbench/arrangements', { interest_id: it4 }, tm1)
      const cancel4 = await call('POST', '/match/workbench/arrangements/' + a4.data.id + '/cancel', { reason: '双方时间暂不合适' }, tm1)
      assert.strictEqual(cancel4.data.status, 'cancelled')
      assert.strictEqual(cancel4.data.cancel_source, 'matchmaker')
      assert.strictEqual(cancel4.data.cancel_reason, '双方时间暂不合适')
      assert(closeNodes(a4.data.id).some(x => x.node === 'cancelled'))
      assert.strictEqual((await call('POST', '/match/workbench/arrangements/' + a4.data.id + '/finish', { feedback: '补录' }, tm1)).status, 409)
      assert.strictEqual((await call('GET', '/admin/arrangements', undefined, tad)).data.items.length >= 5, true)

      // ⑤ 后台 0=不自动处理：无超时截止且超时扫描不误关
      assert.strictEqual((await call('PUT', '/admin/config/arrangement_confirm_timeout_hours', { value: '0' }, tad)).status, 200)
      const it5 = freshInterest()
      const a5 = await call('POST', '/match/workbench/arrangements', { interest_id: it5 }, tm1)
      assert.strictEqual(a5.data.close_due_at, '')
      assert.strictEqual(access.expireArrangements(), 0)
      assert.strictEqual(db.get('SELECT status FROM date_arrangements WHERE id=?', [a5.data.id]).status, 'pending')
      assert.strictEqual((await call('PUT', '/admin/config/arrangement_confirm_timeout_hours', { value: '24' }, tad)).status, 200)
    })
    await test('个人中心与红娘工作台待办/收益概览：只给可行动项、职能归位、零联系信息', async () => {
      // 相亲者待办与礼遇值换算
      // 冒烟后段 A 已升级为红娘，C 保持相亲者身份
      const st = await call('GET', '/auth/todos', undefined, tc)
      assert.strictEqual(st.status, 200)
      assert(Array.isArray(st.data.todos))
      assert(st.data.credits && typeof st.data.credits.can_view === 'number', JSON.stringify(st.data).slice(0, 400))
      assert.strictEqual(st.data.credits.can_view, Math.floor((st.data.credits.balance || 0) / (st.data.credits.view_cost || 1)))
      assert(st.data.signin && typeof st.data.signin.points === 'number')
      for (const t of st.data.todos) {
        assert(t.key && t.label && t.link && t.detail && t.cta && ['high', 'normal'].includes(t.level))
      }
      assertNoContact(st.data, '相亲者待办概览')
      // 待办排序：高优先级在前
      const levels = st.data.todos.map(t => t.level === 'high' ? 0 : 1)
      assert.deepStrictEqual(levels, levels.slice().sort((a, b) => a - b))

      // 红娘工作台概览：待办计数、收益与相亲团摘要一致
      const mo = await call('GET', '/match/workbench/overview', undefined, tm1)
      assert.strictEqual(mo.status, 200)
      assert(Array.isArray(mo.data.todos))
      assert(mo.data.earnings && mo.data.circle)
      const dist = await call('GET', '/auth/distribution', undefined, tm1)
      assert.strictEqual(mo.data.earnings.available_cents, dist.data.available_cents)
      assert.strictEqual(mo.data.earnings.total_cents, dist.data.total_cents)
      assert.strictEqual(mo.data.circle.seekers, dist.data.seekers)
      assert.strictEqual(mo.data.circle.subagents, dist.data.subagents)
      assertNoContact(mo.data, '红娘工作台概览')
      assert.strictEqual((await call('GET', '/match/workbench/overview', undefined, tc)).status, 403, '相亲者不得访问红娘工作台概览')

      // 职能归位：CDK 发放与活动发布仍由后台管理，工作台只保留红娘日常作业
      const act = await call('POST', '/match/activities', { title: '后台统一活动', city: '成都', address: '太古里', capacity: 20 }, tad)
      assert.strictEqual(act.status, 201)
      const list = await call('GET', '/match/activities')
      assert(list.data.items.some(a => a.title === '后台统一活动'))
    })
    await test('行业亮点融入：诚信档案/反诈边界/跟进过程/活动互选闭环/可解释理由', async () => {
      const db = require('../src/db')
      const fusion = require('../src/services/fusion')
      // ① 诚信档案：逐项核验状态、方式、官方红娘核验与安全边界，零敏感泄漏
      const trustView = await call('GET', '/profile/' + ua, undefined, tm1)
      assert.strictEqual(trustView.status, 200)
      assert(trustView.data.trust && trustView.data.trust.checks.length >= 7)
      assert.strictEqual(trustView.data.trust.level_label, '已实名核验')
      const rn = trustView.data.trust.checks.find(c => c.key === 'realname')
      assert.strictEqual(rn.status, 'approved')
      assert(rn.method.includes('复核'))
      assert(trustView.data.trust.official_agent && trustView.data.trust.official_agent.invite_code)
      assert(trustView.data.trust.safety_tips.some(t => t.includes('不提供投资理财')))
      assertNoContact(trustView.data.trust, '诚信档案')
      assert(!JSON.stringify(trustView.data.trust).includes('material_url'))
      assert(!JSON.stringify(trustView.data.trust).includes('id_no_mask'))
      const cTrust = await call('GET', '/profile/' + uc, undefined, tc)
      assert.strictEqual(cTrust.data.trust.level, 'basic', '未实名相亲者为基础资料等级')

      // ② 可解释理由：C 端只给等级与理由无分数；红娘端有推荐语与破冰话题
      const fresh = await call('POST', '/auth/register', { phone: '13900000998', password: 'pass123456', nickname: '理由测试', agent_code: 'M0000024' })
      assert.strictEqual(fresh.status, 200)
      const freshId = fresh.data.user.id
      const brief = fusion.brief(uc, freshId)
      assert(brief && Array.isArray(brief.reasons) && brief.reasons.length)
      assert.strictEqual(brief.score, undefined, 'C 端不得下发融合度分数')
      const full = fusion.full(uc, freshId)
      assert(full.recommendation.includes('推荐理由') && Array.isArray(full.icebreakers))
      assert(full.analysis && Array.isArray(full.analysis.common_points) && Array.isArray(full.analysis.differences))
      assert.strictEqual(full.analysis.dimensions.length, 5)
      const unlockedBrief = fusion.brief(uc, freshId, { unlocked: true })
      assert(Array.isArray(unlockedBrief.differences) && Array.isArray(unlockedBrief.common_points), '解锁后应给共同点与可沟通差异')
      assert.strictEqual(unlockedBrief.score, undefined, 'C 端不得下发融合度分数')
      assert(!/扣分|不合适|不匹配/.test(JSON.stringify(unlockedBrief.differences)), '差异措辞须中性')
      const cView = await call('GET', '/profile/' + freshId, undefined, tc)
      assert.strictEqual(cView.status, 200)
      assert(cView.data.trust)
      assert(cView.data.fusion && Array.isArray(cView.data.fusion.reasons), 'C 端两位相亲者之间应返回可解释理由')
      assert.strictEqual(cView.data.fusion.score, undefined, 'C 端不得下发融合度分数')
      assert.deepStrictEqual(cView.data.fusion.differences, [], '未解锁不下发对方标签差异')
      const mmView = await call('GET', '/profile/' + freshId, undefined, tm1)
      assert.strictEqual(mmView.data.fusion, null, '红娘视角不下发 C 端融合度等级')

      // ③ 红娘跟进过程化：小计留痕、下次跟进时间、筛选与待办联动
      const badFu = await call('POST', '/match/workbench/crm/' + uc + '/followups', { summary: '1' }, tm1)
      assert.strictEqual(badFu.status, 400)
      assert.strictEqual((await call('POST', '/match/workbench/crm/' + uc + '/followups', { summary: '电话沟通择偶要求' }, tm2)).status, 403)
      const fu = await call('POST', '/match/workbench/crm/' + uc + '/followups',
        { summary: '电话沟通择偶要求，约定周末面谈', next_at: new Date(Date.now() - 60000).toISOString() }, tm1)
      assert.strictEqual(fu.status, 201)
      const crmDue = await call('GET', '/match/workbench/crm?due=today', undefined, tm1)
      const row = crmDue.data.items.find(x => x.user_id === uc)
      assert(row && row.followups.some(f => f.summary.includes('电话沟通')))
      assert.strictEqual((await call('GET', '/match/workbench/crm?due=today', undefined, tm2)).data.items.some(x => x.user_id === uc), false, '归属隔离')
      const ov = await call('GET', '/match/workbench/overview', undefined, tm1)
      assert(ov.data.todos.some(t => t.key === 'crm_followup' && t.count >= 1))

      // ④ 线下活动闭环：报名 → 签到 → 互选 → 红娘建中意单并回访 → 待办消项
      const feesBefore = db.get('SELECT COUNT(*) AS n FROM platform_fees').n
      const act = await call('POST', '/match/activities',
        { title: '行业亮点验证场', city: '成都', address: '太古里', start_at: '2026-01-01 10:00', capacity: 10 }, tad)
      assert.strictEqual(act.status, 201)
      const aid = act.data.id
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/signup', {}, tc)).status, 200)
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/signup', {}, tb)).status, 200)
      const myList = await call('GET', '/match/activities', undefined, tc)
      assert.strictEqual(myList.data.items.find(a => a.id === aid).signed, true, '报名状态应按当前用户返回')
      assert.strictEqual((await call('GET', '/match/activities', undefined, tad)).data.items.find(a => a.id === aid).signed, false)
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/checkin', {}, tc)).status, 200)
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/checkin', {}, tb)).status, 200)
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/heart', { target_id: ub }, tc)).status, 200)
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/heart', { target_id: uc }, tb)).status, 200)
      const detail = await call('GET', '/match/activities/' + aid, undefined, tm1)
      assert.strictEqual(detail.data.activity.checkin_count, 2)
      assert.strictEqual(detail.data.mutual.length, 1)
      assert.strictEqual(detail.data.mutual[0].followed_up, false)
      const ov2 = await call('GET', '/match/workbench/overview', undefined, tm1)
      assert(ov2.data.todos.some(t => t.key === 'activity_mutual'))
      const fuAct = await call('POST', '/match/activities/' + aid + '/followup', { user_a: uc, user_b: ub }, tm1)
      assert.strictEqual(fuAct.status, 200)
      assert.strictEqual(fuAct.data.mutual[0].followed_up, true)
      assert(db.get('SELECT 1 FROM interests WHERE from_user=? AND to_user=?', [uc, ub]), '互选建联应生成中意单衔接约见')
      const nt = await call('GET', '/notifications', undefined, tc)
      assert(nt.data.items.some(n => n.type === 'activity_mutual' && n.ref_id === aid))
      assert.strictEqual((await call('POST', '/match/activities/' + aid + '/followup', { user_a: uc, user_b: ub }, tm1)).status, 404, '同组不可重复回访')
      assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM platform_fees').n, feesBefore, '活动互选闭环不产生资金台账')
    })
    await test('红娘仅查看自己相亲团资料完整度与核心资料（归属隔离）', async () => {
      const own = await call('GET', '/match/workbench/circle/' + ua + '/profile', undefined, tm1)
      assert.strictEqual(own.status, 200)
      assert.strictEqual(typeof own.data.completeness, 'number')
      assert(Array.isArray(own.data.missing))
      assert(own.data.trust && Array.isArray(own.data.trust.checks))
      assert(own.data.user_id === ua && own.data.crm)
      assert.strictEqual(own.data.fusion, null, '红娘视角不下发 C 端融合度等级')
      assert(!JSON.stringify(own.data).includes('id_no'))
      assert(!JSON.stringify(own.data).includes('material_url'))
      assert(!own.data.phone, '资料详情不额外下发联系方式')
      const other = await call('GET', '/match/workbench/circle/' + ua + '/profile', undefined, tm2)
      assert.strictEqual(other.status, 403, '非归属红娘不得查看他人团成员资料')
      assert.strictEqual((await call('GET', '/match/workbench/circle/' + uc + '/profile', undefined, tm2)).status, 403)
      assert.strictEqual((await call('GET', '/match/workbench/circle/' + uc + '/profile', undefined, tm1)).status, 200)
      const ownView = await call('GET', '/profile/' + ua, undefined, tm1)
      assert.strictEqual(ownView.data.locked, false)
      const crossView = await call('GET', '/profile/' + ua, undefined, tm2)
      assert.strictEqual(crossView.data.locked, true, '非归属红娘完整资料权限应收敛为脱敏摘要')
      assert(crossView.data.fusion === null)
    })
    await test('红娘榜单与等级：综合分权重自动升降/同城全站/纯荣誉不改佣金/无敏感泄漏', async () => {
      const db = require('../src/db')
      const rankings = require('../src/services/rankings')
      const anon = await call('GET', '/match/rankings')
      assert.strictEqual(anon.status, 200)
      assert.strictEqual(anon.data.enabled, true)
      assert(anon.data.items.length >= 2, '应至少有两名上榜红娘')
      assert.strictEqual(anon.data.tiers.length, 4)
      assert(anon.data.items.every((x, i, arr) => i === 0 || arr[i - 1].score >= x.score), '榜单按综合分倒序')
      assertNoContact(anon.data, '红娘榜单')
      assert(!JSON.stringify(anon.data).includes('credit_balance'))
      assert(!JSON.stringify(anon.data).includes('commission'))
      const recalc = await call('POST', '/admin/rank/recalc', {}, tad)
      assert.strictEqual(recalc.status, 200)
      assert.strictEqual(recalc.data.count, db.get("SELECT COUNT(*) AS n FROM users WHERE role='matchmaker' AND status='active'").n)
      const me = await call('GET', '/match/rankings/me', undefined, tm1)
      assert.strictEqual(me.status, 200)
      assert(me.data.badge && me.data.badge.rank >= 1 && me.data.badge.level_name)
      assert.strictEqual(me.data.badge.user_id, M1.data.user.id)
      // 后台改权重/阈值即时重算；纯荣誉不影响资金台账与佣金比例
      const feesBefore = db.get('SELECT COUNT(*) AS n FROM platform_fees').n
      const oldMin = db.get("SELECT value FROM config WHERE key='rank_level2_min'").value
      assert.strictEqual((await call('PUT', '/admin/config/rank_level1_min', { value: '50' }, tad)).status, 400, '等级阈值须逐档递增')
      const put = await call('PUT', '/admin/config/rank_level2_min', { value: '1' }, tad)
      assert.strictEqual(put.status, 200, JSON.stringify(put.data))
      const after = rankings.ofUser(M1.data.user.id)
      assert(after.level_index >= 2 && after.score >= 1, '降低第二档门槛后应自动升级')
      assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM platform_fees').n, feesBefore, '等级升降不产生任何资金台账')
      assert.strictEqual((await call('PUT', '/admin/config/rank_level2_min', { value: oldMin }, tad)).status, 200)
      // 同城榜名次与城市过滤
      const cities = anon.data.cities || []
      if (cities.length) {
        const cityRank = await call('GET', '/match/rankings?city=' + encodeURIComponent(cities[0]))
        assert(cityRank.data.items.length > 0)
        assert(cityRank.data.items.every(x => x.city === cities[0] && x.city_rank >= x.rank))
      }
      // 关闭展示后 C 端返空，等级标识也关闭
      assert.strictEqual((await call('PUT', '/admin/config/rank_enabled', { value: '0' }, tad)).status, 200)
      assert.strictEqual((await call('GET', '/match/rankings')).data.items.length, 0)
      assert.strictEqual((await call('GET', '/match/rankings/me', undefined, tm1)).data.badge.enabled, false)
      assert.strictEqual((await call('PUT', '/admin/config/rank_enabled', { value: '1' }, tad)).status, 200)
      // 红娘个人资料带等级徽章且无联系方式
      const mmProfile = await call('GET', '/profile/' + M1.data.user.id, undefined, ta)
      assert.strictEqual(mmProfile.status, 200)
      assert(mmProfile.data.rank_badge && mmProfile.data.rank_badge.level_name)
      assertNoContact(mmProfile.data.rank_badge, '红娘等级徽章')
    })
    await test('认证有效期：身份证到期日取早/到期灰显/宽限暂停/原地更新恢复/定时扫描幂等', async () => {
      const db = require('../src/db')
      const ve = require('../src/services/verify-expiry')
      const EV = await call('POST', '/auth/register', {
        phone: '13800009999', password: 'pass123456', nickname: '到期测试', agent_code: 'M0000024'
      })
      assert.strictEqual(EV.status, 200, JSON.stringify(EV.data))
      const tev = EV.data.token, uev = EV.data.user.id
      const mat = await uploadMaterial(tev)
      const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10)
      const v = await call('POST', '/profile/verifications', {
        type: 'realname', real_name: '韩梅', id_no: idCard('51010019960606001'),
        id_expiry: future, material_url: mat
      }, tev)
      assert.strictEqual(v.status, 201, JSON.stringify(v.data))
      assert.strictEqual(v.data.id_expiry, future)
      assert.strictEqual(v.data.expires_source, 'id_card', '取身份证到期日与后台有效期较早者')
      assert(v.data.expires_at && v.data.expires_at.slice(0, 10) === future)
      const ex = await call('GET', '/profile/verifications/expiry', undefined, tev)
      assert.strictEqual(ex.data.types.realname.state, 'valid')
      // 修改到期时刻模拟时间推进：状态实时推导，无需后台改库状态列
      const graceAt = new Date(Date.now() - 10 * 86400000).toISOString()
      db.run('UPDATE verifications SET expires_at=? WHERE id=?', [graceAt, v.data.id])
      const trust = await call('GET', '/profile/' + uev, undefined, tev)
      assert.strictEqual(trust.data.trust.checks.find(c => c.key === 'realname').status, 'expired')
      assert(!trust.data.profile.badges.some(b => b.type === 'realname'), '到期即灰显认证勋章')
      const todos = await call('GET', '/auth/todos', undefined, tev)
      assert(todos.data.todos.some(t => t.key === 'verify_expired'), '个人中心应出现更新材料待办')
      assert.strictEqual(ve.scan().notified >= 1, true, '到期扫描应推送幂等提醒')
      assert.strictEqual(ve.scan().notified, 0, '重复扫描不应重复提醒')
      const adminList = await call('GET', '/admin/verify-expiry?state=grace', undefined, tad)
      assert.strictEqual(adminList.status, 200)
      assert(adminList.data.items.some(x => x.user_id === uev && x.state === 'grace'))
      assert.strictEqual((await call('POST', '/admin/verify-expiry/remind', {}, tad)).status, 200)
      // 超过宽限期：仅暂停依赖实名的动作，不碰已购权益
      const blockedAt = new Date(Date.now() - 120 * 86400000).toISOString()
      db.run('UPDATE verifications SET expires_at=? WHERE id=?', [blockedAt, v.data.id])
      grantDateEligibility(uev, uc, 60)
      const dd = await call('POST', '/access/direct-dates', { to_user: uc }, tev)
      assert.strictEqual(dd.status, 403); assert.strictEqual(dd.data.code, 'VERIFY_EXPIRED')
      const act = await call('POST', '/match/activities', { title: '到期暂停测试活动', city: '成都' }, tad)
      assert.strictEqual(act.status, 201)
      const signup = await call('POST', '/match/activities/' + act.data.id + '/signup', {}, tev)
      assert.strictEqual(signup.status, 403); assert.strictEqual(signup.data.code, 'VERIFY_EXPIRED')
      const cred = await call('POST', '/auth/credentials/verify', { code: 'MM-2026-000001' }, tev)
      assert.strictEqual(cred.status, 403); assert.strictEqual(cred.data.code, 'VERIFY_EXPIRED')
      // 原地更新：提交新材料通过即恢复勋章与能力，旧记录留作历史并保留更新链
      const mat2 = await uploadMaterial(tev)
      const renew = await call('POST', '/profile/verifications', {
        type: 'realname', real_name: '韩梅', id_no: idCard('51010019960606001'),
        id_expiry: '长期', material_url: mat2
      }, tev)
      assert.strictEqual(renew.status, 201, JSON.stringify(renew.data))
      assert.strictEqual(renew.data.status, 'approved')
      assert.strictEqual(renew.data.renewed_from, v.data.id, '保留原地更新链')
      const after = await call('GET', '/profile/' + uev, undefined, tev)
      assert(after.data.profile.badges.some(b => b.type === 'realname'), '更新通过即恢复认证勋章')
      const dd2 = await call('POST', '/access/direct-dates', { to_user: uc }, tev)
      assert.strictEqual(dd2.status, 201, JSON.stringify(dd2.data))
      const signup2 = await call('POST', '/match/activities/' + act.data.id + '/signup', {}, tev)
      assert.strictEqual(signup2.status, 200, JSON.stringify(signup2.data))
      assertNoContact(after.data, '认证有效期链路')
    })
    await test('支付参数与第三方登录（MShop 范式）：渠道开关/证书/禁演示免单/密钥掩码/OAuth 绑定', async () => {
      const settings = require('../src/services/settings')
      const payment = require('../src/services/payment')
      const oauth = require('../src/services/oauth')
      const fs = require('fs')
      const meta = await call('GET', '/meta')
      assert.strictEqual(meta.status, 200)
      assert(meta.data.pay_public && typeof meta.data.pay_public.experience_mode === 'boolean', '公开状态只下发布尔位')
      assert(Array.isArray(meta.data.oauth_channels))
      assert(!JSON.stringify(meta.data).includes('TOKEN_SECRET'), '公开元数据绝不含密钥')
      const st0 = await call('GET', '/admin/payment/status', undefined, tad)
      assert.strictEqual(st0.status, 200)
      assert.strictEqual(st0.data.experience_mode, true, '未配置真实通道时为演示模式')
      const pr0 = await call('POST', '/admin/payment/probe', {}, tad)
      assert.strictEqual(pr0.data.ok, true)
      // 证书上传：非法内容拒绝，合法 PEM 0600 落盘并存相对路径
      const badCert = await call('POST', '/admin/payment/cert/upload', { type: 'wx_private_key', filename: 'a.pem', content: Buffer.from('not a pem').toString('base64') }, tad)
      assert.strictEqual(badCert.status, 400)
      const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n'
      const goodCert = await call('POST', '/admin/payment/cert/upload', { type: 'wx_private_key', filename: 'apiclient_key.pem', content: Buffer.from(pem).toString('base64') }, tad)
      assert.strictEqual(goodCert.status, 200, JSON.stringify(goodCert.data))
      assert.strictEqual(goodCert.data.path, 'certs/apiclient_key.pem')
      assert.strictEqual(goodCert.data.exists, true)
      const absCert = payment.resolveCertPath(goodCert.data.path)
      assert(fs.readFileSync(absCert, 'utf8').includes('BEGIN PRIVATE KEY'), '私钥落盘内容有效')
      if (process.platform !== 'win32') assert.strictEqual(fs.statSync(absCert).mode & 0o777, 0o600, '私钥 0600 落盘')
      assert(!JSON.stringify(goodCert.data).includes('MIIEvQ'), '证书内容绝不回显')
      const pubPem = '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END PUBLIC KEY-----\n'
      const pubCert = await call('POST', '/admin/payment/cert/upload', { type: 'wx_public_key', filename: 'wechatpay_platform_cert.pem', content: Buffer.from(pubPem).toString('base64') }, tad)
      assert.strictEqual(pubCert.status, 200, JSON.stringify(pubCert.data))
      assert.strictEqual(pubCert.data.path, 'certs/wechatpay_platform_cert.pem')
      // 填齐微信 V3 参数但不开开关：experience_mode 立刻关闭，演示免单被拒（防资损）
      settings.set('pay_wechat_app_id', 'wx_demo_app')
      settings.set('pay_wechat_mch_id', '1900000001')
      settings.set('pay_wechat_api_v3_key', 'v3_secret_1234567890')
      settings.set('pay_wechat_serial_no', 'SERIAL123')
      settings.set('pay_wechat_public_key_id', 'PUB_KEY_ID_123')
      settings.set('pay_wechat_enabled', '0')
      const st1 = await call('GET', '/admin/payment/status', undefined, tad)
      assert.strictEqual(st1.data.experience_mode, false, '参数配齐即关闭演示免单，即便开关未启用')
      assert.strictEqual(st1.data.channels.find(c => c.key === 'wechat').ready, false)
      const cfgList = await call('GET', '/admin/config', undefined, tad)
      const keyField = cfgList.data.groups.flatMap(g => g.fields).find(f => f.key === 'pay_wechat_api_v3_key')
      assert.strictEqual(keyField.value, '******', '密钥只写不回显')
      const blocked = await call('POST', '/membership/orders', { plan_code: 'month' }, ta)
      assert.strictEqual(blocked.status, 403)
      assert.strictEqual(blocked.data.code, 'MOCK_DISABLED')
      const pr1 = await call('POST', '/admin/payment/probe', {}, tad)
      assert(pr1.data.checks.some(c => c.name.includes('微信支付') && !c.ok), '自检报出开关未启用')
      settings.set('pay_wechat_enabled', '1')
      const st2 = await call('GET', '/admin/payment/status', undefined, tad)
      assert.strictEqual(st2.data.channels.find(c => c.key === 'wechat').ready, true)
      const realOrder = await call('POST', '/membership/orders', { plan_code: 'month', pay_channel: 'wechat' }, ta)
      assert.strictEqual(realOrder.status, 201)
      const pendingGateway = await call('POST', '/membership/orders/' + realOrder.data.id + '/pay', { pay_channel: 'wechat' }, ta)
      assert.strictEqual(pendingGateway.status, 501)
      assert.strictEqual(pendingGateway.data.code, 'PAY_GATEWAY_PENDING')
      for (const k of ['pay_wechat_app_id', 'pay_wechat_mch_id', 'pay_wechat_api_v3_key', 'pay_wechat_serial_no',
        'pay_wechat_public_key_id', 'pay_wechat_private_key_path', 'pay_wechat_enabled']) settings.set(k, '')

      // OAuth：未配置不出现在公开列表；配置后动态回调 + 无状态签名 + 唯一绑定
      const ch0 = await call('GET', '/auth/oauth/channels')
      assert.deepStrictEqual(ch0.data.items, [])
      const u0 = await call('GET', '/auth/oauth/wechat_mp/url')
      assert.strictEqual(u0.status, 400)
      settings.set('oauth_wechat_mp_enabled', '1')
      settings.set('oauth_wechat_mp_app_id', 'wx_oauth_demo')
      settings.set('oauth_wechat_mp_app_secret', 'oauth_secret_123456')
      const oaSt = await call('GET', '/admin/oauth/status', undefined, tad)
      assert.strictEqual(oaSt.data.items.find(x => x.key === 'wechat_mp').ready, true)
      const ch1 = await call('GET', '/auth/oauth/channels')
      assert(ch1.data.items.some(x => x.key === 'wechat_mp'))
      assert(!JSON.stringify(ch1.data).includes('oauth_secret'))
      const authUrl = await call('GET', '/auth/oauth/wechat_mp/url?redirect=/me')
      assert.strictEqual(authUrl.status, 200)
      assert(authUrl.data.url.includes('open.weixin.qq.com/connect/oauth2/authorize'))
      assert(authUrl.data.url.includes('redirect_uri='))
      assert(!authUrl.data.url.includes('oauth_secret'))
      const state = oauth.verifyTicket(new URL(authUrl.data.url).searchParams.get('state'), 'oauth_state')
      assert(state && state.provider === 'wechat_mp' && state.rt === '/me', 'state 须为可校验无状态签名')
      const badCb = await call('GET', '/auth/oauth/wechat_mp/callback?state=bad&code=x')
      assert.strictEqual(badCb.status, 400)
      const ticket = oauth.signTicket('oauth_bind', { provider: 'wechat_mp', openid: 'ox_test_openid', nickname: '微信用户' })
      const bind = await call('POST', '/auth/oauth/bind', { ticket }, ta)
      assert.strictEqual(bind.status, 200, JSON.stringify(bind.data))
      const bindOther = await call('POST', '/auth/oauth/bind', { ticket }, tb)
      assert.strictEqual(bindOther.status, 409, '同一第三方身份不得绑定其它账号')
      const badBind = await call('POST', '/auth/oauth/bind', { ticket: 'invalid.ticket' }, ta)
      assert.strictEqual(badBind.status, 400)
      for (const k of ['oauth_wechat_mp_enabled', 'oauth_wechat_mp_app_id', 'oauth_wechat_mp_app_secret']) settings.set(k, '')
    })
    await test('广场默认本地区 + 可切全部：发布固化城市/存量回填/作者脱敏', async () => {
      const db = require('../src/db')
      db.run("UPDATE profiles SET city='成都' WHERE user_id=?", [A.data.user.id])
      db.run("UPDATE profiles SET city='北京' WHERE user_id=?", [B.data.user.id])
      const cd = await call('POST', '/feed', { content: '成都本地同城动态测试' }, A.data.token)
      assert.strictEqual(cd.status, 201)
      assert.strictEqual(cd.data.city, '成都')
      // 存量回填：清空 city 后重跑幂等 migrate，按作者资料城市恢复
      db.run("UPDATE moments SET city='' WHERE id=?", [cd.data.id])
      db.migrate()
      assert.strictEqual(db.get('SELECT city FROM moments WHERE id=?', [cd.data.id]).city, '成都')
      // 作者换城市后新动态固化到新城市，旧动态归属不变
      db.run("UPDATE profiles SET city='上海' WHERE user_id=?", [A.data.user.id])
      const moved = await call('POST', '/feed', { content: '换城市后新动态' }, A.data.token)
      assert.strictEqual(moved.data.city, '上海')
      assert.strictEqual(db.get('SELECT city FROM moments WHERE id=?', [cd.data.id]).city, '成都')
      const bj = await call('POST', '/feed', { content: '北京动态测试' }, B.data.token)
      assert.strictEqual(bj.data.city, '北京')
      const local = await call('GET', '/feed?city=' + encodeURIComponent('成都') + '&scope=local')
      assert.strictEqual(local.status, 200)
      assert(local.data.items.some(m => m.id === cd.data.id), '本地区应含成都动态')
      assert(local.data.items.every(m => m.city === '成都'), '本地区不混入外地动态')
      assert(!local.data.items.some(m => m.id === bj.data.id) && !local.data.items.some(m => m.id === moved.data.id))
      const all = await call('GET', '/feed?scope=all')
      assert(all.data.items.some(m => m.id === cd.data.id) && all.data.items.some(m => m.id === bj.data.id), '全部地区应可看到各地动态')
      const en = await call('GET', '/feed?city=chengdu&scope=local')
      assert(en.data.items.some(m => m.id === cd.data.id), '英文/拼音城市名须归一后命中')
      const brief = local.data.items.find(m => m.id === cd.data.id)
      assert(brief.author && brief.author.nickname && brief.author.city === '成都')
      assert(!('photos' in brief.author) && !('about' in brief.author) && !('phone' in brief.author), '广场作者只给脱敏简卡')
      assertNoContact(local.data, '广场本地区')
    })
    await test('性格测试：主题轮换/画像/双方对照闸门/融合度第六维', async () => {
      const settings = require('../src/services/settings')
      const F = require('../src/services/fusion')
      const access = require('../src/services/access')
      const themes = await call('GET', '/personality/themes')
      assert.strictEqual(themes.status, 200)
      assert(themes.data.items.length >= 3 && themes.data.active_id)
      const active = await call('GET', '/personality/active', undefined, A.data.token)
      assert(active.data.theme && active.data.theme.questions.length === 4)
      assert.strictEqual(active.data.mine, null)
      const tid = active.data.theme.id
      const bad = await call('POST', '/personality/submit', { theme_id: tid, answers: { c1: 'a' } }, A.data.token)
      assert.strictEqual(bad.status, 400, '须完成全部题目')
      const rA = await call('POST', '/personality/submit', { theme_id: tid, answers: { c1: 'a', c2: 'a', c3: 'a', c4: 'a' } }, A.data.token)
      const rB = await call('POST', '/personality/submit', { theme_id: tid, answers: { c1: 'c', c2: 'c', c3: 'c', c4: 'c' } }, B.data.token)
      assert.strictEqual(rA.status, 200, JSON.stringify(rA.data))
      assert.strictEqual(rB.status, 200)
      assert(rA.data.result.profile.expression < 40 && rB.data.result.profile.expression > 60, '按轴计算画像')
      assert.strictEqual(rA.data.result.answers.c1, 'a', '本人可读单题答案')
      const cmp = await call('GET', '/personality/compare?user_id=' + B.data.user.id, undefined, A.data.token)
      assert.strictEqual(cmp.status, 200)
      if (!access.canViewFullInfo(A.data.user, B.data.user.id)) {
        assert.strictEqual(cmp.data.comparison, null, '未解锁不下发性格对照')
      } else {
        assert(!JSON.stringify(cmp.data.comparison).includes('answers'), '对照绝不泄漏单题答案')
      }
      assert.strictEqual(F.full(A.data.user.id, C.data.user.id).details.length, 5, '未双方同测不追加第六维')
      const fBoth = F.full(A.data.user.id, B.data.user.id)
      assert.strictEqual(fBoth.details.length, 6, '双方完成同一主题追加性格维度')
      assert(fBoth.details.find(d => d.key === 'personality'))
      assert(!/扣分|不合适|不匹配/.test(JSON.stringify(fBoth.analysis.differences)), '差异措辞须中性')
      assertNoContact(fBoth.analysis, '性格测试对照')
      const rotate = await call('POST', '/admin/personality/activate', { theme_id: 'pt_conflict' }, tad)
      assert.strictEqual(rotate.status, 200, JSON.stringify(rotate.data))
      assert(rotate.data.notified > 0, '新主题上线应轻提醒已完成旧主题用户')
      const rotate2 = await call('POST', '/admin/personality/activate', { theme_id: 'pt_conflict' }, tad)
      assert.strictEqual(rotate2.data.notified, 0, '重复上线同一主题提醒幂等')
      const nt = await call('GET', '/notifications?category=system', undefined, A.data.token)
      assert(nt.data.items.some(n => n.type === 'personality_new_theme'))
      settings.set('personality_fusion_weight', '0')
      assert.strictEqual(F.full(A.data.user.id, B.data.user.id).details.length, 5, '权重设 0 即从融合度移除')
      settings.set('personality_fusion_weight', '0.10')
      settings.set('personality_enabled', '0')
      assert.strictEqual((await call('GET', '/personality/themes')).data.enabled, false)
      settings.set('personality_enabled', '1')
    })
    console.log(`\n[smoke] ${pass} passed, ${fail} failed`)
  } finally {
    server.close()
    try { require('../src/db').db.close() } catch (e) {}
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (e) {}
    process.exit(fail ? 1 : 0)
  }
})
