'use strict'
// 红娘结业凭证：合作培训机构独立发放结业编号（按时段配额 + 全局唯一），编号即凭证、唯一核销自动准入
const { get, all, run, tx } = require('../db')
const { now, uid } = require('../utils/helpers')
const { hashPassword, verifyPassword, signToken } = require('../utils/auth')
const settings = require('./settings')

const CODE_RE = /^[A-Z0-9]{6,40}$/
const PHONE_RE = /^1[3-9]\d{9}$/

function normNo(s) {
  return String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '')
}
function normPrefix(s) {
  return String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
}
function cleanText(v, max = 120) {
  return String(v || '').trim().replace(/[\r\n]/g, ' ').slice(0, max)
}
function checkDigit(digits) {
  let sum = 0
  for (let i = 0; i < digits.length; i++) sum += Number(digits[i]) * (digits.length - i + 1)
  return String(sum % 10)
}

// 合作培训机构库
function listInstitutions(onlyEnabled = true) {
  const rows = onlyEnabled
    ? all('SELECT * FROM matchmaker_institutions WHERE enabled=1 ORDER BY name')
    : all('SELECT * FROM matchmaker_institutions ORDER BY enabled DESC, name')
  return rows.map(r => ({
    id: r.id, name: r.name, prefix: r.prefix, website: r.website,
    note: r.note, enabled: !!r.enabled, created_at: r.created_at
  }))
}
function createInstitution(body = {}) {
  const name = cleanText(body.name, 60)
  if (!name) throw Object.assign(new Error('请填写培训机构名称'), { status: 400 })
  if (get('SELECT id FROM matchmaker_institutions WHERE name=?', [name])) {
    throw Object.assign(new Error('该培训机构已在机构库中'), { status: 409 })
  }
  const prefix = normPrefix(body.prefix)
  if (!prefix) throw Object.assign(new Error('请填写机构结业编号前缀（用于发号）'), { status: 400 })
  const website = cleanText(body.website, 200)
  if (website && !/^https?:\/\//i.test(website)) throw Object.assign(new Error('机构官网需以 http:// 或 https:// 开头'), { status: 400 })
  const id = uid('inst_'), t = now()
  run('INSERT INTO matchmaker_institutions(id,name,prefix,website,note,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    [id, name, prefix, website, cleanText(body.note, 200), body.enabled === false ? 0 : 1, t, t])
  return { id, name, prefix, website }
}
function updateInstitution(id, body = {}) {
  const old = get('SELECT * FROM matchmaker_institutions WHERE id=?', [id])
  if (!old) throw Object.assign(new Error('培训机构不存在'), { status: 404 })
  const name = body.name !== undefined ? cleanText(body.name, 60) : old.name
  if (!name) throw Object.assign(new Error('请填写培训机构名称'), { status: 400 })
  if (name !== old.name && get('SELECT id FROM matchmaker_institutions WHERE name=?', [name])) {
    throw Object.assign(new Error('该培训机构已在机构库中'), { status: 409 })
  }
  const prefix = body.prefix !== undefined ? normPrefix(body.prefix) : old.prefix
  if (!prefix) throw Object.assign(new Error('请填写机构结业编号前缀（用于发号）'), { status: 400 })
  const website = body.website !== undefined ? cleanText(body.website, 200) : old.website
  if (website && !/^https?:\/\//i.test(website)) throw Object.assign(new Error('机构官网需以 http:// 或 https:// 开头'), { status: 400 })
  const enabled = body.enabled === undefined ? old.enabled : (body.enabled ? 1 : 0)
  run('UPDATE matchmaker_institutions SET name=?,prefix=?,website=?,note=?,enabled=?,updated_at=? WHERE id=?',
    [name, prefix, website, body.note !== undefined ? cleanText(body.note, 200) : old.note, enabled, now(), id])
  return { ok: true }
}

// 机构独立管理员账号（不占 users 表，不属红娘/相亲者业务角色）
function createInstitutionAdmin(body = {}) {
  const institution = get('SELECT id,name,enabled FROM matchmaker_institutions WHERE id=?', [String(body.institution_id || '').trim()])
  if (!institution) throw Object.assign(new Error('培训机构不存在'), { status: 404 })
  const phone = String(body.phone || '').trim()
  if (!PHONE_RE.test(phone)) throw Object.assign(new Error('请输入正确机构管理员手机号'), { status: 400 })
  if (String(body.password || '').length < 6) throw Object.assign(new Error('密码至少 6 位'), { status: 400 })
  if (get('SELECT id FROM institution_admins WHERE phone=?', [phone])) throw Object.assign(new Error('该机构管理员手机号已存在'), { status: 409 })
  const id = uid('org_'), t = now()
  run('INSERT INTO institution_admins(id,institution_id,phone,password_hash,name,status,created_at,updated_at) VALUES(?,?,?,?,?,\'active\',?,?)',
    [id, institution.id, phone, hashPassword(String(body.password)), cleanText(body.name, 30), t, t])
  return { id, institution_id: institution.id, institution_name: institution.name, phone, name: cleanText(body.name, 30) }
}
function listInstitutionAdmins() {
  return all(`SELECT a.id,a.institution_id,a.phone,a.name,a.status,a.last_login_at,a.created_at,i.name AS institution_name
    FROM institution_admins a JOIN matchmaker_institutions i ON i.id=a.institution_id ORDER BY a.created_at DESC`)
}
function setInstitutionAdminStatus(id, enabled) {
  const r = run('UPDATE institution_admins SET status=?,updated_at=? WHERE id=?', [enabled ? 'active' : 'disabled', now(), id])
  if (!r.changes) throw Object.assign(new Error('机构管理员不存在'), { status: 404 })
  return { ok: true }
}
function loginInstitutionAdmin(phone, password) {
  const a = get('SELECT * FROM institution_admins WHERE phone=?', [String(phone || '').trim()])
  if (!a || a.status !== 'active' || !verifyPassword(password, a.password_hash)) {
    throw Object.assign(new Error('机构账号或密码不正确'), { status: 401 })
  }
  const inst = get('SELECT * FROM matchmaker_institutions WHERE id=?', [a.institution_id])
  if (!inst || !inst.enabled) throw Object.assign(new Error('所属培训机构已停用'), { status: 403 })
  run('UPDATE institution_admins SET last_login_at=? WHERE id=?', [now(), a.id])
  const token = signToken({ kind: 'institution', org_id: a.id })
  return { token, org: { id: a.id, name: a.name, phone: a.phone, institution_id: inst.id, institution_name: inst.name, prefix: inst.prefix } }
}

// 日/周/月时段窗口（UTC 自然时段，前缀比较稳定）
function periodWindow(period, ref = new Date()) {
  const y = ref.getUTCFullYear(), m = ref.getUTCMonth(), d = ref.getUTCDate()
  let start, end
  if (period === 'day') {
    start = new Date(Date.UTC(y, m, d))
    end = new Date(Date.UTC(y, m, d + 1))
  } else if (period === 'week') {
    const dow = (ref.getUTCDay() + 6) % 7
    start = new Date(Date.UTC(y, m, d - dow))
    end = new Date(Date.UTC(y, m, d - dow + 7))
  } else {
    start = new Date(Date.UTC(y, m, 1))
    end = new Date(Date.UTC(y, m + 1, 1))
  }
  return { start: start.toISOString(), end: end.toISOString() }
}
function quotaOf(institutionId, ref) {
  const period = ['day', 'week', 'month'].includes(settings.cfg('certificate_quota_period', 'month'))
    ? settings.cfg('certificate_quota_period', 'month') : 'month'
  const limit = settings.num('certificate_quota_limit', 100)
  const win = periodWindow(period, ref)
  const issued = get('SELECT COUNT(*) AS n FROM certificate_numbers WHERE institution_id=? AND issued_at>=? AND issued_at<?',
    [institutionId, win.start, win.end]).n
  return {
    period, period_label: ({ day: '自然日', week: '自然周', month: '自然月' })[period],
    limit, issued, remaining: Math.max(0, limit - issued),
    start: win.start.slice(0, 10), end: win.end.slice(0, 10)
  }
}

function issueCertificates(institutionId, adminId, body = {}) {
  const inst = get('SELECT * FROM matchmaker_institutions WHERE id=? AND enabled=1', [institutionId])
  if (!inst) throw Object.assign(new Error('培训机构不存在或已停用'), { status: 404 })
  const count = Math.floor(Number(body.count))
  if (!Number.isFinite(count) || count < 1 || count > 50) throw Object.assign(new Error('单次发放数量须为 1~50'), { status: 400 })
  const studentName = cleanText(body.student_name, 40)
  const expiresAt = cleanText(body.expires_at, 10)
  if (expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) throw Object.assign(new Error('有效期格式应为 YYYY-MM-DD'), { status: 400 })
  const note = cleanText(body.note, 200)
  const prefix = normPrefix(inst.prefix) || 'C'
  const codes = []
  tx(() => {
    const q = quotaOf(institutionId)
    if (q.limit <= 0) throw Object.assign(new Error('当前暂停发放结业编号'), { status: 403 })
    if (q.issued + count > q.limit) {
      throw Object.assign(new Error('本' + q.period_label + '发放配额不足：已发 ' + q.issued + ' / 上限 ' + q.limit + '，剩余 ' + q.remaining), { status: 409 })
    }
    for (let i = 0; i < count; i++) {
      const row = get("SELECT value FROM config WHERE key='certificate_code_seq'")
      const seq = Math.max(Number(row && row.value) || 0, 0) + 1
      run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',
        ['certificate_code_seq', String(seq), now()])
      const digits = String(seq).padStart(6, '0')
      const code = prefix + digits + checkDigit(digits)
      const id = uid('cert_'), t = now()
      run(`INSERT INTO certificate_numbers(id,institution_id,code,student_name,status,issued_by,issued_at,expires_at,note,created_at)
           VALUES(?,?,?,?,'unused',?,?,?,?,?)`,
        [id, institutionId, code, studentName, adminId || null, t, expiresAt || null, note, t])
      codes.push({ id, code, student_name: studentName, status: 'unused', issued_at: t, expires_at: expiresAt || '' })
    }
  })
  return { items: codes, quota: quotaOf(institutionId) }
}

function listCertificates({ institution_id = '', status = '', limit = 100 } = {}) {
  let sql = `SELECT c.*, i.name AS institution_name, a.name AS issuer_name, u.nickname AS used_by_nickname
    FROM certificate_numbers c JOIN matchmaker_institutions i ON i.id=c.institution_id
    LEFT JOIN institution_admins a ON a.id=c.issued_by LEFT JOIN users u ON u.id=c.used_by WHERE 1=1`
  const params = []
  if (institution_id) { sql += ' AND c.institution_id=?'; params.push(institution_id) }
  if (['unused', 'used', 'revoked'].includes(status)) { sql += ' AND c.status=?'; params.push(status) }
  sql += ' ORDER BY c.issued_at DESC LIMIT ' + Math.min(Math.max(Number(limit) || 100, 1), 300)
  return all(sql, params).map(r => ({
    id: r.id, institution_id: r.institution_id, institution_name: r.institution_name,
    code: r.code, student_name: r.student_name, status: r.status,
    issued_by_name: r.issuer_name || '', issued_at: r.issued_at,
    used_by: r.used_by, used_by_nickname: r.used_by_nickname || '', used_at: r.used_at,
    revoked_at: r.revoked_at, expires_at: r.expires_at, note: r.note
  }))
}

function revokeCertificate(id, institutionId) {
  const r = run("UPDATE certificate_numbers SET status='revoked', revoked_at=? WHERE id=? AND status='unused' AND (?='' OR institution_id=?)",
    [now(), id, institutionId || '', institutionId || ''])
  if (!r.changes) throw Object.assign(new Error('编号不存在、已使用或已撤销'), { status: 409 })
  return { ok: true }
}

// C 端实时查询编号状态（不暴露使用者身份）
function lookupCertificate(code) {
  const clean = normNo(code)
  if (!clean) return { valid: false, reason: '请输入结业编号' }
  const c = get(`SELECT c.*, i.name AS institution_name FROM certificate_numbers c
    JOIN matchmaker_institutions i ON i.id=c.institution_id WHERE c.code=?`, [clean])
  if (!c) return { valid: false, reason: '未找到该结业编号，请向培训机构核对' }
  if (c.status === 'revoked') return { valid: false, reason: '该结业编号已撤销' }
  if (c.status === 'used' || c.used_by) return { valid: false, reason: '该结业编号已被使用，不可重复绑定' }
  if (c.expires_at && c.expires_at < now().slice(0, 10)) return { valid: false, reason: '该结业编号已过期' }
  return { valid: true, code: c.code, institution_name: c.institution_name, student_name: c.student_name, expires_at: c.expires_at || '' }
}

// 编号即凭证：唯一核销，自动获得红娘准入资格（一个编号只对应一个红娘角色）
function verifyByCode(userId, code) {
  require('./verify-expiry').assertRealnameUsable(userId, '核验红娘入驻资质')
  const u = get('SELECT id,role FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') throw Object.assign(new Error('已是红娘角色'), { status: 409 })
  const clean = normNo(code)
  if (!CODE_RE.test(clean)) throw Object.assign(new Error('结业编号格式不正确'), { status: 400 })
  const info = lookupCertificate(clean)
  if (!info.valid) throw Object.assign(new Error(info.reason), { status: 400 })
  const c = get('SELECT * FROM certificate_numbers WHERE code=?', [clean])
  tx(() => {
    const changed = run("UPDATE certificate_numbers SET status='used', used_by=?, used_at=? WHERE id=? AND status='unused' AND used_by IS NULL",
      [userId, now(), c.id])
    if (!changed.changes) throw Object.assign(new Error('该结业编号已被使用，不可重复绑定'), { status: 409 })
    const t = now()
    run(`INSERT INTO matchmaker_credentials(id,user_id,institution_id,institution_name,certificate_no,certificate_image,graduated_at,status,review_note,reviewer_id,reviewed_at,created_at,updated_at)
         VALUES(?,?,?,?,?,'','','approved','结业编号核验通过','system',?,?,?)`,
      [uid('cred_'), userId, c.institution_id, info.institution_name, clean, t, t, t])
  })
  require('./notifications').push(userId, {
    type: 'credential_verified',
    title: '结业编号核验通过',
    body: '已核验 ' + info.institution_name + ' 结业编号 ' + clean + '，已取得红娘准入资格，可继续支付入驻费（前期种子红娘可使用平台发放的入驻费抵扣码）',
    link: '/me/become-matchmaker', ref_id: c.id
  })
  return { ok: true, id: c.id, certificate_no: clean, institution_name: info.institution_name, student_name: info.student_name }
}

function latestOf(userId) {
  return get(`SELECT id,user_id,institution_id,institution_name,certificate_no,status,review_note,reviewed_at,created_at
    FROM matchmaker_credentials WHERE user_id=? ORDER BY created_at DESC LIMIT 1`, [userId]) || null
}
function approvedOf(userId) {
  return get(`SELECT id,user_id,institution_id,institution_name,certificate_no,status,review_note,reviewed_at,created_at
    FROM matchmaker_credentials WHERE user_id=? AND status='approved' ORDER BY reviewed_at DESC LIMIT 1`, [userId]) || null
}

module.exports = {
  listInstitutions, createInstitution, updateInstitution,
  createInstitutionAdmin, listInstitutionAdmins, setInstitutionAdminStatus, loginInstitutionAdmin,
  quotaOf, issueCertificates, listCertificates, revokeCertificate, lookupCertificate, verifyByCode,
  latestOf, approvedOf, normNo
}
