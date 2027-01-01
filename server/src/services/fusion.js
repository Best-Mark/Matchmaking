'use strict'
// 匹配融合度唯一口径：结构化资料加权计算；C 端只给等级与共同标签，红娘工作台给精确分与逐项明细
const { get } = require('../db')
const settings = require('./settings')

const DIMENSIONS = [
  { key: 'values', label: '价值观', weight: 0.35 },
  { key: 'lifestyle', label: '生活方式', weight: 0.20 },
  { key: 'expectation', label: '择偶期待', weight: 0.15 },
  { key: 'basic', label: '基础条件', weight: 0.20 },
  { key: 'depth', label: '资料与认证', weight: 0.10 }
]

function arr(p, key) {
  const v = p && p[key]
  const list = Array.isArray(v) ? v : (() => { try { return JSON.parse(v || '[]') } catch (e) { return [] } })()
  return Array.isArray(list) ? list.filter(x => typeof x === 'string' && x) : []
}

function overlap(a, b) {
  const sa = new Set(a), sb = new Set(b)
  if (!sa.size || !sb.size) return { score: 50, shared: [], unknown: true }
  const shared = [...sa].filter(x => sb.has(x))
  return { score: Math.round(200 * shared.length / (sa.size + sb.size)), shared, unknown: false }
}

function expectationFit(a, b) {
  const signalsB = new Set([...arr(b, 'values_tags'), ...arr(b, 'lifestyle_tags'), ...arr(b, 'partner_expect')])
  const signalsA = new Set([...arr(a, 'values_tags'), ...arr(a, 'lifestyle_tags'), ...arr(a, 'partner_expect')])
  const ea = arr(a, 'partner_expect'), eb = arr(b, 'partner_expect')
  if (!ea.length && !eb.length) return { score: 50, shared: [], unknown: true }
  const hitA = ea.filter(x => signalsB.has(x))
  const hitB = eb.filter(x => signalsA.has(x))
  const total = ea.length + eb.length
  const score = Math.round(100 * (hitA.length + hitB.length) / total)
  return { score, shared: [...new Set(hitA.concat(hitB))].slice(0, 6), unknown: false }
}

function basicFit(a, b) {
  const year = new Date().getFullYear()
  const ageA = a.birth_year ? year - Number(a.birth_year) : null
  const ageB = b.birth_year ? year - Number(b.birth_year) : null
  let ageScore = 50
  if (ageA != null && ageB != null) {
    const gap = Math.abs(ageA - ageB)
    ageScore = gap <= 3 ? 100 : (gap <= 6 ? 80 : (gap <= 10 ? 55 : 25))
  }
  const cityScore = a.city && b.city ? (a.city === b.city ? 100 : 40) : 50
  const maritalScore = a.marital && b.marital ? (a.marital === b.marital ? 100 : 60) : 50
  return Math.round(ageScore * 0.45 + cityScore * 0.35 + maritalScore * 0.20)
}

function depthFit(a, b, ba, bb) {
  const comp = (Number(a.completeness || 0) + Number(b.completeness || 0)) / 2
  const funA = (a.most_highlight ? 1 : 0) + (a.most_embarrassing ? 1 : 0)
  const funB = (b.most_highlight ? 1 : 0) + (b.most_embarrassing ? 1 : 0)
  const fun = (funA + funB) / 4 * 100
  const badges = Math.min(ba.length + bb.length, 4) / 4 * 100
  return Math.round(comp * 0.5 + fun * 0.3 + badges * 0.2)
}

function levelOf(score) {
  const high = settings.num('fusion_level_high', 80)
  const mid = settings.num('fusion_level_mid', 60)
  if (score >= high) return { level: 'high', level_label: '契合度很高' }
  if (score >= mid) return { level: 'mid', level_label: '契合度较高' }
  return { level: 'low', level_label: '可以了解一下' }
}

// 可核对的契合理由：只陈述共同标签与客观已填条件，不给分数或成功率承诺
function reasonsOf(a, b, shared) {
  const reasons = []
  if (shared && shared.length) reasons.push('共同标签：' + shared.slice(0, 4).join('、'))
  if (a.city && a.city === b.city) reasons.push('都在' + a.city + '，同城约见更方便')
  if (a.marital && a.marital === b.marital) reasons.push('婚况一致，均为' + a.marital)
  const year = new Date().getFullYear()
  const ageA = a.birth_year ? year - Number(a.birth_year) : null
  const ageB = b.birth_year ? year - Number(b.birth_year) : null
  if (ageA != null && ageB != null && Math.abs(ageA - ageB) <= 5) reasons.push('年龄相近，相差 ' + Math.abs(ageA - ageB) + ' 岁')
  if (!reasons.length) reasons.push('已按结构化资料完成初步比对，可进一步了解具体生活期待')
  return reasons
}

// 精确分 + 逐项明细（仅红娘工作台/内部排序消费）
function full(userA, userB) {
  // 延迟加载避免 profile <-> fusion 循环依赖
  const profile = require('./profile')
  const a = profile.getProfile(userA), b = profile.getProfile(userB)
  if (!a || !b) return { score: 0, level: 'low', level_label: '可以了解一下', shared: [], details: [] }
  const va = arr(a, 'values_tags'), vb = arr(b, 'values_tags')
  const la = arr(a, 'lifestyle_tags'), lb = arr(b, 'lifestyle_tags')
  const v = overlap(va, vb), l = overlap(la, lb), e = expectationFit(a, b)
  const scores = {
    values: v.score, lifestyle: l.score, expectation: e.score,
    basic: basicFit(a, b), depth: depthFit(a, b, profile.badgesOf(userA), profile.badgesOf(userB))
  }
  const details = DIMENSIONS.map(d => ({
    key: d.key, label: d.label, weight: d.weight,
    score: scores[d.key], shared: d.key === 'values' ? v.shared : (d.key === 'lifestyle' ? l.shared : (d.key === 'expectation' ? e.shared : []))
  }))
  const score = Math.round(DIMENSIONS.reduce((acc, d) => acc + scores[d.key] * d.weight, 0))
  const shared = [...new Set(v.shared.concat(l.shared))].slice(0, 6)
  const reasons = reasonsOf(a, b, shared)
  return Object.assign({ score, shared, details, reasons,
    recommendation: '推荐理由：' + reasons.join('；') + '。建议先从共同话题切入，见面前再次核对双方身份与婚况声明。',
    icebreakers: shared.slice(0, 3).map(t => '聊聊「' + t + '」：最近一次相关经历是什么？')
  }, levelOf(score))
}

// C 端展示口径：只给等级、共同标签与可核对理由，不给具体分数与逐项权重
function brief(userA, userB) {
  if (!settings.flag('fusion_enabled')) return null
  if (!userA || !userB || userA === userB) return null
  // 融合度只在两位相亲者之间计算；红娘/管理员视角不产生模糊等级，精确分走工作台接口
  const a = get('SELECT role FROM users WHERE id=?', [userA])
  const b = get('SELECT role FROM users WHERE id=?', [userB])
  if (!a || !b || a.role !== 'seeker' || b.role !== 'seeker') return null
  const r = full(userA, userB)
  return { level: r.level, level_label: r.level_label, shared: r.shared, reasons: r.reasons }
}

module.exports = { DIMENSIONS, arr, full, brief, levelOf, reasonsOf }
