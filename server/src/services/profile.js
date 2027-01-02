'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, jsonParse, safeArray, clamp, fuzzyDistance, distanceKm } = require('../utils/helpers')
const { ensureProfile } = require('./users')
const settings = require('./settings')
const localAudit = require('./local-audit')
const notifications = require('./notifications')
const photoCheck = require('./photo-check')
const ocrService = require('./ocr')
const fusion = require('./fusion')
const verifyExpiry = require('./verify-expiry')
const { withProvider } = require('../utils/http')

const OPTION_FIELDS = {
  values_tags: 'profile_values_options',
  lifestyle_tags: 'profile_lifestyle_options',
  partner_expect: 'profile_partner_options'
}
const STORY_LIMIT = 300

const BADGE_LABELS = {
  realname: '实名认证', education: '学历认证', occupation: '职业认证',
  house: '有房认证', car: '有车认证', asset: '资产认证', svip: 'SVIP 尊享会员'
}

const EDITABLE = ['gender', 'birth_year', 'height', 'weight', 'city', 'district', 'lat', 'lng',
  'education', 'occupation', 'occupation_type', 'income', 'marital', 'house', 'car',
  'about', 'marriage_view', 'family_bg', 'future_plan', 'tags', 'photos',
  'values_tags', 'lifestyle_tags', 'partner_expect', 'most_highlight', 'most_embarrassing', 'photo_types',
  'visible_nearby', 'privacy_zones', 'invisible']

function calcCompleteness(p) {
  const fields = ['gender', 'birth_year', 'height', 'city', 'education', 'occupation', 'income', 'about',
    'marriage_view', 'values_tags', 'most_highlight', 'most_embarrassing']
  const arrayFields = ['tags', 'values_tags', 'lifestyle_tags', 'partner_expect']
  const has = f => {
    const v = p[f]
    if (v === null || v === undefined || v === '') return false
    if (arrayFields.includes(f)) {
      const list = Array.isArray(v) ? v : jsonParse(v, [])
      return Array.isArray(list) && list.length > 0
    }
    return true
  }
  const filled = fields.filter(has).length
  const photos = Array.isArray(p.photos) ? p.photos : jsonParse(p.photos, [])
  const tags = Array.isArray(p.tags) ? p.tags : jsonParse(p.tags, [])
  return Math.min(100, Math.round((filled / fields.length) * 70 + Math.min(photos.length, 3) * 7 + Math.min(tags.length, 3) * 3))
}

// 图片地址白名单：仅接受站内上传与 http(s) 外链，拒绝 data:/javascript: 等注入
function safeImageUrl(raw) {
  const s = String(raw || '').trim().slice(0, 500)
  if (!s) return ''
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(s) && !s.includes('..')) return s
  return /^https?:\/\//i.test(s) ? s : ''
}

// 结构化选项白名单：只接受后台配置字典中的标准项，避免自由脏值污染融合度
function optionChoices(key) {
  const raw = settings.json(key, [])
  const list = Array.isArray(raw) ? raw : []
  return list.filter(x => typeof x === 'string' && x.trim()).map(x => String(x).trim().slice(0, 24)).slice(0, 40)
}

function sanitizeOptions(raw, key) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw Object.assign(new Error('结构化选项格式无效'), { status: 400 })
  const allowed = optionChoices(key)
  const picked = [...new Set(raw.map(x => String(x || '').trim()))].filter(Boolean)
  if (picked.length > 10) throw Object.assign(new Error('每项最多选择 10 个选项'), { status: 400 })
  const invalid = picked.filter(x => !allowed.includes(x))
  if (invalid.length) throw Object.assign(new Error('存在不在标准选项内的值：' + invalid[0]), { status: 400 })
  return picked
}

// 照片类型数组与照片数组按下标严格对齐；新增照片若无自标则采用第三方 AI 建议（可为空）
function alignPhotoTypes(oldPhotos, oldTypes, newPhotos, pickedTypes, aiHints) {
  const oldList = Array.isArray(oldPhotos) ? oldPhotos : jsonParse(oldPhotos, [])
  const typeList = Array.isArray(oldTypes) ? oldTypes : jsonParse(oldTypes, [])
  const n = newPhotos.length
  return Array.from({ length: n }, (_, i) => {
    if (Array.isArray(pickedTypes) && pickedTypes[i]) return photoCheck.PHOTO_TYPES.includes(pickedTypes[i]) ? pickedTypes[i] : ''
    const sameAsOld = oldList[i] === newPhotos[i] ? (typeList[i] || '') : ''
    return sameAsOld || (aiHints && aiHints[i]) || ''
  })
}

function getProfile(userId) {
  ensureProfile(userId)
  return get('SELECT * FROM profiles WHERE user_id=?', [userId])
}

// 认证勋章唯一口径：资料全量与未解锁摘要共用
function badgesOf(userId) {
  // 认证类勋章受有效期约束：到期即灰显，更新通过后自动恢复；会员等非认证勋章不受影响
  const active = new Set(verifyExpiry.badgeTypes(userId))
  const badges = all('SELECT type FROM badges WHERE user_id=?', [userId])
    .filter(b => !verifyExpiry.TYPES.includes(b.type) || active.has(b.type))
    .map(b => ({ type: b.type, label: BADGE_LABELS[b.type] || b.type }))
  for (const t of active) if (!badges.some(b => b.type === t)) badges.push({ type: t, label: BADGE_LABELS[t] || t })
  if (active.has('occupation') && !badges.some(b => b.type === 'name_enterprise')) {
    badges.push({ type: 'name_enterprise', label: '企业认证' })
  }
  return badges
}

// 诚信档案：逐项核验状态/方式/等级 + 官方归属红娘核验 + 约见安全边界；绝不返回材料原图、证件号或联系方式
const TRUST_CHECKS = [
  { type: 'realname', label: '证件实名' },
  { type: 'education', label: '学历证明' },
  { type: 'occupation', label: '职业证明' },
  { type: 'house', label: '房产证明' },
  { type: 'car', label: '车辆证明' },
  { type: 'asset', label: '资产证明' }
]
const SAFETY_TIPS = [
  '见面前再次核对对方身份与婚况声明',
  '首次见面选公共场所，不向对方转账或出借资金',
  '平台不提供投资理财、借贷或代收代付服务'
]
function trustProfile(userId) {
  const rows = all('SELECT * FROM verifications WHERE user_id=?', [userId])
  const effective = verifyExpiry.effectiveMap(userId)
  const pending = new Set(rows.filter(v => v.status === 'pending' || v.status === 'manual').map(v => v.type))
  const checks = TRUST_CHECKS.map(c => {
    const e = effective[c.type]
    const a = e && e.row
    const st = e || verifyExpiry.stateOf(null)
    const expired = !!e && e.expired
    return {
      key: c.type, label: c.label,
      status: expired ? 'expired' : (a ? 'approved' : (pending.has(c.type) ? 'pending' : 'missing')),
      method: a ? (a.ocr_status === 'done' ? '证件 OCR + 人工复核' : '人工复核') : '',
      at: a && a.reviewed_at ? String(a.reviewed_at).slice(0, 10) : '',
      expires_at: st.expires_at ? String(st.expires_at).slice(0, 10) : '',
      expiry_state: a ? st.state : '',
      days_left: a ? st.days_left : null,
      grace_until: st.grace_until ? String(st.grace_until).slice(0, 10) : '',
      update_hint: expired ? '认证已到期，认证标识暂不可展示，请在「婚恋资料」更新材料' : (a && st.state === 'expiring' ? '即将到期，可提前更新材料' : '')
    }
  })
  const p = get('SELECT marital FROM profiles WHERE user_id=?', [userId])
  checks.push({ key: 'marital', label: '婚况声明', status: p && p.marital ? 'declared' : 'missing', method: '本人填写，见面前请再次确认', at: '' })
  const count = checks.filter(c => c.status === 'approved').length
  const expiringCount = checks.filter(c => c.status === 'approved' && c.expiry_state === 'expiring').length
  const expiredCount = checks.filter(c => c.status === 'expired').length
  const level = count >= 2 ? 'trusted' : (count >= 1 ? 'verified' : 'basic')
  const agent = get(`SELECT u.id,u.nickname,u.invite_code,u.created_at FROM users u
    JOIN users s ON s.agent_matchmaker_id=u.id WHERE s.id=?`, [userId])
  return {
    level, level_label: { trusted: '多重核验', verified: '已实名核验', basic: '基础资料' }[level],
    verified_count: count, expiring_count: expiringCount, expired_count: expiredCount,
    needs_update: expiredCount > 0, checks,
    official_agent: agent ? { id: agent.id, nickname: agent.nickname, invite_code: agent.invite_code, joined_at: agent.created_at } : null,
    safety_tips: SAFETY_TIPS
  }
}

// 严格白名单：只返回展示字段，phone/wx_openid/邮箱等联系信息绝不进入任何资料接口
function publicProfile(userId, viewerId) {
  const u = get('SELECT id,nickname,avatar,vip_level,vip_expires_at,role,created_at FROM users WHERE id=?', [userId])
  if (!u) return null
  const p = getProfile(userId)
  const badges = badgesOf(userId)
  const vip = u.vip_level > 0 && (!u.vip_expires_at || u.vip_expires_at > now())
  const isOwner = viewerId === userId
  return {
    user_id: userId, nickname: u.nickname, avatar: u.avatar, role: u.role,
    vip_level: vip ? u.vip_level : 0, badges,
    gender: p.gender, birth_year: p.birth_year, height: p.height, weight: p.weight,
    city: p.city, district: p.district, education: p.education, occupation: p.occupation,
    occupation_type: p.occupation_type, income: p.income, marital: p.marital,
    house: p.house, car: p.car, about: p.about, marriage_view: p.marriage_view,
    family_bg: p.family_bg, future_plan: p.future_plan,
    most_highlight: p.most_highlight, most_embarrassing: p.most_embarrassing,
    values_tags: jsonParse(p.values_tags, []), lifestyle_tags: jsonParse(p.lifestyle_tags, []),
    partner_expect: jsonParse(p.partner_expect, []),
    tags: jsonParse(p.tags, []), photos: jsonParse(p.photos, []),
    photo_types: photoCheck.sanitizePhotoTypes(jsonParse(p.photo_types, []), jsonParse(p.photos, []).length),
    visible_nearby: p.visible_nearby, invisible: p.invisible,
    completeness: p.completeness,
    fusion: (!isOwner && viewerId) ? fusion.brief(viewerId, userId) : null,
    created_at: u.created_at, isOwner
  }
}

function safeStringList(raw, max = 40) {
  const list = Array.isArray(raw) ? raw : []
  return list.filter(x => typeof x === 'string' && x.trim()).map(x => String(x).trim().slice(0, 24)).slice(0, max)
}

function safeStoryExamples(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    most_highlight: safeStringList(obj.most_highlight, 10),
    most_embarrassing: safeStringList(obj.most_embarrassing, 10)
  }
}

// 结构化资料选项字典（供表单点选与前端展示，零联系信息）
function profileOptions() {
  const year = new Date().getFullYear()
  const birthYears = []
  for (let y = year - 18; y >= year - 65; y--) birthYears.push(y)
  const heights = []
  for (let h = 145; h <= 205; h++) heights.push(h)
  const occRaw = settings.json('profile_occupation_options', {})
  const occupations = {}
  if (occRaw && typeof occRaw === 'object' && !Array.isArray(occRaw)) {
    for (const k of Object.keys(occRaw).slice(0, 20)) occupations[String(k).slice(0, 20)] = safeStringList(occRaw[k], 20)
  }
  return {
    values: optionChoices('profile_values_options'),
    lifestyle: optionChoices('profile_lifestyle_options'),
    partner: optionChoices('profile_partner_options'),
    birth_years: birthYears,
    heights,
    occupations,
    tags: optionChoices('profile_tag_options'),
    story_examples: safeStoryExamples(settings.json('profile_story_examples', {})),
    photo_types: photoCheck.PHOTO_TYPES.map(v => ({ value: v, label: photoCheck.PHOTO_TYPE_LABELS[v] })),
    max_photos: settings.num('profile_max_photos', 12),
    photo_max_mb: settings.num('profile_photo_max_mb', 8),
    story_limit: STORY_LIMIT
  }
}

// 注册页可选归属红娘列表（仅公开信息，无联系方式）
function matchmakerList() {
  return all("SELECT id,nickname,avatar,invite_code FROM users WHERE role='matchmaker' AND status='active' ORDER BY created_at ASC LIMIT 100")
}

async function updateProfile(userId, body) {
  ensureProfile(userId)
  const p0 = getProfile(userId)
  const oldPhotos = jsonParse(p0.photos, [])
  const oldTypes = jsonParse(p0.photo_types, [])
  const pickedTypes = body.photo_types
  const clean = {}, sets = [], params = []
  const jsonFields = ['privacy_zones', 'tags', 'photos', 'values_tags', 'lifestyle_tags', 'partner_expect']
  for (const k of EDITABLE) {
    if (body[k] === undefined) continue
    let v = body[k]
    if (k === 'photo_types') continue
    if (k === 'privacy_zones') {
      v = Array.isArray(v) ? v.slice(0, 10).map(z => ({
        label: String(z.label || '').slice(0, 30),
        lat: clamp(z.lat, -90, 90, null),
        lng: clamp(z.lng, -180, 180, null),
        radius_km: clamp(z.radius_km, 0.1, 10, 1)
      })).filter(z => z.lat != null && z.lng != null) : []
    } else if (OPTION_FIELDS[k]) v = sanitizeOptions(v, OPTION_FIELDS[k])
    else if (k === 'most_highlight' || k === 'most_embarrassing') v = String(v == null ? '' : v).trim().slice(0, STORY_LIMIT)
    else if (k === 'photos') {
      const list = safeArray(v, settings.num('profile_max_photos', 12), 500)
      if (list.some(u => !safeImageUrl(u))) throw Object.assign(new Error('生活照地址无效，请选择本地图片上传'), { status: 400 })
      v = list.map(safeImageUrl)
    }
    else if (k === 'tags') v = safeArray(v, 12, 300)
    else if (['visible_nearby', 'invisible'].includes(k)) v = v ? 1 : 0
    else if (['gender', 'birth_year', 'height', 'weight'].includes(k)) v = v === '' || v === null ? null : clamp(v, 0, 2200, null)
    else if (k === 'lat') v = v === '' || v === null ? null : clamp(v, -90, 90, null)
    else if (k === 'lng') v = v === '' || v === null ? null : clamp(v, -180, 180, null)
    else v = String(v).slice(0, 500)
    clean[k] = v
    sets.push(k + '=?')
    params.push(jsonFields.includes(k) ? JSON.stringify(v) : v)
  }
  // 照片类型与照片按下标对齐；仅对新增/变更的照片做服务端质量校验（软失败不阻断）
  let aiHints = [], nextTypes
  if (clean.photos !== undefined) {
    const changed = clean.photos.filter((u, i) => oldPhotos[i] !== u)
    for (const u of changed) {
      const r = await photoCheck.checkPhoto(u)
      if (r.checked && !r.ok) {
        localAudit.logAudit(userId, 'photo', u.slice(0, 120), 'rejected', [r.reason])
        throw Object.assign(new Error(r.reason), { status: 400 })
      }
      aiHints.push(r.ai_hint || '')
    }
    nextTypes = alignPhotoTypes(oldPhotos, oldTypes, clean.photos, pickedTypes, aiHints)
  } else if (pickedTypes !== undefined) {
    nextTypes = photoCheck.sanitizePhotoTypes(pickedTypes, oldPhotos.length)
  }
  if (nextTypes !== undefined) {
    clean.photo_types = nextTypes
    sets.push('photo_types=?')
    params.push(JSON.stringify(nextTypes))
  }
  if (!sets.length) return publicProfile(userId, userId)
  const merged = Object.assign({}, p0, clean)
  const u = get('SELECT role FROM users WHERE id=?', [userId])
  const auditReasons = localAudit.checkProfileConsistency(Object.assign({}, merged, { role: u ? u.role : 'seeker' }))
  if (auditReasons.length) {
    localAudit.logAudit(userId, 'profile', userId, 'rejected', auditReasons)
    throw Object.assign(new Error(auditReasons[0]), { status: 400, reasons: auditReasons })
  }
  localAudit.logAudit(userId, 'profile', userId, 'approved', [])
  sets.push('completeness=?', 'updated_at=?')
  params.push(calcCompleteness(merged), now(), userId)
  tx(() => {
    run('UPDATE profiles SET ' + sets.join(',') + ' WHERE user_id=?', params)
    if (['photos', 'tags', 'values_tags', 'most_highlight', 'most_embarrassing'].some(k => body[k] !== undefined)) {
      const c = calcCompleteness(merged)
      const threshold = settings.num('point_complete_threshold', 80)
      const old = get('SELECT points FROM users WHERE id=?', [userId]).points
      if (c >= threshold && p0.completeness < threshold && old !== undefined) {
        run('UPDATE users SET points=points+?, updated_at=? WHERE id=?', [settings.num('point_complete_profile', 30), now(), userId])
      }
    }
  })
  return publicProfile(userId, userId)
}

const VERIFY_TYPES = ['realname', 'education', 'occupation', 'asset', 'house', 'car']

function formatVerification(v) {
  if (!v) return v
  const fields = jsonParse(v.ocr_fields, {})
  if (fields.id_no) fields.id_no_mask = ocrService.maskId(fields.id_no)
  delete fields.id_no
  const safe = Object.assign({}, v)
  // 原始 OCR 全文/结构化列不直接下发，统一经脱敏后的 ocr 对象输出
  delete safe.ocr_text
  delete safe.ocr_fields
  safe.ocr = { engine: v.ocr_engine || '', status: v.ocr_status || '', text: ocrService.redactText(v.ocr_text), fields }
  const st = verifyExpiry.stateOf(v)
  Object.assign(safe, {
    expiry_state: st.state, expired: st.expired, days_left: st.days_left,
    grace_until: st.grace_until, update_hint: st.expired ? '认证已到期，请更新材料以恢复认证标识' : ''
  })
  return safe
}

async function submitVerification(userId, { type, real_name, id_no, material_url, id_expiry }) {
  if (!VERIFY_TYPES.includes(type)) throw Object.assign(new Error('认证类型不支持'), { status: 400 })
  ensureProfile(userId)
  const id = uid('v_')
  const srcUrl = String(material_url || '').trim().slice(0, 500)
  if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(srcUrl) || srcUrl.includes('..')) {
    throw Object.assign(new Error('请先拍照或上传认证材料'), { status: 400 })
  }
  // OCR 识别认证材料：抽取的字段仅作辅助回填，最终以本地审核与用户手动确认为准
  const ocr = srcUrl
    ? await ocrService.recognizeMaterial({ url: srcUrl, type }).catch(e => ({ ok: false, engine: '', status: 'failed', text: '', fields: {}, reason: e.message }))
    : { ok: false, engine: '', status: '', text: '', fields: {}, reason: '' }
  const ocrFields = ocr.fields || {}
  if (type === 'realname') {
    if (!real_name && ocrFields.real_name) real_name = ocrFields.real_name
    if (!id_no && ocrFields.id_no) id_no = ocrFields.id_no
  }
  // 证件有效期：用户手填严格校验，OCR 辅助抽取脏值静默忽略，绝不阻断提交
  let idExpiry = ''
  if (id_expiry !== undefined && id_expiry !== '') idExpiry = verifyExpiry.normExpiryInput(id_expiry)
  else if (type === 'realname' && ocrFields.id_expiry) {
    try { idExpiry = verifyExpiry.normExpiryInput(ocrFields.id_expiry) } catch (e) { idExpiry = '' }
  }
  const exp = verifyExpiry.computeExpiry(type, { idExpiry })
  const prev = get(`SELECT id FROM verifications WHERE user_id=? AND type=? AND status='approved'
    ORDER BY COALESCE(reviewed_at,created_at) DESC, rowid DESC LIMIT 1`, [userId, type])
  const mask = id_no ? String(id_no).replace(/^(.{4}).+(.{4})$/, '$1**********$2') : ''
  // 第三方 provider 桩：若后台启用并配置了核验服务则先走外部校验，失败不拖垮主流程，退回人工复核
  let provider = 'manual', result = ''
  const checkType = type === 'realname' ? 'realname' : (type === 'education' ? 'education' : '')
  if (checkType && settings.flag(`provider_${checkType}_enabled`, `PROVIDER_${checkType.toUpperCase()}_ENABLED`)) {
    const url = settings.providerUrl(`provider_${checkType}_url`, checkType === 'realname' ? 'VERIFY_PROVIDER_URL' : `PROVIDER_${checkType.toUpperCase()}_URL`)
    if (url) {
      const key = settings.cfg(`provider_${checkType}_key`, '')
      const r = await withProvider(url, '/verify/' + checkType, {
        method: 'POST',
        headers: key ? { 'X-Api-Key': key } : {},
        body: { real_name, id_no, type }
      })
      provider = 'external'
      result = r.error ? ('外部核验异常：' + r.error) : JSON.stringify(r.data || {}).slice(0, 200)
    }
  }
  // 本地审核优先：格式/校验位/生日性别一致性/资料一致性全部本地完成，明文身份证不落库
  const local = localAudit.auditVerification(getProfile(userId), { id, user_id: userId, type, real_name, id_no, material_url })
  const status = local.decision === 'manual' ? 'pending' : local.decision
  const ts = now()
  tx(() => {
    run(`INSERT INTO verifications(id,user_id,type,status,real_name,id_no_mask,material_url,provider,provider_result,review_note,ocr_engine,ocr_status,ocr_text,ocr_fields,expires_at,expires_source,id_expiry,renewed_from,created_at,reviewed_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, userId, type, status, String(real_name || '').slice(0, 40), mask,
      srcUrl, provider, result, local.reasons.join('；'), ocr.engine || '', ocr.status || '',
      ocrService.redactText(ocr.text), JSON.stringify(ocrService.storedFields(ocrFields)),
      exp.expires_at, exp.expires_source, idExpiry, prev ? prev.id : '', ts,
      status === 'pending' ? null : ts])
    if (status === 'approved') {
      run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [userId, type, ts])
      // 实名通过后自动回填空缺的出生年份与性别，避免用户重复手填；用户已有值绝不覆盖
      if (type === 'realname') {
        const info = localAudit.idCardInfo(id_no)
        if (info) {
          const p = getProfile(userId)
          const sets = [], params = []
          if (!p.birth_year) { sets.push('birth_year=?'); params.push(info.birth_year) }
          if (!p.gender) { sets.push('gender=?'); params.push(info.gender) }
          if (sets.length) {
            run('UPDATE profiles SET ' + sets.join(',') + ',completeness=? WHERE user_id=?',
              params.concat(calcCompleteness(Object.assign({}, p, info)), [userId]))
          }
        }
      }
    }
  })
  return formatVerification(get('SELECT * FROM verifications WHERE id=?', [id]))
}

function myVerifications(userId) {
  return all('SELECT * FROM verifications WHERE user_id=? ORDER BY created_at DESC', [userId]).map(formatVerification)
}

function reviewVerification(reviewerId, id, { decision, note }) {
  if (!['approved', 'rejected'].includes(decision)) throw Object.assign(new Error('审核结论无效'), { status: 400 })
  const v = get('SELECT * FROM verifications WHERE id=?', [id])
  if (!v) throw Object.assign(new Error('认证记录不存在'), { status: 404 })
  const reviewer = get('SELECT id,is_admin FROM users WHERE id=?', [reviewerId]) || { id: reviewerId }
  if (!reviewer.is_admin) {
    const owned = get(`SELECT 1 FROM users u LEFT JOIN crm_profiles c ON c.user_id=u.id
                       WHERE u.id=? AND (u.agent_matchmaker_id=? OR c.matchmaker_id=?)`, [v.user_id, reviewerId, reviewerId])
    if (!owned) throw Object.assign(new Error('无权审核非名下相亲者的认证'), { status: 403 })
  }
  const ts = now()
  const exp = decision === 'approved' ? verifyExpiry.computeExpiry(v.type, { idExpiry: v.id_expiry || '', at: ts }) : null
  const renewedFrom = decision === 'approved' && !v.renewed_from
    ? (get(`SELECT id FROM verifications WHERE user_id=? AND type=? AND id<>? AND status='approved'
       ORDER BY COALESCE(reviewed_at,created_at) DESC, rowid DESC LIMIT 1`, [v.user_id, v.type, id]) || {}).id || ''
    : (v.renewed_from || '')
  tx(() => {
    if (decision === 'approved') {
      run(`UPDATE verifications SET status=?, review_note=?, reviewer_id=?, reviewed_at=?,
        expires_at=?, expires_source=?, id_expiry=?, renewed_from=? WHERE id=?`,
        [decision, String(note || '').slice(0, 300), reviewerId, ts,
          exp.expires_at, exp.expires_source, v.id_expiry || '', renewedFrom, id])
      run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [v.user_id, v.type, ts])
      if (v.type === 'occupation') run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [v.user_id, 'name_enterprise', ts])
    } else {
      run('UPDATE verifications SET status=?, review_note=?, reviewer_id=?, reviewed_at=? WHERE id=?',
        [decision, String(note || '').slice(0, 300), reviewerId, ts, id])
    }
  })
  const expiryTip = exp && exp.expires_at ? ('；有效期至 ' + exp.expires_at.slice(0, 10)) : ''
  notifications.push(v.user_id, {
    type: 'verification_reviewed', title: decision === 'approved' ? '认证已通过' : '认证未通过',
    body: (VERIFY_TYPES[v.type] || v.type) + expiryTip + (note ? ('；审核备注：' + String(note).slice(0, 100)) : ''),
    link: '/me/profile', ref_id: id
  })
  return formatVerification(get('SELECT * FROM verifications WHERE id=?', [id]))
}

function recordVisit(viewerId, viewedId) {
  if (!viewerId || viewerId === viewedId) return
  const p = get('SELECT invisible FROM profiles WHERE user_id=?', [viewedId])
  if (p && p.invisible) return
  run('INSERT INTO visit_logs(id,viewer_id,viewed_id,created_at) VALUES(?,?,?,?)', [uid('vst_'), viewerId, viewedId, now()])
}

function myVisits(userId, vip) {
  if (!vip) return { allowed: false, items: [], tip: '开通 VIP 可查看谁看过我' }
  const rows = all('SELECT viewer_id, MAX(created_at) AS at FROM visit_logs WHERE viewed_id=? GROUP BY viewer_id ORDER BY at DESC LIMIT 30', [userId])
  return { allowed: true, items: rows.map(r => Object.assign(publicProfile(r.viewer_id, userId), { viewed_at: r.at })).filter(Boolean) }
}

function blockUser(userId, targetId) {
  if (userId === targetId) throw Object.assign(new Error('不能屏蔽自己'), { status: 400 })
  run('INSERT OR IGNORE INTO blocks(user_id,blocked_id,created_at) VALUES(?,?,?)', [userId, targetId, now()])
  return { ok: true }
}
function unblockUser(userId, targetId) {
  run('DELETE FROM blocks WHERE user_id=? AND blocked_id=?', [userId, targetId])
  return { ok: true }
}
function myBlocks(userId) {
  return all('SELECT blocked_id FROM blocks WHERE user_id=?', [userId]).map(r => publicProfile(r.blocked_id, userId)).filter(Boolean)
}

function isBlockedEither(a, b) {
  return !!get('SELECT 1 FROM blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)', [a, b, b, a])
}

function inPrivacyZone(profile, lat, lng) {
  const raw = jsonParse(profile && profile.privacy_zones, [])
  const zones = Array.isArray(raw) ? raw.slice(0, 10) : []
  if (!zones.length || lat == null || lng == null) return false
  return zones.some(z => {
    const zl = Number(z.lat), zg = Number(z.lng), r = Number(z.radius_km || 1)
    if (!Number.isFinite(zl) || !Number.isFinite(zg)) return false
    return distanceKm(lat, lng, zl, zg) <= r
  })
}

// 与 calcCompleteness 同口径的待补项清单，供红娘辅导自己相亲团成员完善资料
const COMPLETENESS_LABELS = {
  gender: '性别', birth_year: '出生年份', height: '身高', city: '所在城市',
  education: '学历', occupation: '职业', income: '收入', about: '自我介绍',
  marriage_view: '婚恋观', values_tags: '价值观标签', most_highlight: '最精彩的事', most_embarrassing: '最糗的事'
}
function missingItems(userId) {
  const p = getProfile(userId)
  if (!p) return ['尚未填写婚恋资料']
  const missing = Object.keys(COMPLETENESS_LABELS).filter(k => {
    const v = p[k]
    if (v === null || v === undefined || v === '') return true
    if (k === 'values_tags') { const l = jsonParse(v, []); return !Array.isArray(l) || !l.length }
    return false
  }).map(k => COMPLETENESS_LABELS[k])
  const photos = Array.isArray(p.photos) ? p.photos : jsonParse(p.photos, [])
  const tags = Array.isArray(p.tags) ? p.tags : jsonParse(p.tags, [])
  if (photos.length < 3) missing.push('生活照片（至少 3 张）')
  if (tags.length < 3) missing.push('个性标签（至少 3 个）')
  const realname = verifyExpiry.effectiveOf(userId, 'realname')
  if (!realname) missing.push('证件实名认证')
  else if (realname.expired) missing.push('更新已到期的实名认证材料')
  else if (realname.state === 'expiring') missing.push('实名认证即将到期，建议提前更新')
  return missing
}

// 红娘查看自己相亲团成员资料：完整度 + 缺项 + 核心婚恋资料 + 认证状态（零身份证明文，归属严格隔离）
function circleMemberProfile(matchmakerId, userId) {
  const access = require('./access')
  if (!access.isOwnedByMatchmaker({ id: matchmakerId }, userId)) {
    throw Object.assign(new Error('仅可查看自己相亲团成员的资料'), { status: 403 })
  }
  const pub = publicProfile(userId, matchmakerId)
  if (!pub) throw Object.assign(new Error('成员不存在'), { status: 404 })
  const crm = get('SELECT stage, internal_tags, last_followup_at, next_followup_at FROM crm_profiles WHERE user_id=?', [userId]) || {}
  const missing = missingItems(userId)
  return Object.assign({}, pub, {
    trust: trustProfile(userId),
    missing,
    missing_count: missing.length,
    completeness_tip: pub.completeness >= settings.num('point_complete_threshold', 80)
      ? '资料已较完整，可重点协助核对认证与约见意向'
      : '建议优先补齐缺项，资料越完整越容易被匹配与约见',
    crm: Object.assign({}, crm, { internal_tags: jsonParse(crm.internal_tags, []) })
  })
}

module.exports = {
  BADGE_LABELS, VERIFY_TYPES,
  optionChoices, sanitizeOptions, profileOptions, calcCompleteness, getProfile,
  missingItems, circleMemberProfile,
  badgesOf, trustProfile, publicProfile, matchmakerList, updateProfile,
  submitVerification, myVerifications, reviewVerification, recordVisit, myVisits,
  blockUser, unblockUser, myBlocks, isBlockedEither, inPrivacyZone, fuzzyDistance
}
