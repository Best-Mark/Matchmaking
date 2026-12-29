'use strict'
// 坐标系统一工具：浏览器 Geolocation / OSM 返回 WGS84，高德返回 GCJ-02。
// 中国大陆两者相差 300~700 米；本平台所有落库坐标统一归一到 GCJ-02，
// 前台仅展示分级模糊距离，绝不暴露精确坐标（见 services/lbs.js）。
const PI = Math.PI
const A = 6378245.0
const EE = 0.00669342162296594323

function outOfChina(lat, lng) {
  return !(lng > 73.66 && lng < 135.05 && lat > 3.86 && lat < 53.55)
}

function transformLat(x, y) {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3
  ret += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3
  ret += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3
  return ret
}

function transformLng(x, y) {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3
  ret += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3
  ret += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3
  return ret
}

function wgs84ToGcj02(lat, lng) {
  const la = Number(lat), ln = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(ln) || outOfChina(la, ln)) return { lat: la, lng: ln }
  let dLat = transformLat(ln - 105.0, la - 35.0)
  let dLng = transformLng(ln - 105.0, la - 35.0)
  const radLat = la / 180.0 * PI
  let magic = Math.sin(radLat)
  magic = 1 - EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI)
  dLng = (dLng * 180.0) / (A / sqrtMagic * Math.cos(radLat) * PI)
  return { lat: la + dLat, lng: ln + dLng }
}

function gcj02ToWgs84(lat, lng) {
  const la = Number(lat), ln = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(ln) || outOfChina(la, ln)) return { lat: la, lng: ln }
  let wLat = la, wLng = ln
  for (let i = 0; i < 5; i++) {
    const g = wgs84ToGcj02(wLat, wLng)
    wLat -= g.lat - la
    wLng -= g.lng - ln
  }
  return { lat: wLat, lng: wLng }
}

function toGcj02(lat, lng, coordSys) {
  return String(coordSys || 'gcj02') === 'wgs84' ? wgs84ToGcj02(lat, lng) : { lat: Number(lat), lng: Number(lng) }
}

module.exports = { wgs84ToGcj02, gcj02ToWgs84, toGcj02, outOfChina }
