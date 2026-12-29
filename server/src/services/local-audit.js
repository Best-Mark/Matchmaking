'use strict'
// 本地审核引擎：尽可能本地自动完成；仅证件 OCR/公安比对/活体检测等本地不可判定项转人工复核
const { run, all } = require('../db')
const { now, uid, jsonParse } = require('../utils/helpers')
const settings = require('./settings')

const WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const CHECK_CODES = '10X98765432'

function checkIdCard(idNo, name) {
  const s = String(idNo || '').trim().toUpperCase()
  if (!/^\d{17}[\dX]$/.test(s)) return '身份证号格式不正确'
  const y = Number(s.slice(6, 10)), m = Number(s.slice(10, 12)), d = Number(s.slice(12, 14))
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '身份证出生日期无效'
  if (y < 1940 || y > new Date().getFullYear() - 18) return '身份证出生年份超出范围'
  let sum = 0
  for (let i = 0; i < 17; i++) sum += Number(s[i]) * WEIGHTS[i]
  if (CHECK_CODES[sum % 11] !== s[17]) return '身份证校验位不通过'
  if (name && String(name).trim().length < 2) return '真实姓名至少 2 个字'
  return null
}

// 实名通过后可安全回填的资料项：明文身份证不落库，仅在审核当场派生
function idCardInfo(idNo) {
  if (checkIdCard(idNo)) return null
  const s = String(idNo).trim().toUpperCase()
  return {
    birth_year: Number(s.slice(6, 10)),
    gender: Number(s[16]) % 2 === 0 ? 2 : 1
  }
}

function extractContactLeaks(text) {
  const s = String(text || '')
  const patterns = [
    { re: /1[3-9]\d{9}/, label: '手机号' },
    { re: /[a-zA-Z0-9_-]{5,20}?(?:微信|vx|VX|V信)/, label: '微信号' },
    { re: /wx:?\s*[a-zA-Z0-9_-]{5,}/i, label: '微信号' },
    { re: /QQ[:：]?\s*\d{5,12}/i, label: 'QQ号' },
    { re: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/, label: '邮箱' }
  ]
  return patterns.filter(p => p.re.test(s)).map(p => p.label)
}

function checkSensitive(text) {
  const s = String(text || '')
  const dict = settings.json('local_audit_sensitive_dict', [])
  return dict.filter(w => w && s.includes(String(w)))
}

function checkText(text, { blockContact = true } = {}) {
  const reasons = []
  if (settings.flag('local_audit_contact_leak') && blockContact) {
    for (const c of extractContactLeaks(text)) reasons.push('不得在内容中留联系方式：' + c)
  }
  if (settings.flag('local_audit_sensitive_words')) {
    for (const w of checkSensitive(text)) reasons.push('含违规词：' + w)
  }
  return reasons
}

function checkProfileConsistency(profile) {
  const reasons = []
  if (!settings.flag('local_audit_profile_consistency')) return reasons
  const year = new Date().getFullYear()
  const age = profile.birth_year ? year - Number(profile.birth_year) : null
  if (age != null) {
    if (age < 18 || age > 65) reasons.push('年龄须在 18~65 岁之间')
    if (profile.role === 'matchmaker') {
      const min = settings.num('matchmaker_min_age', 22), max = settings.num('matchmaker_max_age', 55)
      if (age < min || age > max) reasons.push(`红娘年龄须在 ${min}~${max} 岁之间`)
    }
  }
  const contactFields = ['about', 'marriage_view', 'family_bg', 'future_plan', 'most_highlight', 'most_embarrassing']
  for (const f of contactFields) {
    for (const c of checkText(profile[f], { blockContact: settings.flag('local_audit_contact_leak') })) {
      reasons.push(f + '：' + c)
    }
  }
  return reasons
}

function logAudit(userId, targetType, targetId, decision, reasons) {
  run('INSERT INTO local_audit_logs(id,user_id,target_type,target_id,decision,reasons,created_at) VALUES(?,?,?,?,?,?,?)',
    [uid('la_'), userId, targetType, targetId || '', decision, JSON.stringify(reasons || []), now()])
}

// 认证材料本地审核：能自动判则自动通过/拒绝，需证件 OCR/公安/活体比对的转人工
function auditVerification(profile, v) {
  const reasons = []
  if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(String(v.material_url || '')) || String(v.material_url).includes('..')) {
    reasons.push('缺少认证材料图片')
  }
  if (v.type === 'realname' && settings.flag('local_audit_idcard')) {
    const err = checkIdCard(v.id_no, v.real_name)
    if (err) reasons.push(err)
  }
  if (settings.flag('local_audit_profile_consistency') && v.type === 'realname') {
    if (v.id_no && /^\d{17}[\dXx]$/.test(String(v.id_no))) {
      const genderBit = Number(String(v.id_no)[16]) % 2
      const expectGender = genderBit === 0 ? 2 : 1 // 17 位奇数为男、偶数为女
      if (profile.gender && Number(profile.gender) !== expectGender) reasons.push('身份证性别与资料性别不一致')
      const birthYear = Number(String(v.id_no).slice(6, 10))
      if (profile.birth_year && Number(profile.birth_year) !== birthYear) reasons.push('身份证出生年份与资料不一致')
    }
  }
  // 材料图片地址含时间戳/随机串，不参与联系方式文本检测，避免误判
  for (const c of checkText(String(v.real_name || ''))) reasons.push(c)
  if (reasons.length) {
    logAudit(v.user_id, 'verification', v.id, 'rejected', reasons)
    return { decision: 'rejected', reasons }
  }
  // 未配置外部实名/活体核验时：本地格式与一致性校验通过即自动通过并授勋章；
  // 配置了外部核验服务则仍转人工复核以等待外部结果
  const extEnabled = settings.flag('provider_realname_enabled') && !!settings.providerUrl('provider_realname_url')
  if (!extEnabled) {
    logAudit(v.user_id, 'verification', v.id, 'approved', ['本地格式与资料一致性校验通过'])
    return { decision: 'approved', reasons: ['本地校验通过'] }
  }
  logAudit(v.user_id, 'verification', v.id, 'manual', ['等待外部核验结果'])
  return { decision: 'manual', reasons: ['待人工复核'] }
}

// 动态内容本地审核：文本敏感词/联系方式外泄 + 图片规格与图中文字 OCR 检测，其余放行或转人工
async function auditMoment(userId, momentId, text, images) {
  const reasons = checkText(String(text || ''))
    .concat((images || []).length > settings.num('moment_max_images', 9) ? ['图片数量超限'] : [])
  if (reasons.length) {
    logAudit(userId, 'moment', momentId, 'rejected', reasons)
    return { decision: 'hidden', reasons }
  }
  const imageAudit = require('./image-audit')
  const imgRes = await imageAudit.auditImages(images || [])
  if (imgRes.decision === 'hidden') {
    logAudit(userId, 'moment', momentId, 'rejected', imgRes.reasons)
    return { decision: 'hidden', reasons: imgRes.reasons }
  }
  if (imgRes.decision === 'manual') {
    logAudit(userId, 'moment', momentId, 'manual', imgRes.reasons)
    return { decision: 'manual', reasons: ['图片待人工复核'] }
  }
  logAudit(userId, 'moment', momentId, 'approved', [])
  return { decision: 'published', reasons: [] }
}

function auditLogs(userId, limit = 50) {
  return all('SELECT * FROM local_audit_logs WHERE user_id=? ORDER BY created_at DESC LIMIT ?', [userId, limit])
    .map(r => Object.assign({}, r, { reasons: jsonParse(r.reasons, []) }))
}

function allAuditLogs(limit = 100) {
  return all('SELECT * FROM local_audit_logs ORDER BY created_at DESC LIMIT ?', [limit])
    .map(r => Object.assign({}, r, { reasons: jsonParse(r.reasons, []) }))
}

// 红娘工作台审计日志仅含名下相亲者，避免跨红娘泄露全站审核细节
function auditLogsOfOperator(operatorId, limit = 100) {
  return all(`SELECT la.* FROM local_audit_logs la
              WHERE la.user_id=? OR la.user_id IN (
                SELECT u.id FROM users u LEFT JOIN crm_profiles c ON c.user_id=u.id
                WHERE u.agent_matchmaker_id=? OR c.matchmaker_id=?
              ) ORDER BY la.created_at DESC LIMIT ?`, [operatorId, operatorId, operatorId, limit])
    .map(r => Object.assign({}, r, { reasons: jsonParse(r.reasons, []) }))
}

module.exports = { checkIdCard, idCardInfo, extractContactLeaks, checkSensitive, checkText, checkProfileConsistency, logAudit, auditVerification, auditMoment, auditLogs, allAuditLogs, auditLogsOfOperator }
