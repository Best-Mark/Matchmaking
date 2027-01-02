'use strict'
// 认证有效期与权益分层唯一真相源：后台按类型配置有效期 + 身份证到期日取早
// 到期即灰显勋章/诚信降级（不影响会员、礼遇值、已解锁与已约见单），超宽限期才暂停依赖实名的动作
const { get, all, run, cfg } = require('../db')
const { now, uid } = require('../utils/helpers')
const settings = require('./settings')
const notifications = require('./notifications')

const TYPES = ['realname', 'education', 'occupation', 'asset', 'house', 'car']
const TYPE_LABEL = {
  realname: '实名认证', education: '学历认证', occupation: '职业认证',
  asset: '资产认证', house: '房产认证', car: '车辆认证'
}
const DEFAULT_DAYS = { realname: 1825, education: 1095, occupation: 1095, asset: 1095, house: 1095, car: 1095 }
const DAY = 86400000

function enabled() { return cfg('verify_expiry_enabled', '') === '' ? true : cfg('verify_expiry_enabled') === '1' }
function advanceDays() { return settings.num('verify_advance_days', 30) }
function graceDays() { return settings.num('verify_grace_days', 30) }

// 归一 YYYY-MM-DD / YYYY.MM.DD / YYYY年M月D日 / 长期；拒绝非法与已过期日期
function normExpiryInput(raw) {
  const s = String(raw == null ? '' : raw).trim()
  if (!s) return ''
  if (s === '长期' || s.toLowerCase() === 'long_term' || s === '长期有效') return 'long_term'
  const m = s.match(/^((?:19|20)\d{2})\s*[.\-年/]\s*(\d{1,2})\s*[.\-月/]\s*(\d{1,2})\s*日?$/)
  if (!m) throw Object.assign(new Error('证件有效期格式无效，请按 YYYY-MM-DD 填写或选择长期'), { status: 400 })
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw Object.assign(new Error('证件有效期日期无效'), { status: 400 })
  }
  const out = m[1] + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0')
  if (out < now().slice(0, 10)) throw Object.assign(new Error('证件有效期已过期，请更新证件后再提交认证'), { status: 400 })
  return out
}

// 计算本次认证的实际到期时刻：后台按类型有效期与证件到期日取较早者
function computeExpiry(type, { idExpiry = '', at = now() } = {}) {
  if (!enabled()) return { expires_at: null, expires_source: '', policy_at: null, id_card_at: null }
  const days = settings.num('verify_expiry_' + type + '_days', DEFAULT_DAYS[type] || 1095)
  const base = Date.parse(at) || Date.now()
  const policyAt = days > 0 ? new Date(base + days * DAY).toISOString() : null
  const useId = type === 'realname' && cfg('verify_idcard_expiry_enabled', '') !== '0'
  let idAt = null
  if (useId && idExpiry && idExpiry !== 'long_term') idAt = new Date(idExpiry + 'T23:59:59.999Z').toISOString()
  const earlier = idAt && (!policyAt || idAt <= policyAt) ? idAt : policyAt
  return {
    expires_at: earlier || null,
    expires_source: earlier ? (idAt && (!policyAt || idAt <= policyAt) ? 'id_card' : 'policy') : '',
    policy_at: policyAt, id_card_at: idAt
  }
}

// 状态由到期时刻实时推导（无需后台改库状态即自愈）；grace=已过期宽限中，blocked=超宽限期已暂停
function stateOf(v, ref = now()) {
  const refTs = Date.parse(ref) || Date.now()
  if (!v || !enabled() || !v.expires_at) {
    return { state: 'valid', expired: false, expires_at: (v && v.expires_at) || '', expires_source: (v && v.expires_source) || '',
      id_expiry: (v && v.id_expiry) || '', days_left: null, grace_until: '', renewed_from: (v && v.renewed_from) || '' }
  }
  const expTs = Date.parse(v.expires_at)
  const daysLeft = Number.isFinite(expTs) ? Math.ceil((expTs - refTs) / DAY) : null
  const adv = advanceDays(), grace = graceDays()
  let state = 'valid'
  if (daysLeft !== null) {
    if (daysLeft >= 0) state = daysLeft <= adv ? 'expiring' : 'valid'
    else {
      const graceUntil = new Date(expTs + Math.max(0, grace) * DAY).toISOString()
      state = refTs <= Date.parse(graceUntil) ? 'grace' : 'blocked'
      return { state, expired: true, expires_at: v.expires_at, expires_source: v.expires_source || '',
        id_expiry: v.id_expiry || '', days_left: daysLeft, grace_until: graceUntil, renewed_from: v.renewed_from || '' }
    }
  }
  return { state, expired: false, expires_at: v.expires_at, expires_source: v.expires_source || '',
    id_expiry: v.id_expiry || '', days_left: daysLeft, grace_until: '', renewed_from: v.renewed_from || '' }
}

// 每类仅取最新一条已通过认证为当前凭证；更新材料产生新记录后旧记录自动退为历史，留痕不丢
function effectiveOf(userId, type, ref = now()) {
  const row = get(`SELECT * FROM verifications WHERE user_id=? AND type=? AND status='approved'
    ORDER BY COALESCE(reviewed_at,created_at) DESC, created_at DESC, rowid DESC LIMIT 1`, [userId, type])
  if (!row) return null
  return Object.assign({ row }, stateOf(row, ref))
}

function effectiveMap(userId, ref = now()) {
  const out = {}
  for (const t of TYPES) out[t] = effectiveOf(userId, t, ref)
  return out
}

// 勋章与诚信档案：到期（含宽限中）即灰显/待更新，更新通过即恢复
function badgeTypes(userId, ref = now()) {
  return TYPES.filter(t => {
    const e = effectiveOf(userId, t, ref)
    return e && !e.expired
  })
}

// 权益闸门：仅「实名认证已过期且超宽限期」才暂停依赖实名的动作，未做过实名认证不追溯限制
function assertRealnameUsable(userId, action = '办理该业务', ref = now()) {
  const e = effectiveOf(userId, 'realname', ref)
  if (!e || !e.expired || e.state !== 'blocked') return true
  throw Object.assign(new Error('实名认证已于 ' + e.expires_at.slice(0, 10) + ' 到期且超过宽限期，请在「婚恋资料」更新认证材料后再' + action), { status: 403, code: 'VERIFY_EXPIRED' })
}

// 后台到期名单：只取每类当前生效凭证，按到期时间升序，供运营查看与一键提醒
function expiryList({ state = '', type = '' } = {}) {
  const rows = all(`SELECT v.*, u.nickname, u.phone FROM verifications v
    JOIN users u ON u.id=v.user_id
    WHERE v.status='approved' AND v.expires_at IS NOT NULL AND v.expires_at<>''
    ORDER BY v.expires_at ASC`)
  const latest = new Map()
  for (const r of rows) {
    const k = r.user_id + '|' + r.type
    if (!latest.has(k)) latest.set(k, r)
  }
  const ref = now()
  const out = []
  for (const r of latest.values()) {
    if (type && r.type !== type) continue
    const st = stateOf(r, ref)
    if (state && st.state !== state) continue
    out.push({
      id: r.id, user_id: r.user_id, nickname: r.nickname || '未设置昵称', phone: r.phone || '',
      type: r.type, type_label: TYPE_LABEL[r.type] || r.type,
      expires_at: st.expires_at, expires_source: st.expires_source, state: st.state,
      days_left: st.days_left, grace_until: st.grace_until, renewed_from: st.renewed_from,
      updated_at: r.reviewed_at || r.created_at
    })
  }
  return out
}

// 每日自愈扫描：到期前/宽限中/超宽限各推一次幂等通知，绝不改订单、礼遇值或会员权益
function scan(ref = now()) {
  if (!enabled()) return { checked: 0, notified: 0 }
  const rows = all("SELECT * FROM verifications WHERE status='approved' AND expires_at IS NOT NULL AND expires_at<>''")
  const latest = new Map()
  for (const r of rows) {
    const k = r.user_id + '|' + r.type
    const prev = latest.get(k)
    if (!prev || (r.reviewed_at || r.created_at) > (prev.reviewed_at || prev.created_at)) latest.set(k, r)
  }
  let notified = 0
  const dayKey = ref.slice(0, 10)
  for (const v of latest.values()) {
    const st = stateOf(v, ref)
    const label = TYPE_LABEL[v.type] || v.type
    const dateText = st.expires_at.slice(0, 10)
    if (st.state === 'expiring') {
      if (notifications.push(v.user_id, {
        type: 'verify_expiring', title: label + '即将到期',
        body: label + '将于 ' + dateText + ' 到期（剩 ' + st.days_left + ' 天），可在「婚恋资料」提前更新材料',
        link: '/me/profile', ref_id: v.id + ':' + dayKey
      })) notified++
    } else if (st.state === 'grace') {
      if (notifications.push(v.user_id, {
        type: 'verify_expired', title: label + '已到期·请更新材料',
        body: label + '已于 ' + dateText + ' 到期，认证标识暂不可展示；请在 ' + (st.grace_until || '').slice(0, 10) + ' 前更新材料以恢复权益',
        link: '/me/profile', ref_id: v.id + ':expired'
      })) notified++
    } else if (st.state === 'blocked') {
      if (notifications.push(v.user_id, {
        type: 'verify_blocked', title: label + '过期·相关能力已暂停',
        body: label + '已超过更新宽限期，发起直接约见、报名线下活动与红娘入驻核验已暂停；更新材料通过后自动恢复',
        link: '/me/profile', ref_id: v.id + ':blocked'
      })) notified++
    }
  }
  return { checked: latest.size, notified }
}

module.exports = {
  TYPES, TYPE_LABEL, enabled, advanceDays, graceDays, normExpiryInput, computeExpiry,
  stateOf, effectiveOf, effectiveMap, badgeTypes, assertRealnameUsable, expiryList, scan
}
