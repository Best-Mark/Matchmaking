'use strict'
const express = require('express')
const router = express.Router()
const geo = require('../services/geo')
const settings = require('../services/settings')
const { asyncHandler } = require('../utils/helpers')

// 公开定位元数据：城市清单与半径档位由后台唯一真相源下发，绝不下发高德 Key
router.get('/meta', (req, res) => {
  const conf = settings.mapConfig()
  const cities = geo.cityList(req.query.q).map(c => ({ code: c.code, name: c.name, province: c.province, py: c.py }))
  res.json({
    default_city: conf.defaultCity,
    provider: conf.provider,
    geo_enabled: conf.geoEnabled,
    radius_options: settings.radiusOptions(),
    nearby_default_km: settings.num('nearby_default_km', 5),
    nearby_max_km: settings.num('nearby_max_km', 50),
    cities
  })
})

// 四级降级第 2/3 级：IP / 兜底城市定位；只回城市与定位质量，不回精确坐标
router.get('/ip-locate', asyncHandler(async (req, res) => {
  const r = await geo.ipLocate(req)
  res.json({ city: r.city, province: r.province, source: r.source, quality: r.quality })
}))

router.get('/reverse-geocode', asyncHandler(async (req, res) => {
  const r = await geo.reverseGeocode(req.query.lat, req.query.lng)
  res.json(r || { city: '', province: '', district: '', source: '' })
}))

router.get('/geocode', asyncHandler(async (req, res) => {
  const r = await geo.geocode(req.query.address, req.query.city)
  res.json(r ? { city: r.city, source: r.source } : { city: '', source: '' })
}))

module.exports = router
