'use strict'
// 培训机构独立入口：机构管理员仅能发放/查询/撤销本机构结业编号，配额由后台参数控制
const express = require('express')
const router = express.Router()
const credentials = require('../services/credentials')
const { institutionRequired } = require('../utils/auth')
const { asyncHandler } = require('../utils/helpers')

router.post('/login', asyncHandler((req, res) =>
  res.json(credentials.loginInstitutionAdmin((req.body || {}).phone, (req.body || {}).password))))

router.use(institutionRequired)
function orgInfo(org) {
  return {
    id: org.id, name: org.name, phone: org.phone,
    institution_id: org.institution_id, institution_name: org.institution_name, prefix: org.prefix
  }
}
router.get('/me', (req, res) => res.json({ org: orgInfo(req.org), quota: credentials.quotaOf(req.org.institution_id) }))
router.get('/quota', (req, res) => res.json(credentials.quotaOf(req.org.institution_id)))
router.get('/certificates', (req, res) => res.json({
  items: credentials.listCertificates({ institution_id: req.org.institution_id, status: req.query.status }),
  quota: credentials.quotaOf(req.org.institution_id)
}))
router.post('/certificates', asyncHandler((req, res) =>
  res.status(201).json(credentials.issueCertificates(req.org.institution_id, req.org.id, req.body || {}))))
router.post('/certificates/:id/revoke', asyncHandler((req, res) =>
  res.json(credentials.revokeCertificate(req.params.id, req.org.institution_id))))

module.exports = router
