'use strict'
const { get, all, run, tx } = require('../db')
const { now, uid, jsonParse, safeArray, clamp, fuzzyDistance, distanceKm } = require('../utils/helpers')
const { ensureProfile } = require('./users')
const settings = require('./settings')
const localAudit = require('./local-audit')
const notifications = require('./notifications')
const photoCheck = require('./photo-check')
const fusion = require('./fusion')
const { withProvider } = require('../utils/http')

const OPTION_FIELDS = {
  values_tags: 'profile_values_options',
  lifestyle_tags: 'profile_lifestyle_options',
  partner_expect: 'profile_partner_options'
}
const STORY_LIMIT = 300

const MAX_GIFT_TIERS = 3

// 被约方自定约见赠礼门槛：最多三档，每档为 {name, credits}
function sanitizeGiftTiers(raw, userId = '') {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw Object.assign(new Error('赠礼门槛格式无效'), { status: 400 })
  if (raw.length > MAX_GIFT_TIERS) throw Object.assign(new Error('约见赠礼门槛最多三档'), { status: 400 })
  return raw.map(t => {
    const name = String(t && t.name || '').trim().slice(0, 30)
    const credits = Math.round(Number(t && t.credits))
    if (!name) throw Object.assign(new Error('请填写每档赠礼名称'), { status: 400 })
    if (!Number.isInteger(credits) || credits <= 0 || credits > 100000) {
      throw Object.assign(new Error('赠礼权益值须为正整数'), { status: 400 })
    }
    const reasons = localAudit.checkText(name)
    if (reasons.length) {
      localAudit.logAudit(userId, 'gift_tier', '', 'rejected', reasons)
      throw Object.assign(new Error(reasons[0]), { status: 400 })
    }
    return { name, credits }
  })
}

function getGiftTiers(userId) {
  const p = getProfile(userId)
  const tiers = jsonParse(p.gift_tiers, [])
  return Array.isArray(tiers) ? tiers.slice(0, MAX_GIFT_TIERS) : []
}

function setGiftTiers(userId, raw) {
  ensureProfile(userId)
  const tiers = sanitizeGiftTiers(raw, userId)
  run('UPDATE profiles SET gift_tiers=?, updated_at=? WHERE user_id=?', [JSON.stringify(tiers), now(), userId])
  return tiers
}

const BADGE_LABELS = {
  realname: '实名认证', education: '学历认证', occupation: '职业认证',
  house: '有房认证', car: '有车认证', asset: '资产认证', svip: '红娘会员'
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
  const badges = all('SELECT type FROM badges WHERE user_id=?', [userId]).map(b => ({ type: b.type, label: BADGE_LABELS[b.type] || b.type }))
  const ver = all("SELECT type FROM verifications WHERE user_id=? AND status='approved'", [userId]).map(x => x.type)
  for (const t of ver) if (!badges.some(b => b.type === t)) badges.push({ type: t, label: BADGE_LABELS[t] || t })
  return badges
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
    completeness: p.completeness, gift_tiers: getGiftTiers(userId),
    fusion: (!isOwner && viewerId) ? fusion.brief(viewerId, userId) : null,
    created_at: u.created_at, isOwner
  }
}

// 结构化资料选项字典（供表单与前端展示，零联系信息）
function profileOptions() {
  return {
    values: optionChoices('profile_values_options'),
    lifestyle: optionChoices('profile_lifestyle_options'),
    partner: optionChoices('profile_partner_options'),
    photo_types: photoCheck.PHOTO_TYPES.map(v => ({ value: v, label: photoCheck.PHOTO_TYPE_LABELS[v] })),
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
    else if (k === 'photos') v = safeArray(v, settings.num('profile_max_photos', 12), 300)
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

async function submitVerification(userId, { type, real_name, id_no, material_url }) {
  if (!VERIFY_TYPES.includes(type)) throw Object.assign(new Error('认证类型不支持'), { status: 400 })
  ensureProfile(userId)
  const id = uid('v_')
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
  tx(() => {
    run(`INSERT INTO verifications(id,user_id,type,status,real_name,id_no_mask,material_url,provider,provider_result,review_note,created_at,reviewed_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [id, userId, type, status, String(real_name || '').slice(0, 40), mask,
      String(material_url || '').slice(0, 500), provider, result, local.reasons.join('；'), now(),
      status === 'pending' ? null : now()])
    if (status === 'approved') {
      run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [userId, type, now()])
    }
  })
  return get('SELECT * FROM verifications WHERE id=?', [id])
}

function myVerifications(userId) {
  return all('SELECT * FROM verifications WHERE user_id=? ORDER BY created_at DESC', [userId])
}

function reviewVerification(reviewerId, id, { decision, note }) {
  if (!['approved', 'rejected'].includes(decision)) throw Object.assign(new Error('审核结论无效'), { status: 400 })
  const v = get('SELECT * FROM verifications WHERE id=?', [id])
  if (!v) throw Object.assign(new Error('认证记录不存在'), { status: 404 })
  tx(() => {
    run('UPDATE verifications SET status=?, review_note=?, reviewer_id=?, reviewed_at=? WHERE id=?',
      [decision, String(note || '').slice(0, 300), reviewerId, now(), id])
    if (decision === 'approved') {
      run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [v.user_id, v.type, now()])
      if (v.type === 'occupation') run('INSERT OR IGNORE INTO badges(user_id,type,created_at) VALUES(?,?,?)', [v.user_id, 'name_enterprise', now()])
    }
  })
  notifications.push(v.user_id, {
    type: 'verification_reviewed', title: decision === 'approved' ? '认证已通过' : '认证未通过',
    body: (VERIFY_TYPES[v.type] || v.type) + (note ? ('；审核备注：' + String(note).slice(0, 100)) : ''),
    link: '/me/profile', ref_id: id
  })
  return get('SELECT * FROM verifications WHERE id=?', [id])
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

module.exports = {
  BADGE_LABELS, VERIFY_TYPES, MAX_GIFT_TIERS, sanitizeGiftTiers, getGiftTiers, setGiftTiers,
  optionChoices, sanitizeOptions, profileOptions, calcCompleteness, getProfile,
  badgesOf, publicProfile, matchmakerList, updateProfile,
  submitVerification, myVerifications, reviewVerification, recordVisit, myVisits,
  blockUser, unblockUser, myBlocks, isBlockedEither, inPrivacyZone, fuzzyDistance
}
