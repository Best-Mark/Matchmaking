'use strict'
// 第三方能力功能入口：未配置时明确返回「待服务商确定」，不静默吞错、不假装成功
const settings = require('./settings')
const { withProvider } = require('../utils/http')

async function requestVirtualPhone(userId, { peer_id }) {
  const url = settings.providerUrl('provider_virtual_phone_url', 'PROVIDER_VIRTUAL_PHONE_URL')
  if (!settings.flag('provider_virtual_phone_enabled', 'PROVIDER_VIRTUAL_PHONE_ENABLED') || !url) {
    return { available: false, feature: 'virtual_phone', message: '线下见面虚拟号码功能已预留，待确定服务商后启用' }
  }
  const key = settings.cfg('provider_virtual_phone_key', '')
  const r = await withProvider(url, '/number/issue', {
    method: 'POST',
    headers: key ? { 'X-Api-Key': key } : {},
    body: { user_id: userId, peer_id, provider: settings.providerOf('virtual_phone', 'custom') }
  })
  if (r.error) throw Object.assign(new Error('虚拟号码服务暂时不可用：' + r.error), { status: 502 })
  return { available: true, feature: 'virtual_phone', data: r.data }
}

async function requestSmsCode(phone) {
  const url = settings.providerUrl('provider_sms_url', 'PROVIDER_SMS_URL')
  if (!settings.flag('provider_sms_enabled', 'PROVIDER_SMS_ENABLED') || !url) {
    return { available: false, feature: 'sms', message: '短信验证码未启用，当前使用手机号密码登录' }
  }
  const r = await withProvider(url, '/sms/send', {
    method: 'POST', body: { phone }
  })
  if (r.error) throw Object.assign(new Error('短信服务暂时不可用：' + r.error), { status: 502 })
  return { available: true, feature: 'sms', data: r.data }
}

module.exports = { requestVirtualPhone, requestSmsCode }
