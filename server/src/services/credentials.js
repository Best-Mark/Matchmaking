'use strict'
// 红娘结业资质：合作培训机构库 + 结业编号规则/查重 + 结业证明 + 人工复核
// 第三方机构查询接口可插拔（预留），异常自动回落人工复核，绝不因外部服务不可用阻断申请
const { get, all, run } = require('../db')
const { now, uid } = require('../utils/helpers')
const { externalJson } = require('../utils/http')
const settings = require('./settings')

const NAME_RE = /^[A-Za-z0-9]{6,40}$/
const IMAGE_RE = /^\/uploads\/[A-Za-z0-9._-]+$/

function normNo(s) {
  return String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '')
}
function normPrefix(s) {
  return String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
}
function cleanText(v, max = 120) {
  return String(v || '').trim().replace(/[\r\n]/g, ' ').slice(0, max)
}
function validImage(s) {
  const v = String(s || '')
  return IMAGE_RE.test(v) && !v.includes('..')
}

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
  const website = body.website !== undefined ? cleanText(body.website, 200) : old.website
  if (website && !/^https?:\/\//i.test(website)) throw Object.assign(new Error('机构官网需以 http:// 或 https:// 开头'), { status: 400 })
  const enabled = body.enabled === undefined ? old.enabled : (body.enabled ? 1 : 0)
  run('UPDATE matchmaker_institutions SET name=?,prefix=?,website=?,note=?,enabled=?,updated_at=? WHERE id=?',
    [name, prefix, website, body.note !== undefined ? cleanText(body.note, 200) : old.note, enabled, now(), id])
  return { ok: true }
}

// 第三方机构查询接口位：未配置走内置机构库+人工复核；已配置且明确查无结果则拦截，异常一律回落人工
async function externalVerify(certificateNo, institution) {
  const enabled = settings.flag('provider_training_verify_enabled')
  const url = settings.cfg('provider_training_verify_url', '')
  if (!enabled || !url || !/^https?:\/\//i.test(url)) return { checked: false, valid: null, note: '' }
  const key = settings.cfg('provider_training_verify_key', '')
  try {
    const res = await externalJson(url, {
      method: 'POST',
      body: { certificate_no: certificateNo, institution_name: institution.name },
      headers: key ? { Authorization: 'Bearer ' + key } : {}
    })
    const d = res.data || {}
    const valid = res.status >= 200 && res.status < 300 && (d.valid === true || d.ok === true)
    return {
      checked: true, valid,
      note: valid ? '培训机构查询接口核验通过，待人工确认' : '培训机构查询未找到该结业编号'
    }
  } catch (e) {
    return { checked: true, valid: null, note: '第三方核验不可用（' + e.message.slice(0, 80) + '），已转人工复核' }
  }
}

function viewOf(r) {
  if (!r) return null
  return {
    id: r.id, user_id: r.user_id, nickname: r.nickname || '', phone: r.phone || '',
    institution_id: r.institution_id, institution_name: r.institution_name,
    certificate_no: r.certificate_no, certificate_image: r.certificate_image,
    graduated_at: r.graduated_at, status: r.status, review_note: r.review_note,
    reviewer_id: r.reviewer_id, reviewed_at: r.reviewed_at, created_at: r.created_at
  }
}

async function submit(userId, body = {}) {
  const u = get('SELECT id, role FROM users WHERE id=?', [userId])
  if (!u) throw Object.assign(new Error('用户不存在'), { status: 404 })
  if (u.role === 'matchmaker') throw Object.assign(new Error('已是红娘角色'), { status: 409 })
  const institution = get('SELECT * FROM matchmaker_institutions WHERE id=? AND enabled=1', [String(body.institution_id || '').trim()])
  if (!institution) throw Object.assign(new Error('请选择合作培训机构；如列表中暂无，请联系平台添加'), { status: 400 })
  const certificateNo = normNo(body.certificate_no)
  if (!NAME_RE.test(certificateNo)) throw Object.assign(new Error('结业编号需为 6~40 位字母或数字'), { status: 400 })
  const prefix = normPrefix(institution.prefix)
  if (prefix && !certificateNo.startsWith(prefix)) {
    throw Object.assign(new Error('结业编号与该机构编号规则不符，应以 ' + prefix + ' 开头'), { status: 400 })
  }
  const image = String(body.certificate_image || '').trim()
  if (!validImage(image)) throw Object.assign(new Error('请上传结业证明图片'), { status: 400 })
  const graduatedAt = cleanText(body.graduated_at, 10)
  if (graduatedAt && !/^\d{4}-\d{2}-\d{2}$/.test(graduatedAt)) {
    throw Object.assign(new Error('结业日期格式应为 YYYY-MM-DD'), { status: 400 })
  }
  if (get("SELECT id FROM matchmaker_credentials WHERE user_id=? AND status='pending'", [userId])) {
    throw Object.assign(new Error('结业资质正在审核中，请等待审核结果'), { status: 409 })
  }
  if (get("SELECT id FROM matchmaker_credentials WHERE certificate_no=? AND status IN ('pending','approved')", [certificateNo])) {
    throw Object.assign(new Error('该结业编号已被登记，请勿重复提交'), { status: 409 })
  }
  const ext = await externalVerify(certificateNo, institution)
  if (ext.checked && ext.valid === false) {
    throw Object.assign(new Error('培训机构查询未找到该结业编号，请核对后重新提交'), { status: 400 })
  }
  const id = uid('cred_'), t = now()
  run(`INSERT INTO matchmaker_credentials(id,user_id,institution_id,institution_name,certificate_no,certificate_image,graduated_at,status,review_note,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,'pending',?,?,?)`,
    [id, userId, institution.id, institution.name, certificateNo, image, graduatedAt, ext.note || '', t, t])
  return { id, status: 'pending', certificate_no: certificateNo, institution_name: institution.name, review_note: ext.note || '' }
}

function latestOf(userId) {
  return viewOf(get(`SELECT c.*, u.nickname, u.phone FROM matchmaker_credentials c
    LEFT JOIN users u ON u.id=c.user_id WHERE c.user_id=? ORDER BY c.created_at DESC LIMIT 1`, [userId]))
}

function approvedOf(userId) {
  return viewOf(get(`SELECT c.*, u.nickname, u.phone FROM matchmaker_credentials c
    LEFT JOIN users u ON u.id=c.user_id
    WHERE c.user_id=? AND c.status='approved' ORDER BY c.reviewed_at DESC LIMIT 1`, [userId]))
}

function listForAdmin({ status = '' } = {}) {
  let sql = `SELECT c.*, u.nickname, u.phone FROM matchmaker_credentials c LEFT JOIN users u ON u.id=c.user_id WHERE 1=1`
  const params = []
  if (['pending', 'approved', 'rejected'].includes(status)) { sql += ' AND c.status=?'; params.push(status) }
  sql += ' ORDER BY CASE c.status WHEN \'pending\' THEN 0 ELSE 1 END, c.created_at DESC LIMIT 100'
  return all(sql, params).map(viewOf)
}

function review(id, { decision, note = '' } = {}, adminId) {
  if (!['approved', 'rejected'].includes(decision)) throw Object.assign(new Error('审核结果无效'), { status: 400 })
  const cur = get('SELECT * FROM matchmaker_credentials WHERE id=?', [id])
  if (!cur) throw Object.assign(new Error('资质申请不存在'), { status: 404 })
  if (cur.status !== 'pending') throw Object.assign(new Error('该申请已审核，不可重复处理'), { status: 409 })
  if (decision === 'approved' && get("SELECT id FROM matchmaker_credentials WHERE certificate_no=? AND status='approved' AND id<>?", [cur.certificate_no, id])) {
    throw Object.assign(new Error('该结业编号已有其他已通过的红娘'), { status: 409 })
  }
  const t = now()
  const r = run('UPDATE matchmaker_credentials SET status=?,review_note=?,reviewer_id=?,reviewed_at=?,updated_at=? WHERE id=? AND status=?',
    [decision, cleanText(note, 200), adminId || null, t, t, id, 'pending'])
  if (!r.changes) throw Object.assign(new Error('该申请已审核，不可重复处理'), { status: 409 })
  require('./notifications').push(cur.user_id, {
    type: 'credential_reviewed',
    title: decision === 'approved' ? '红娘结业资质审核已通过' : '红娘结业资质未通过',
    body: decision === 'approved'
      ? '现在可前往「成为红娘」完成付费入驻或 CDK 兑换'
      : ('原因：' + (cleanText(note, 200) || '结业证明不符合要求') + '，可修改后重新提交'),
    link: '/me/become-matchmaker', ref_id: id
  })
  return { id, status: decision, review_note: cleanText(note, 200) }
}

module.exports = {
  listInstitutions, createInstitution, updateInstitution,
  submit, latestOf, approvedOf, listForAdmin, review,
  externalVerify, normNo
}
