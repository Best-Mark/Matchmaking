'use strict'
// 演示资料生成器：仅显式执行 npm run demo:seed 时写入当前 DATA_DIR，幂等且可 --force 重建
// 所有资金类动作复用业务服务（订单/礼遇值/礼物/分佣/约见/活动），确保账目守恒、流水与榜单一致
const fs = require('fs')
const path = require('path')
const { createRequire } = require('module')
// sharp 安装在 server 依赖树内，按 server/package.json 解析，避免根目录无该依赖
const sharp = createRequire(path.join(__dirname, '..', 'server', 'package.json'))('sharp')
const config = require('../server/src/config')
// 加载 app.js 触发自愈种子账号（不监听端口），确保演示资料能归属到内置红娘
require('../server/src/app')
const db = require('../server/src/db')
const { get, all, run, cfg, tx } = db
const { now, uid } = require('../server/src/utils/helpers')
const { hashPassword } = require('../server/src/utils/auth')
const settings = require('../server/src/services/settings')
const credentials = require('../server/src/services/credentials')
const commissions = require('../server/src/services/commissions')
const membership = require('../server/src/services/membership')
const credits = require('../server/src/services/credits')
const access = require('../server/src/services/access')
const gifts = require('../server/src/services/gifts')
const match = require('../server/src/services/match')
const profile = require('../server/src/services/profile')
const rankings = require('../server/src/services/rankings')
const riskLog = require('../server/src/services/risk-log')

const MARKER = 'demo_seed_v1'
const DEMO_PASSWORD = 'demo123456'
const FORCE = process.argv.includes('--force')
const UPLOAD_DIR = path.join(config.DATA_DIR, 'uploads')
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString()
const day = n => n * 86400000

function cleanDemo() {
  tx(() => {
    // 按 demo_ 前缀清理所有演示行（含上次失败残留的孤儿订单/流水），绝不触碰真实用户数据
    const refs = {
      users: ['id'], profiles: ['user_id'], verifications: ['user_id'], badges: ['user_id'],
      crm_profiles: ['user_id'], crm_followups: ['user_id', 'matchmaker_id'],
      orders: ['user_id', 'agent_id'], credit_logs: ['user_id'], commissions: ['agent_id', 'from_user_id'],
      view_unlocks: ['viewer_id', 'target_id'], interests: ['from_user', 'to_user'],
      date_arrangements: ['user_a', 'user_b', 'matchmaker_a', 'matchmaker_b'],
      date_arrangement_logs: ['actor_id'], gift_sends: ['from_user', 'to_user'],
      notifications: ['user_id'], moments: ['user_id'], moment_likes: ['user_id'],
      activity_signups: ['user_id'], matchmaker_credentials: ['user_id'],
      matchmaker_intros: ['matchmaker_id', 'user_a', 'user_b'], greetings: ['from_user', 'to_user'],
      likes: ['from_user', 'to_user'], conversations: ['user_a', 'user_b'], messages: ['sender_id'],
      direct_dates: ['from_user', 'to_user'], direct_date_disputes: ['from_user'],
      platform_fees: ['user_id'], point_logs: ['user_id'], visit_logs: ['viewer_id', 'viewed_id'],
      blocks: ['user_id', 'blocked_id'], local_audit_logs: ['user_id']
    }
    for (const [t, cols] of Object.entries(refs)) {
      try { run(`DELETE FROM ${t} WHERE ${cols.map(c => c + " LIKE 'demo_%'").join(' OR ')}`) }
      catch (e) { console.warn('[demo:seed] 清理跳过 ' + t + ': ' + e.message) }
    }
    run("DELETE FROM activities WHERE id LIKE 'demo_%'")
    run("DELETE FROM activity_signups WHERE activity_id LIKE 'demo_%'")
    run("DELETE FROM matchmaker_institutions WHERE id LIKE 'demo_%'")
    run("DELETE FROM institution_admins WHERE id LIKE 'demo_%'")
    run("DELETE FROM certificate_numbers WHERE institution_id LIKE 'demo_%'")
    run("DELETE FROM config WHERE key=?", [MARKER])
  })
}

// 本地生成柔和插画人像 WebP，不依赖外网图床，/uploads 与服务端模糊代理均可直接使用
const PALETTES = [
  ['#f4e2d8', '#e3b9a6', '#4a3b3a', '#b56a5b'],
  ['#dfe9f2', '#b9cede', '#2f3b4c', '#4d7496'],
  ['#f2e7dc', '#d9c3a5', '#3d362f', '#9a7a58'],
  ['#e6eee5', '#bfd3bd', '#304036', '#5a8668'],
  ['#efe4ee', '#d4bbd2', '#3c3140', '#95658c'],
  ['#f6e9d5', '#e5cb9e', '#463727', '#b8874b']
]
async function portraitFile(index, female) {
  const file = path.join(UPLOAD_DIR, 'demo-portrait-' + index + '.webp')
  if (fs.existsSync(file) && !FORCE) return '/uploads/' + path.basename(file)
  const [c1, c2, hair, cloth] = PALETTES[index % PALETTES.length]
  const bob = female && index % 2 === 0
  const svg = `<svg width="360" height="480" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <rect width="360" height="480" fill="url(#g)"/>
    <circle cx="64" cy="76" r="72" fill="#fff" opacity=".18"/><circle cx="312" cy="392" r="96" fill="#fff" opacity=".12"/>
    ${bob ? `<path d="M100 210c0-78 32-118 80-118s80 40 80 118v116c-24 12-52 16-80 16s-56-4-80-16z" fill="${hair}"/>` :
      `<path d="M112 196c0-66 28-104 68-104s68 38 68 104c-14-22-32-34-68-34s-54 12-68 34z" fill="${hair}"/>`}
    <path d="M52 480c10-92 52-146 128-146s118 54 128 146z" fill="${cloth}"/>
    <path d="M150 318l30 44 30-44" fill="#fff" opacity=".22"/>
    <rect x="166" y="262" width="28" height="56" rx="12" fill="#eac5aa"/>
    <ellipse cx="180" cy="204" rx="62" ry="76" fill="#f0d0b6"/>
    <path d="M116 188c6-64 30-94 64-94s58 30 64 94c-20-28-40-40-64-40s-44 12-64 40z" fill="${hair}"/>
    <circle cx="158" cy="204" r="4" fill="#3b3230"/><circle cx="202" cy="204" r="4" fill="#3b3230"/>
    <path d="M166 238q14 10 28 0" stroke="#c07b6e" stroke-width="3" fill="none" stroke-linecap="round"/>
  </svg>`
  await sharp(Buffer.from(svg)).webp({ quality: 86 }).toFile(file)
  return '/uploads/' + path.basename(file)
}

const PEOPLE = [
  { key: 's1', name: '苏晚晴', gender: 2, year: 1993, height: 164, weight: 52, city: '成都', district: '锦江区',
    edu: '本科', occType: '互联网/IT', occ: '产品经理', income: '15k-25k', house: '自有住房', car: '有车',
    about: '在成都做产品第 6 年，喜欢把周末留给咖啡馆和书店，希望遇到能一起认真聊生活的人。',
    view: '婚姻是两个人一起把日子过踏实，愿意沟通、彼此尊重比条件更重要。',
    family: '父母在同城，家庭氛围温和，节假日喜欢一起吃饭散步。',
    future: '希望两年内稳定下来，一起经营小家，每年留一次长途旅行。',
    values: ['家庭优先', '稳定踏实', '共同成长'], lifestyle: ['阅读观影', '美食烹饪', '旅行探索'],
    partner: ['情绪稳定', '有责任心', '沟通顺畅'], tags: ['读书', '咖啡', '旅行', '定居本地'],
    highlight: '独立完成了一次期待很久的川西自驾', embarrassing: '在咖啡馆认错人还热情打了招呼',
    vip: 'month', pack: 'c500', mm: 'lin' },
  { key: 's2', name: '陈屿', gender: 1, year: 1991, height: 178, weight: 74, city: '成都', district: '高新区',
    edu: '硕士', occType: '金融', occ: '风控合规', income: '25k-40k', house: '自有住房', car: '有车',
    about: '工作节奏稳定，平时跑步和做饭，期待一位愿意慢慢了解、认真相处的伴侣。',
    view: '好的关系需要清晰表达与共同承担，遇到分歧先沟通而不是冷处理。',
    family: '家人关系简单，重视彼此边界与尊重。',
    future: '希望找个同城、三观合拍的人，一起把生活过得有温度。',
    values: ['稳定踏实', '理性消费', '孝顺顾家'], lifestyle: ['健身运动', '美食烹饪', '规律作息'],
    partner: ['情绪稳定', '顾家', '三观契合'], tags: ['跑步', '美食烹饪', '健身', '作息规律'],
    highlight: '坚持晨跑三年并完成了半程马拉松', embarrassing: '把菜盐放多了却硬着头皮端上桌',
    vip: 'quarter', pack: 'c500', mm: 'lin' },
  { key: 's3', name: '林知夏', gender: 2, year: 1995, height: 166, weight: 50, city: '成都', district: '武侯区',
    edu: '本科', occType: '教师', occ: '中小学教师', income: '8k-15k', house: '与父母同住', car: '无车',
    about: '教书育人让我很有成就感，下班后喜欢看展和养猫，期待踏实温和的相处。',
    view: '看重责任感和情绪稳定，愿意一起商量着安排未来。',
    family: '成都本地家庭，简单温馨。',
    future: '希望找到可以一起定居成都、互相支持的人。',
    values: ['家庭优先', '稳定踏实', '乐于分享'], lifestyle: ['阅读观影', '宠物陪伴', '看展'],
    partner: ['有责任心', '善待家人', '沟通顺畅'], tags: ['养宠', '看展', '读书', '定居本地'],
    highlight: '带班级拿到区级优秀集体', embarrassing: '导航带错路绕了整整一圈',
    vip: 'month', pack: 'c100', mm: 'chen' },
  { key: 's4', name: '周景明', gender: 1, year: 1992, height: 181, weight: 78, city: '成都', district: '青羊区',
    edu: '本科', occType: '国企/央企', occ: '工程技术', income: '15k-25k', house: '自有住房', car: '有车',
    about: '性格慢热但可靠，周末常去爬山或打羽毛球，希望遇见真诚的人。',
    view: '踏实过日子，遇事一起扛，不追求形式但重视仪式感。',
    family: '父母退休，家居成都，相处松弛。',
    future: '认真奔着结婚去，希望彼此家人都认可。',
    values: ['稳定踏实', '孝顺顾家', '注重仪式感'], lifestyle: ['健身运动', '朋友聚会', '旅行探索'],
    partner: ['顾家', '情绪稳定', '三观契合'], tags: ['爬山', '羽毛球', '旅行', '定居本地'],
    highlight: '和同事一起完成了年度重点工程验收', embarrassing: '认错人还热情打了招呼',
    vip: '', pack: '', mm: 'chen' },
  { key: 's5', name: '许清和', gender: 2, year: 1994, height: 160, weight: 48, city: '成都', district: '成华区',
    edu: '本科', occType: '医生', occ: '临床医师', income: '15k-25k', house: '计划购房', car: '无车',
    about: '医院工作忙但作息尽量规律，喜欢安静的相处和短途旅行。',
    view: '彼此体谅职业节奏，愿意把时间留给对方就很重要。',
    family: '家人支持独立生活，不催促但关心。',
    future: '希望遇到能互相理解、稳定往来的伴侣。',
    values: ['稳定踏实', '终身学习', '共同成长'], lifestyle: ['规律作息', '阅读观影', '旅行探索'],
    partner: ['有责任心', '沟通顺畅', '情绪稳定'], tags: ['读书', '旅行', '作息规律'],
    highlight: '独立值夜班一年并顺利完成规培', embarrassing: '把菜盐放多了却硬着头皮端上桌',
    vip: 'month', pack: 'c100', mm: 'zhou' },
  { key: 's6', name: '沈亦舟', gender: 1, year: 1989, height: 176, weight: 72, city: '成都', district: '金牛区',
    edu: '硕士', occType: '互联网/IT', occ: '软件工程师', income: '25k-40k', house: '自有住房', car: '有车',
    about: '写代码也写生活，喜欢摄影与露营，期待能一起探索世界的另一半。',
    view: '两个人保持独立又愿意靠近，是最好的状态。',
    family: '家人居住外地，支持我在成都定居。',
    future: '希望遇见愿意共同规划长期生活的伴侣。',
    values: ['热爱自由', '终身学习', '共同成长'], lifestyle: ['摄影记录', '旅行探索', '阅读观影'],
    partner: ['独立空间', '幽默有趣', '沟通顺畅'], tags: ['摄影', '露营', '骑行', '咖啡'],
    highlight: '独自策划并完成了一次川西露营路线', embarrassing: '在超市推错购物车跟了别人一路',
    vip: 'svip_month', pack: 'c500', mm: 'zhou' },
  { key: 's7', name: '唐书瑶', gender: 2, year: 1996, height: 163, weight: 49, city: '北京', district: '朝阳区',
    edu: '本科', occType: '其他', occ: '设计师', income: '15k-25k', house: '租房', car: '无车',
    about: '做视觉设计，喜欢看展和手工，想认识认真对待关系的北京朋友。',
    view: '真诚是第一步，愿意一起磨合比一开始完美更重要。',
    family: '家庭简单，父母在北京。',
    future: '希望先扎实相处，再谈共同安家。',
    values: ['注重仪式感', '乐于分享', '共同成长'], lifestyle: ['看展', '手工', '朋友聚会'],
    partner: ['幽默有趣', '沟通顺畅', '积极上进'], tags: ['看展', '手工', '咖啡', '电影'],
    highlight: '作品入选了城市青年设计展', embarrassing: '把密码输错三次锁了自己的账号',
    vip: 'month', pack: 'c100', mm: 'xu' },
  { key: 's8', name: '顾行远', gender: 1, year: 1990, height: 180, weight: 76, city: '北京', district: '海淀区',
    edu: '硕士', occType: '事业单位', occ: '科研院所', income: '25k-40k', house: '自有住房', car: '有车',
    about: '在科研院所工作，喜欢读书和羽毛球，希望遇到温和坚定的伴侣。',
    view: '婚姻需要耐心与共同经营，愿意为两个人的目标调整节奏。',
    family: '北京本地家庭，相处有边界感。',
    future: '认真寻找长期伴侣，今年内希望定下来。',
    values: ['终身学习', '稳定踏实', '家庭优先'], lifestyle: ['阅读观影', '健身运动', '规律作息'],
    partner: ['情绪稳定', '三观契合', '顾家'], tags: ['读书', '羽毛球', '作息规律'],
    highlight: '发表了一篇核心期刊论文', embarrassing: '在会议室把讲义拿反了整整十分钟',
    vip: 'quarter', pack: 'c500', mm: 'xu' },
  { key: 's9', name: '叶南星', gender: 2, year: 1992, height: 165, weight: 53, city: '上海', district: '徐汇区',
    edu: '本科', occType: '金融', occ: '银行柜面/客户经理', income: '15k-25k', house: '计划购房', car: '有车',
    about: '喜欢城市里的烟火气与周末短途，期待踏实又不乏趣味的相处。',
    view: '三观合拍、彼此坦诚，比外在条件更长久。',
    family: '家人支持我自己选择生活节奏。',
    future: '希望在上海安定下来，遇到可以商量未来的人。',
    values: ['事业进取', '理性消费', '共同成长'], lifestyle: ['美食烹饪', '旅行探索', '朋友聚会'],
    partner: ['积极上进', '情绪稳定', '沟通顺畅'], tags: ['美食烹饪', '旅行', '咖啡', '电影'],
    highlight: '连续两年拿到年度服务之星', embarrassing: '把咖啡洒在了客户的白色外套上',
    vip: '', pack: '', mm: 'admin' },
  { key: 's10', name: '陆时安', gender: 1, year: 1993, height: 177, weight: 70, city: '深圳', district: '南山区',
    edu: '本科', occType: '互联网/IT', occ: '数据/算法', income: '25k-40k', house: '计划购房', car: '有车',
    about: '在深圳做算法，喜欢游泳和露营，期待一起认真规划未来的你。',
    view: '两个人愿意把彼此放进人生计划里，就是最好的承诺。',
    family: '家人不在本地，节假日常视频聚会。',
    future: '希望两年内成家，找一位性格温和、沟通顺畅的伴侣。',
    values: ['事业进取', '共同成长', '家庭优先'], lifestyle: ['健身运动', '旅行探索', '规律作息'],
    partner: ['情绪稳定', '三观契合', '顾家'], tags: ['游泳', '露营', '跑步', '摄影'],
    highlight: '主导的模型优化项目上线后稳定运行一年', embarrassing: '露营时把帐篷支在了斜坡上',
    vip: '', pack: '', mm: 'admin' },
  { key: 's11', name: '温以宁', gender: 2, year: 1997, height: 159, weight: 46, city: '成都', district: '锦江区',
    edu: '本科', occType: '公务员', occ: '综合管理岗', income: '8k-15k', house: '与父母同住', car: '无车',
    about: '性格开朗，喜欢养宠和看电影，希望认识真诚靠谱的朋友。',
    view: '认真、稳定、愿意沟通就很好，慢慢来也没关系。',
    family: '成都本地，家人关系和睦。',
    future: '先好好相处，合适的话奔着结婚去。',
    values: ['家庭优先', '孝顺顾家', '乐于分享'], lifestyle: ['宠物陪伴', '阅读观影', '居家放松'],
    partner: ['有责任心', '善待家人', '情绪稳定'], tags: ['养宠', '电影', '读书', '定居本地'],
    highlight: '志愿服务累计超过 100 小时', embarrassing: '把外卖备注写成了自己的手机号',
    vip: '', pack: '', mm: 'chen' },
  { key: 's12', name: '程砚之', gender: 1, year: 1994, height: 175, weight: 68, city: '杭州', district: '西湖区',
    edu: '本科', occType: '其他', occ: '自由职业', income: '15k-25k', house: '计划购房', car: '无车',
    about: '做独立摄影与内容创作，喜欢骑行和咖啡，期待同频的陪伴。',
    view: '尊重彼此的节奏与热爱，愿意一起把生活过出质感。',
    family: '家人开明，尊重我的职业选择。',
    future: '希望遇到愿意一起在杭州安家的人。',
    values: ['热爱自由', '注重仪式感', '共同成长'], lifestyle: ['摄影记录', '旅行探索', '美食烹饪'],
    partner: ['独立空间', '幽默有趣', '沟通顺畅'], tags: ['摄影', '骑行', '咖啡', '旅行'],
    highlight: '办了一场小型个人摄影展', embarrassing: '把相机的存储卡落在了咖啡馆',
    vip: '', pack: '', mm: 'zhou' }
]

async function main() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  if (cfg(MARKER, '') && !FORCE) {
    console.log('[demo:seed] 当前 DATA_DIR 已生成过演示资料，跳过（如需重建：npm run demo:seed -- --force）')
    console.log('[demo:seed] DATA_DIR=' + config.DATA_DIR)
    return
  }
  if (FORCE) cleanDemo()
  console.log('[demo:seed] 生成演示资料到 ' + config.DATA_DIR)

  // ① 演示图片素材
  const portraits = []
  for (let i = 1; i <= 14; i++) portraits.push(await portraitFile(i, i % 2 === 1))

  // ② 固定演示账号 + 合作培训机构与机构管理员（供 /org/login 体验）
  const adminMM = get("SELECT id FROM users WHERE phone='13800000000'")
  const linMM = get("SELECT id FROM users WHERE phone='13900000000'")
  const chenMM = get("SELECT id FROM users WHERE phone='13900000001'")
  const passHash = hashPassword(DEMO_PASSWORD)
  const ts = now()
  function insertUser(id, phone, nickname, role, avatar, agentId) {
    if (get('SELECT id FROM users WHERE id=?', [id])) return get('SELECT * FROM users WHERE id=?', [id])
    run(`INSERT INTO users(id,phone,password_hash,role,is_admin,status,nickname,avatar,agent_matchmaker_id,credit_balance,points,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,0,0,?,?)`, [id, phone, passHash, role, role === 'matchmaker' ? 1 : 0, 'active', nickname, avatar, agentId || null, ts, ts])
    return get('SELECT * FROM users WHERE id=?', [id])
  }

  const instId = 'demo_inst_1'
  run(`INSERT OR IGNORE INTO matchmaker_institutions(id,name,prefix,website,note,enabled,created_at,updated_at)
    VALUES(?,?,?,?,?,1,?,?)`, [instId, '西南婚恋培训中心', 'PX', '', '演示合作培训机构', ts, ts])
  run(`INSERT OR IGNORE INTO institution_admins(id,institution_id,phone,password_hash,name,status,created_at,updated_at)
    VALUES(?,?,?,?,?, 'active', ?,?)`, ['demo_org_admin_1', instId, '13700030001', passHash, '周主任（机构演示）', ts, ts])

  const demoMM = [
    { key: 'zhou', id: 'demo_mm_zhou', phone: '13700020001', name: '红娘·周老师', city: '成都', district: '锦江区', avatar: portraits[12] },
    { key: 'xu', id: 'demo_mm_xu', phone: '13700020002', name: '红娘·许老师', city: '北京', district: '朝阳区', avatar: portraits[13] }
  ]
  // 演示机构发放结业编号并供两位红娘唯一核销，形成完整的机构→编号→红娘链路
  credentials.issueCertificates(instId, 'demo_org_admin_1', { count: 6, student_name: '演示结业学员' })
  const certs = all("SELECT code FROM certificate_numbers WHERE institution_id=? AND status='unused' ORDER BY issued_at DESC LIMIT 6", [instId])
  const mmMap = { admin: adminMM && adminMM.id, lin: linMM && linMM.id, chen: chenMM && chenMM.id }
  for (const m of demoMM) {
    // 先以相亲者身份核销结业编号（唯一凭证），再升级为红娘并分配简码
    insertUser(m.id, m.phone, m.name, 'seeker', m.avatar, null)
    const c = certs.pop()
    if (c) try { credentials.verifyByCode(m.id, c.code) } catch (e) { console.warn('[demo:seed] 编号核销跳过', e.message) }
    const invite = commissions.genInviteCode()
    run("UPDATE users SET role='matchmaker', invite_code=? WHERE id=?", [invite, m.id])
    run(`INSERT OR IGNORE INTO profiles(user_id,gender,birth_year,city,district,education,occupation,about,tags,photos,completeness,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [m.id, 2, 1988, m.city, m.district, '本科', '婚恋咨询师',
      '深耕本地婚恋服务多年，擅长梳理择偶期待并组织双方面约见。', JSON.stringify(['婚恋咨询', '同城服务']),
      JSON.stringify([m.avatar]), 68, ts])
    mmMap[m.key] = m.id
  }
  // 给种子红娘补齐城市，使同城榜可立即体验（仅填空，不覆盖已有城市）
  for (const [id, city] of [[mmMap.admin, '成都'], [mmMap.lin, '成都'], [mmMap.chen, '成都']]) {
    if (id) run("UPDATE profiles SET city=? WHERE user_id=? AND (city IS NULL OR city='')", [city, id])
  }

  // ③ 相亲者资料、认证勋章、CRM 与订阅/礼遇值
  const seekerMap = {}
  let photoIdx = 0
  for (let i = 0; i < PEOPLE.length; i++) {
    const d = PEOPLE[i]
    const id = 'demo_seeker_' + (i + 1)
    const avatar = portraits[photoIdx++ % 12]
    const p1 = portraits[photoIdx++ % 12]
    const p2 = portraits[photoIdx++ % 12]
    const agentId = mmMap[d.mm] || mmMap.lin
    insertUser(id, '13700010' + String(i + 1).padStart(3, '0'), d.name, 'seeker', avatar, agentId)
    seekerMap[d.key] = id
    const photos = [avatar, p1, p2]
    const photoTypes = ['closeup', 'half', 'full']
    const p = {
      gender: d.gender, birth_year: d.year, height: d.height, weight: d.weight, city: d.city, district: d.district,
      education: d.edu, occupation: d.occ, occupation_type: d.occType, income: d.income, marital: '未婚',
      house: d.house, car: d.car, about: d.about, marriage_view: d.view, family_bg: d.family, future_plan: d.future,
      values_tags: d.values, lifestyle_tags: d.lifestyle, partner_expect: d.partner,
      tags: d.tags, photos, photo_types: photoTypes, gift_tiers: '[]',
      most_highlight: d.highlight, most_embarrassing: d.embarrassing,
      visible_nearby: 1, privacy_zones: '[]', invisible: 0
    }
    p.completeness = profile.calcCompleteness(p)
    run(`INSERT INTO profiles(user_id,gender,birth_year,height,weight,city,district,education,occupation,occupation_type,income,marital,house,car,about,marriage_view,family_bg,future_plan,tags,photos,visible_nearby,privacy_zones,invisible,completeness,updated_at,values_tags,lifestyle_tags,partner_expect,most_highlight,most_embarrassing,photo_types,gift_tiers)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET gender=excluded.gender,birth_year=excluded.birth_year,height=excluded.height,
        weight=excluded.weight,city=excluded.city,district=excluded.district,education=excluded.education,
        occupation=excluded.occupation,occupation_type=excluded.occupation_type,income=excluded.income,
        marital=excluded.marital,house=excluded.house,car=excluded.car,about=excluded.about,
        marriage_view=excluded.marriage_view,family_bg=excluded.family_bg,future_plan=excluded.future_plan,
        tags=excluded.tags,photos=excluded.photos,completeness=excluded.completeness,updated_at=excluded.updated_at,
        values_tags=excluded.values_tags,lifestyle_tags=excluded.lifestyle_tags,partner_expect=excluded.partner_expect,
        most_highlight=excluded.most_highlight,most_embarrassing=excluded.most_embarrassing,photo_types=excluded.photo_types`,
    [id, p.gender, p.birth_year, p.height, p.weight, p.city, p.district, p.education, p.occupation, p.occupation_type,
      p.income, p.marital, p.house, p.car, p.about, p.marriage_view, p.family_bg, p.future_plan,
      JSON.stringify(p.tags), JSON.stringify(p.photos), p.visible_nearby, p.privacy_zones, p.invisible, p.completeness,
      ts, JSON.stringify(p.values_tags), JSON.stringify(p.lifestyle_tags), JSON.stringify(p.partner_expect),
      p.most_highlight, p.most_embarrassing, JSON.stringify(p.photo_types), p.gift_tiers])
    // 认证勋章与诚信档案（仅脱敏证件号，绝不落明文；后 3 位演示即将到期/宽限中/已暂停三种状态）
    const verifyTypes = ['realname']
    if (i < 4) verifyTypes.push('education')
    if (i % 3 === 0) verifyTypes.push('occupation')
    const demoExpiry = { 9: iso(day(10)), 10: iso(-day(10)), 11: iso(-day(60)) }[i] || ''
    const ve = require('../server/src/services/verify-expiry')
    for (const type of verifyTypes) {
      const reviewedAt = iso(-day(19 - i))
      const exp = demoExpiry && type === 'realname'
        ? { expires_at: demoExpiry, expires_source: 'policy' }
        : ve.computeExpiry(type, { at: reviewedAt })
      const expired = exp.expires_at && exp.expires_at < now()
      run(`INSERT OR IGNORE INTO verifications(id,user_id,type,status,real_name,id_no_mask,material_url,provider,review_note,created_at,reviewed_at,ocr_engine,ocr_status,expires_at,expires_source)
        VALUES(?,?,?,'approved',?,?,?, 'local', '演示资料已核验', ?,?, 'local', 'done',?,?)`,
      [uid('v_'), id, type, d.name, '5101**********' + String(1000 + i), '', iso(-day(20 - i)), reviewedAt,
        exp.expires_at || null, exp.expires_source || ''])
      // 到期认证不发光有效勋章，诚信档案自动降级为「待更新」
      if (!expired) run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [id, type, reviewedAt])
    }
    // CRM 归属与跟进过程化
    const stage = d.vip ? 'paid' : (i % 4 === 0 ? 'met' : 'registered')
    run(`INSERT INTO crm_profiles(user_id,stage,internal_tags,note,matchmaker_id,updated_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET stage=excluded.stage, matchmaker_id=excluded.matchmaker_id`,
    [id, stage, JSON.stringify(['演示资料', i % 2 ? '沟通顺畅' : '待邀约']), '演示跟进记录', agentId, ts])
    if (i < 6) {
      run('INSERT INTO crm_followups(id,user_id,matchmaker_id,summary,next_at,created_at) VALUES(?,?,?,?,?,?)',
        [uid('fu_'), id, agentId, '电话沟通择偶期待，确认可安排同城面约见', iso(day(2)), iso(-day(1 - i))])
    }
    // 订阅 + 礼遇值充值（全部走订单激活，自动写会员时长、礼遇值赠送、分佣与账目台账）
    if (d.vip) membership.activateOrder(membership.createOrder(id, { plan_code: d.vip }).id, 'DEMO_VIP_' + i)
    if (d.pack) membership.activateOrder(membership.createCreditOrder(id, { pack_code: d.pack }).id, 'DEMO_PACK_' + i)
  }

  // ④ 核心体验账号：苏晚晴解锁查看、礼物打赏递进、中意与双红娘约见全流程
  const mainId = seekerMap.s1
  const userOf = id => get('SELECT * FROM users WHERE id=?', [id])
  const targets = [seekerMap.s2, seekerMap.s3, seekerMap.s6, seekerMap.s8]
  for (const t of targets) access.unlockWithCredits(userOf(mainId), t)
  gifts.send(userOf(mainId), { to_user: seekerMap.s2, gift_code: 'coffee', note: '看了资料很合拍，先请杯咖啡' })
  gifts.send(userOf(mainId), { to_user: seekerMap.s2, gift_code: 'bouquet', note: '期待红娘安排见面' })
  gifts.send(userOf(mainId), { to_user: seekerMap.s6, gift_code: 'book', note: '很喜欢你分享的书单' })

  // 同一红娘归属双方时发起即已确认，仅对仍待确认的单据补确认
  const confirmIfNeeded = (arrId, mmId) => {
    const cur = get('SELECT * FROM date_arrangements WHERE id=?', [arrId])
    if (cur.ma_status === 'confirmed' && cur.mb_status === 'confirmed') return
    access.confirmArrangement(mmId, arrId, 'confirmed')
  }
  const it1 = access.expressInterest(userOf(mainId), { to_user: seekerMap.s2, note: '希望由红娘安排面约见' })
  const arr1 = access.createArrangement(mmMap.lin, { interest_id: it1.id })
  confirmIfNeeded(arr1.id, mmMap.lin)
  access.scheduleArrangement(mmMap.lin, arr1.id, { meeting_at: iso(-day(3)), meeting_place: '成都太古里·方所书店' })
  access.finishArrangement(mmMap.lin, arr1.id, { feedback: '双方沟通顺畅，愿意继续了解' })

  const it2 = access.expressInterest(userOf(mainId), { to_user: seekerMap.s6, note: '想约一次周末下午茶' })
  const arr2 = access.createArrangement(mmMap.zhou, { interest_id: it2.id })
  confirmIfNeeded(arr2.id, mmMap.lin)
  access.scheduleArrangement(mmMap.zhou, arr2.id, { meeting_at: iso(day(3)), meeting_place: '成都麓湖·咖啡馆' })

  // 跨红娘协作待确认单：展示「待对方红娘确认」卡点
  access.unlockWithCredits(userOf(seekerMap.s3), seekerMap.s6)
  const it3 = access.expressInterest(userOf(seekerMap.s3), { to_user: seekerMap.s6, note: '同城且兴趣相近' })
  access.createArrangement(mmMap.chen, { interest_id: it3.id })

  // ⑤ 动态与线下活动闭环
  const momentTexts = [
    [seekerMap.s1, '周末在书店翻到一本很喜欢的书，慢慢读完后觉得生活也可以慢一点。', [portraits[0]]],
    [seekerMap.s2, '晨跑 8 公里，把一周的疲惫都跑散了，晚饭给自己做了清汤面。', [portraits[1]]],
    [seekerMap.s3, '带班里孩子做了手工展，被一句「老师辛苦了」治愈了整个下午。', [portraits[2]]],
    [seekerMap.s6, '川西的云很低，风很轻，记录下这一刻，也期待有人一起出发。', [portraits[5]]],
    [seekerMap.s7, '看了一场设计展，光影和留白都刚好，推荐给喜欢安静的朋友。', [portraits[6]]],
    [mmMap.lin, '本周安排了三场同城面约见，祝大家都能遇到真诚合拍的人。', []]
  ]
  momentTexts.forEach(([uidv, content, images], i) => {
    run('INSERT INTO moments(id,user_id,content,images,visibility,status,like_count,created_at) VALUES(?,?,?,?,?,?,?,?)',
      [uid('mo_'), uidv, content, JSON.stringify(images), 'public', 'published', (i % 3) + 2, iso(-day(i + 1))])
  })

  const act1 = match.createActivity({ title: '成都周末咖啡交友下午茶', city: '成都', address: '锦江区太古里', start_at: iso(day(4)), capacity: 16, fee_cents: 0 })
  for (const k of ['s1', 's2', 's3', 's5']) match.signupActivity(seekerMap[k], act1.id)
  const act2 = match.createActivity({ title: '成都读书会 · 慢慢聊生活', city: '成都', address: '青羊区方所书店', start_at: iso(-day(2)), capacity: 20, fee_cents: 0 })
  for (const k of ['s1', 's2', 's4', 's6']) {
    match.signupActivity(seekerMap[k], act2.id)
    match.checkinActivity(seekerMap[k], act2.id)
  }
  match.heartActivity(seekerMap.s1, act2.id, { target_id: seekerMap.s4 })
  match.heartActivity(seekerMap.s4, act2.id, { target_id: seekerMap.s1 })
  try { match.followupMutual(userOf(mmMap.lin), act2.id, { user_a: seekerMap.s1, user_b: seekerMap.s4 }) } catch (e) { console.warn('[demo:seed] 活动互选回访跳过', e.message) }
  const act3 = match.createActivity({ title: '北京同城书影音轻松局', city: '北京', address: '朝阳区三里屯', start_at: iso(day(7)), capacity: 12, fee_cents: 0 })
  for (const k of ['s7', 's8']) match.signupActivity(seekerMap[k], act3.id)

  // ⑥ 榜单与账目守恒自检
  rankings.syncAll()
  const check = riskLog.selfCheck()
  if (!check.ok) console.warn('[demo:seed] 账目自检异常:', JSON.stringify(check.issues).slice(0, 400))
  run(`INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [MARKER, '1', now()])
  console.log('[demo:seed] 完成：' + Object.keys(seekerMap).length + ' 位相亲者、' + demoMM.length + ' 位演示红娘、3 场活动、6 条动态')
  console.log('[demo:seed] 核心体验账号 苏晚晴：13700010001 / ' + DEMO_PASSWORD + '（已订阅 + 礼遇值 + 已解锁 + 礼物 + 约见）')
  console.log('[demo:seed] 未订阅体验账号 周景明：13700010004 / ' + DEMO_PASSWORD + '（体验脱敏模糊与开通引导）')
  console.log('[demo:seed] 机构管理员：13700030001 / ' + DEMO_PASSWORD + '（/org/login）')
  console.log('[demo:seed] 红娘账号：13900000000/matchmaker123、13700020001/' + DEMO_PASSWORD)
}

main().catch(e => { console.error('[demo:seed] 失败:', e); process.exitCode = 1 })
