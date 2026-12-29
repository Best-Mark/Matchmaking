'use strict'
// 认证材料 OCR：后台第三方 OCR 优先 → 本地 tesseract.js 中文离线识别 → 人工复核兜底
// 任何失败都不阻断认证提交；明文身份证仅用于当场回填与本地审核，绝不落库
const fs = require('fs')
const path = require('path')
const config = require('../config')
const settings = require('./settings')
const localAudit = require('./local-audit')
const blur = require('./blur')
const { withProvider } = require('../utils/http')

const OCR_TIMEOUT_MS = 25000
let queue = Promise.resolve()

function langPath() {
  const base = path.join(__dirname, '..', '..', 'node_modules', '@tesseract.js-data', 'chi_sim')
  for (const sub of ['4.0.0_best_int', '4.0.0']) {
    const dir = path.join(base, sub)
    if (fs.existsSync(path.join(dir, 'chi_sim.traineddata.gz'))) return dir
  }
  return ''
}

function maskId(s) {
  return String(s || '').replace(/^(.{4}).+(.{4})$/, '$1**********$2')
}

function normalizeText(raw) {
  return String(raw || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 2000)
}

// 身份证人像面字段抽取：OCR 结果为辅助输入，最终以本地 GB11643 校验为准
function parseIdCardText(text) {
  const t = normalizeText(text)
  const compact = t.replace(/\s+/g, '')
  const idMatch = compact.match(/(\d{17}[\dXx])/)
  const nameMatch = compact.match(/姓名[:：]?([\u4e00-\u9fa5·]{2,8})/)
  const genderMatch = t.match(/性\s*别\s*[:：]?\s*([男女])/)
  const birthMatch = t.match(/(?:\d{4}\s*年\s*)?(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/)
  const idNo = idMatch ? idMatch[1].toUpperCase() : ''
  const info = idNo ? localAudit.idCardInfo(idNo) : null
  // 截断到下一个证件字段标签，避免把「性别/民族」等粘进姓名
  let realName = nameMatch ? nameMatch[1].split(/(?:性别|民族|出生|住址|公民|身份|文化程度|婚姻状况)/)[0].replace(/[·\s]/g, '') : ''
  if (realName.length > 4) realName = realName.slice(0, 4)
  const gender = genderMatch ? (genderMatch[1] === '男' ? 1 : 2) : (info ? info.gender : null)
  const birthYear = birthMatch ? Number(birthMatch[1]) : (info ? info.birth_year : null)
  const idValid = !!(info && (!realName || !localAudit.checkIdCard(idNo, realName)))
  return {
    real_name: realName,
    id_no: idNo,
    gender,
    birth_year: birthYear,
    id_valid: idValid,
    side: (t.includes('签发机关') || t.includes('有效期限')) && !idNo ? 'back' : 'front',
    hint: !idNo
      ? ((t.includes('签发机关') || t.includes('有效期限')) ? '识别到身份证国徽面，请改拍人像面' : '未识别到身份证号，请重拍并核对')
      : (!idValid ? '识别到的证件号未通过本地校验，请核对后手动填写' : '')
  }
}

const KEYWORDS = {
  education: ['毕业', '学历', '学位', '本科', '硕士', '博士', '专科', '大学', '学院', '学信网'],
  occupation: ['单位', '职务', '岗位', '在职', '工作', '执业', '资格', '职称', '劳动合同'],
  house: ['不动产权', '房产证', '房屋所有权', '权利人', '面积', '住房', '房产'],
  car: ['机动车', '行驶证', '登记证书', '号牌', '所有人', '车辆'],
  asset: ['银行', '存款', '资产', '收入', '理财', '流水', '证明']
}

function parseByType(text, type) {
  const t = normalizeText(text)
  if (type === 'realname') return parseIdCardText(t)
  const words = KEYWORDS[type] || []
  const matched = words.filter(w => t.includes(w))
  return {
    matched,
    summary: t.slice(0, 300),
    hint: matched.length ? '已识别到证件关键信息，供红娘复核参考' : '未识别到明确证件关键词，将由红娘人工复核'
  }
}

async function localRecognize(buffer) {
  const lang = langPath()
  if (!lang) return { ok: false, engine: 'local', reason: '本地中文语言包未安装' }
  const job = queue.then(async () => {
    const { createWorker } = require('tesseract.js')
    let worker = null
    try {
      worker = await createWorker('chi_sim', 1, {
        langPath: lang,
        gzip: true,
        cachePath: path.join(config.DATA_DIR, '.tess-cache'),
        logger: () => {}
      })
      const r = await worker.recognize(buffer)
      return { ok: true, engine: 'local', text: normalizeText(r && r.data && r.data.text) }
    } catch (e) {
      return { ok: false, engine: 'local', reason: '本地识别异常：' + e.message }
    } finally {
      if (worker) { try { await worker.terminate() } catch (e) {} }
    }
  })
  queue = job.catch(() => {})
  let timer
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('本地 OCR 超时')), OCR_TIMEOUT_MS)
  })
  try { return await Promise.race([job, guard]) }
  catch (e) { return { ok: false, engine: 'local', reason: e.message } }
  finally { clearTimeout(timer) }
}

// 统一识别入口，返回 { ok, engine, status, text, fields, reason }
// fields.id_no 仅在接口响应中返回前端辅助回填；入库前须经 storedFields 脱敏
async function recognizeMaterial({ url, type = 'realname' }) {
  const src = String(url || '').trim().slice(0, 500)
  if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(src) && !/^https?:\/\//i.test(src)) {
    return { ok: false, engine: '', status: 'invalid', text: '', fields: {}, reason: '图片地址无效' }
  }
  if (!settings.flag('provider_ocr_enabled', 'PROVIDER_OCR_ENABLED')) {
    return { ok: false, engine: 'disabled', status: 'disabled', text: '', fields: {}, reason: 'OCR 识别未启用，转人工复核' }
  }
  let buffer
  try { buffer = await blur.fetchBinary(src) }
  catch (e) { return { ok: false, engine: '', status: 'invalid', text: '', fields: {}, reason: '图片读取失败：' + e.message } }

  let raw = null, engine = 'local'
  const extUrl = settings.providerUrl('provider_ocr_url', 'PROVIDER_OCR_URL')
  if (extUrl) {
    const key = settings.cfg('provider_ocr_key', '')
    const r = await withProvider(extUrl, '/ocr/' + encodeURIComponent(type), {
      method: 'POST',
      headers: key ? { 'X-Api-Key': key } : {},
      body: { image_url: src, type, mode: 'idcard', provider: settings.providerOf('ocr', 'custom') },
      timeout: OCR_TIMEOUT_MS
    })
    engine = 'external'
    if (!r.error && r.status >= 200 && r.status < 300 && r.data) {
      raw = String(r.data.text || r.data.words || '').trim()
      if (!raw && r.data.fields && typeof r.data.fields === 'object') {
        raw = Object.values(r.data.fields).map(v => String(v || '')).join(' ')
      }
    }
    if (!raw) {
      const local = await localRecognize(buffer)
      engine = local.ok ? 'local' : 'external'
      if (local.ok) raw = local.text
      else return { ok: false, engine: 'external', status: 'failed', text: '', fields: {},
        reason: '第三方 OCR 不可用且本地识别失败：' + (r.error || local.reason) }
    }
  } else {
    const local = await localRecognize(buffer)
    if (!local.ok) return { ok: false, engine: 'local', status: 'failed', text: '', fields: {}, reason: local.reason }
    raw = local.text
  }

  const fields = parseByType(raw, type)
  return {
    ok: !!raw,
    engine,
    status: raw ? 'done' : 'empty',
    text: raw.slice(0, 2000),
    fields,
    reason: raw ? '' : '未识别到文字'
  }
}

// 入库脱敏：OCR 明文身份证绝不落库
function storedFields(fields) {
  const f = fields && typeof fields === 'object' ? fields : {}
  const out = Object.assign({}, f)
  if (out.id_no) out.id_no_mask = maskId(out.id_no)
  delete out.id_no
  return out
}

// OCR 全文同样脱敏：18/15 位身份证号与 11 位手机号一律掩码后再入库/下发
function redactText(raw) {
  return String(raw || '')
    .replace(/\b\d{17}[\dXx]\b/g, m => maskId(m))
    .replace(/\b\d{15}\b/g, m => maskId(m))
    .replace(/\b1[3-9]\d{9}\b/g, m => m.slice(0, 3) + '****' + m.slice(7))
    .slice(0, 2000)
}

module.exports = { langPath, parseIdCardText, parseByType, recognizeMaterial, storedFields, redactText, maskId }
