'use strict'
const crypto = require('crypto')

function now() { return new Date().toISOString() }
function uid(prefix = '') { return prefix + crypto.randomBytes(8).toString('hex') }
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function clamp(v, min, max, fallback) {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}
function jsonParse(s, fallback) {
  if (s == null || s === '') return fallback
  try { return JSON.parse(s) } catch (e) { return fallback }
}
function safeArray(v, max = 20, maxLen = 500) {
  if (Array.isArray(v)) return v.slice(0, max).map(x => String(x).slice(0, maxLen)).filter(Boolean)
  return []
}
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371
  const toRad = d => d * Math.PI / 180
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}
function fuzzyDistance(km) {
  if (km < 0.3) return '就在附近'
  if (km < 1) return '不到一公里'
  if (km < 3) return '1~3公里'
  if (km < 5) return '3~5公里'
  if (km < 10) return '5~10公里'
  return '10公里以上'
}
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}
function isVipActive(user) {
  if (!user || !user.vip_level || user.vip_level <= 0) return false
  return !user.vip_expires_at || user.vip_expires_at > now()
}
function vipLevel(user) { return isVipActive(user) ? Number(user.vip_level) : 0 }

module.exports = { now, uid, escHtml, clamp, jsonParse, safeArray, distanceKm, fuzzyDistance, asyncHandler, isVipActive, vipLevel }
