'use strict'
// 运营参数与第三方服务配置唯一真相源：GROUPS 驱动后台自动渲染 + cfg() 驱动业务读取
const crypto = require('crypto')
const { get, all, run, cfg } = require('../db')
const { now } = require('../utils/helpers')

// 后台下拉选项唯一真相源：固定枚举、云厂商地域与启用城市均由服务端下发，避免运营手填与猜测
// 所有选项一律中文标签（运营可读），value 保留内部代码供业务使用
const opt = values => values.map(v => (typeof v === 'string' ? { value: v, label: v } : v))
const PROVIDER_LABEL = {
  local: '本地内置', custom: '自定义服务',
  aliyun: '阿里云', tencent: '腾讯云', 'aliyun-oss': '阿里云 OSS', cos: '腾讯云 COS',
  wechat: '微信支付', alipay: '支付宝',
  amap: '高德地图', osm: '开放街图（免费兜底）',
  wechat_mp: '微信公众号', wechat_open: '微信开放平台', qq: 'QQ 互联'
}
const providerLabel = raw => String(raw || '').split(',').filter(Boolean).map(x => PROVIDER_LABEL[x.trim()] || x.trim()).join(' / ')
const OPT = {
  ossProvider: opt([
    { value: 'local', label: '本地存储（站点服务器）' },
    { value: 'aliyun', label: '阿里云对象存储 OSS' },
    { value: 'tencent', label: '腾讯云对象存储 COS' }
  ]),
  aliyunRegions: opt([
    { value: '', label: '默认（杭州 · 华东 1）' },
    { value: 'oss-cn-hangzhou', label: '杭州（华东 1）' },
    { value: 'oss-cn-shanghai', label: '上海（华东 2）' },
    { value: 'oss-cn-beijing', label: '北京（华北 2）' },
    { value: 'oss-cn-shenzhen', label: '深圳（华南 1）' },
    { value: 'oss-cn-guangzhou', label: '广州（华南 1）' },
    { value: 'oss-cn-chengdu', label: '成都（西南 1）' },
    { value: 'oss-cn-hongkong', label: '中国香港' },
    { value: 'oss-cn-singapore', label: '新加坡' }
  ]),
  tencentRegions: opt([
    { value: '', label: '默认（广州）' },
    { value: 'ap-guangzhou', label: '广州' },
    { value: 'ap-shanghai', label: '上海' },
    { value: 'ap-beijing', label: '北京' },
    { value: 'ap-chengdu', label: '成都' },
    { value: 'ap-shenzhen-fsi', label: '深圳金融专区' },
    { value: 'ap-hongkong', label: '中国香港' },
    { value: 'ap-singapore', label: '新加坡' }
  ]),
  mapProvider: opt([
    { value: 'amap', label: '高德地图 Web 服务' },
    { value: 'tencent', label: '腾讯位置服务' },
    { value: 'osm', label: '开放街图（免费兜底）' }
  ]),
  realname: opt([
    { value: 'custom', label: '自定义实名核验服务' },
    { value: 'aliyun', label: '阿里云实名核验' },
    { value: 'tencent', label: '腾讯云实名核验' }
  ]),
  ocr: opt([
    { value: 'local', label: '内置中文离线识别（推荐）' },
    { value: 'custom', label: '自定义证件识别服务' },
    { value: 'aliyun', label: '阿里云文字识别 OCR' },
    { value: 'tencent', label: '腾讯云文字识别 OCR' }
  ]),
  education: opt([
    { value: 'custom', label: '自定义学历核验服务' },
    { value: 'local', label: '本地人工复核' }
  ]),
  pay: opt([
    { value: 'custom', label: '自定义支付网关' },
    { value: 'wechat', label: '微信支付 V3' },
    { value: 'alipay', label: '支付宝开放平台' }
  ]),
  sms: opt([
    { value: 'aliyun', label: '阿里云短信' },
    { value: 'tencent', label: '腾讯云短信' },
    { value: 'custom', label: '自定义短信服务' }
  ]),
  virtualPhone: opt([
    { value: 'custom', label: '自定义虚拟号码服务' },
    { value: 'aliyun', label: '阿里云隐私号' },
    { value: 'tencent', label: '腾讯云隐私保护号' }
  ]),
  contentAudit: opt([
    { value: 'local', label: '本地审核引擎（推荐）' },
    { value: 'custom', label: '自定义内容风控服务' },
    { value: 'aliyun', label: '阿里云内容安全' },
    { value: 'tencent', label: '腾讯云内容安全' }
  ]),
  photoAi: opt([
    { value: 'custom', label: '自定义人像识别服务' },
    { value: 'aliyun', label: '阿里云视觉识别' },
    { value: 'tencent', label: '腾讯云人像识别' }
  ]),
  trainingVerify: opt([
    { value: 'custom', label: '自定义机构查询服务' },
    { value: 'local', label: '本地合作机构库核验' }
  ]),
  certificateQuotaPeriod: opt([
    { value: 'day', label: '按自然日' },
    { value: 'week', label: '按自然周（周一至周日）' },
    { value: 'month', label: '按自然月' }
  ]),
  oauthScope: opt([
    { value: 'snsapi_base', label: '静默授权（仅获取身份标识，无感）' },
    { value: 'snsapi_userinfo', label: '用户信息授权（获取昵称头像）' }
  ])
}
function optionsForKey(key, map) {
  if (key === 'oss_provider') return OPT.ossProvider
  if (key === 'oss_region') {
    const p = map && map.oss_provider && map.oss_provider.value
    if (p === 'tencent' || p === 'cos') return OPT.tencentRegions
    if (p === 'aliyun' || p === 'aliyun-oss') return OPT.aliyunRegions
    return opt([{ value: '', label: '本地存储无需填写；选择云端存储后可选地域' }])
  }
  if (key === 'map_provider') return OPT.mapProvider
  if (key === 'map_default_city') {
    return all('SELECT name FROM geo_cities WHERE enabled=1 ORDER BY sort LIMIT 400').map(r => opt([r.name])[0])
  }
  if (key === 'provider_sms_region') return OPT.tencentRegions
  return ({
    provider_realname_provider: OPT.realname,
    provider_ocr_provider: OPT.ocr,
    provider_education_provider: OPT.education,
    provider_pay_provider: OPT.pay,
    provider_sms_provider: OPT.sms,
    provider_virtual_phone_provider: OPT.virtualPhone,
    provider_content_audit_provider: OPT.contentAudit,
    provider_photo_ai_provider: OPT.photoAi,
    provider_training_verify_provider: OPT.trainingVerify,
    certificate_quota_period: OPT.certificateQuotaPeriod,
    oauth_wechat_mp_scope: OPT.oauthScope
  })[key] || null
}

const GROUPS = [
  {
    key: 'membership', label: '会员与定价',
    fields: [
      { key: 'plans', label: '会员套餐', type: 'json', hint: '价格按元填写、保存自动换算为分；等级 1=VIP、2=SVIP' },
      { key: 'point_redeem_cost', label: '积分兑换会员所需积分', type: 'number' },
      { key: 'point_redeem_days', label: '积分兑换会员时长（天）', type: 'number' },
      { key: 'svip_weekly_recommend', label: 'SVIP 每周红娘推荐人数', type: 'number' }
    ]
  },
  {
    key: 'matchmaker', label: '红娘入驻与分销',
    fields: [
      { key: 'matchmaker_fee_cents', label: '红娘入驻费（分，0=免收入驻费）', type: 'number' },
      { key: 'view_unlock_cents', label: '相亲者单次解锁查看资料价格（分）', type: 'number' },
      { key: 'certificate_quota_period', label: '结业编号发放配额时段', type: 'text', options: true, hint: '每个合作培训机构在此时段内最多可发放下方设定数量的结业编号' },
      { key: 'certificate_quota_limit', label: '单机构每时段最多发放结业编号数（0=暂停发放）', type: 'number' },
      { key: 'matchmaker_code_prefix', label: '红娘码前缀（1~2 位大写字母，默认 M；仅影响此后新分配）', type: 'text' },
      { key: 'cdk_prefix', label: '种子入驻费抵扣码（CDK）前缀', type: 'text' },
      { key: 'seed_cdk_enabled', label: '启用种子红娘入驻费抵扣码', type: 'switch', hint: '仅平台后台发放、仅抵扣入驻费，不替代机构结业编号准入；种子期结束可关闭' },
      { key: 'matchmaker_min_age', label: '红娘最低年龄', type: 'number' },
      { key: 'matchmaker_max_age', label: '红娘最高年龄', type: 'number' },
      { key: 'withdraw_min_cents', label: '红娘佣金最低提现额（分）', type: 'number' },
      { key: 'crm_followup_overdue_days', label: 'CRM 跟进提醒阈值（天，0=仅按预约时间提醒）', type: 'number', hint: '超过该天数未跟进的相亲者进入「今日需跟进」并汇入红娘待办' }
    ]
  },
  {
    key: 'rank', label: '红娘榜单与等级',
    hint: '综合分 =（面约完成数×权重 + 互选对数×权重 + 面约完成率×权重）÷ 权重之和，满分 100；面约完成取双方归属红娘各记 1 次，互选对数含双向中意与线下活动互选，完成率=已面约÷已结单约见单（0=不自动结单时按已记录统计）。等级按综合分达到的阈值自动升降，纯荣誉展示，不改变任何分佣或佣金比例；修改权重或阈值后即时重算。',
    fields: [
      { key: 'rank_enabled', label: '启用红娘榜单与等级展示', type: 'switch' },
      { key: 'rank_weight_met', label: '面约完成数权重（0~1）', type: 'number' },
      { key: 'rank_weight_mutual', label: '互选对数权重（0~1）', type: 'number' },
      { key: 'rank_weight_rate', label: '面约完成率权重（0~1）', type: 'number' },
      { key: 'rank_level1_min', label: '初级红娘最低综合分', type: 'number', hint: '须为非负且不超过 100' },
      { key: 'rank_level1_name', label: '初级红娘等级名称', type: 'text' },
      { key: 'rank_level2_min', label: '第二档最低综合分', type: 'number', hint: '须高于上一档且不超过 100' },
      { key: 'rank_level2_name', label: '第二档等级名称', type: 'text' },
      { key: 'rank_level3_min', label: '第三档最低综合分', type: 'number', hint: '须高于上一档且不超过 100' },
      { key: 'rank_level3_name', label: '第三档等级名称', type: 'text' },
      { key: 'rank_level4_min', label: '最高档最低综合分', type: 'number', hint: '须高于上一档且不超过 100' },
      { key: 'rank_level4_name', label: '最高档等级名称', type: 'text' },
      { key: 'rank_sync_minutes', label: '榜单自动刷新间隔（分钟，0=每次读取实时重算）', type: 'number' }
    ]
  },
  {
    key: 'arrangement', label: '红娘面约见',
    hint: '红娘发起面约见后，全量节点写入约见单流水并通知双方：发起 → 双方红娘确认 → 排定时间地点 → 面约反馈。各环节超时按下列时限自动关闭或结单（0=不自动处理），仅流程兜底，不涉及资金结算与抽佣；约见单列表与流水在本页下方查看。',
    fields: [
      { key: 'arrangement_confirm_timeout_hours', label: '待双方红娘确认超时自动关闭时长（小时，0=不超时）', type: 'number', hint: '自发起起算，超时未获双方确认自动关闭并通知双方' },
      { key: 'arrangement_schedule_timeout_hours', label: '确认后排定时间地点超时自动关闭时长（小时，0=不超时）', type: 'number', hint: '自双方红娘确认起算，超时未排期自动关闭并通知双方' },
      { key: 'arrangement_meet_timeout_hours', label: '约定见面时间起自动结单时长（小时，0=不自动结单）', type: 'number', hint: '排期后超时未记录反馈自动结单为已面约，不产生资金结算' }
    ]
  },
  {
    key: 'distribution', label: '三级分销层级',
    hint: '按红娘邀请链逐级计提（一级→二级→三级），每级可独立开关与设置比例（0~1），基数均为订单实付金额；配置即时生效，仅影响此后新订单。相亲者分销开关只控制相亲者自身能否作为分销员拿佣，不影响红娘三级层级成立与提成结算。',
    fields: [
      { key: 'distribution_enabled', label: '红娘三级分销总开关', type: 'switch' },
      { key: 'distribution_level1_enabled', label: '一级分销启用（归属/直接上级红娘）', type: 'switch' },
      { key: 'distribution_level1_rate', label: '一级分佣比例（0~1）', type: 'number' },
      { key: 'distribution_level2_enabled', label: '二级分销启用（上上级红娘）', type: 'switch' },
      { key: 'distribution_level2_rate', label: '二级分佣比例（0~1）', type: 'number' },
      { key: 'distribution_level3_enabled', label: '三级分销启用（上上上级红娘）', type: 'switch' },
      { key: 'distribution_level3_rate', label: '三级分佣比例（0~1）', type: 'number' },
      { key: 'seeker_distribution_enabled', label: '相亲者分销员开关（关闭不影响红娘三级层级）', type: 'switch' },
      { key: 'seeker_distribution_rate', label: '相亲者分销员拿佣比例（0~1，开启后生效）', type: 'number' }
    ]
  },
  {
    key: 'credits', label: '礼遇值与充值',
    hint: '相亲者充值获得礼遇值，订阅赠送礼遇值；查看对方相亲者资料按次消耗礼遇值（不含联系信息）。',
    fields: [
      { key: 'credit_view_cost', label: '查看一位相亲者资料消耗礼遇值', type: 'number' },
      { key: 'credit_vip_grant', label: '订阅 VIP 赠送礼遇值', type: 'number' },
      { key: 'credit_svip_grant', label: '订阅 SVIP 赠送礼遇值', type: 'number' },
      { key: 'credit_recharge_packs', label: '礼遇值充值档位', type: 'json', hint: '价格按元填写、保存自动换算为分' },
      { key: 'direct_date_timeout_hours', label: '直接约见申请超时未回应自动关闭时长（小时，0=不超时）', type: 'number', hint: '超过时限对方未回应自动关闭约见申请' },
      { key: 'direct_date_complete_timeout_hours', label: '锁约后默认完成确认时限（小时，0=不自动视为完成）', type: 'number', hint: '自约定见面时间起算；未填见面时间则自同意起算，超时视为约见完成' },
      { key: 'direct_date_dispute_window_days', label: '完成后可申请平台介入天数（0=仅锁约期内可申诉）', type: 'number', hint: '约见约定争议由平台仲裁，不涉及已即时结算的礼物打赏' }
    ]
  },
  {
    key: 'gifts', label: '礼物打赏与递进权益',
    hint: '礼物由项目统一设计并在目录维护；有效订阅且已花礼遇值解锁查看对方资料后可赠送，赠送即扣费、按抽佣比例结算给对方且不可退；对同一对象累计赠送达门槛自动逐级开放深度档案、约见申请资格与红娘优先协调。抽佣比例后台即改即生效，仅影响此后新赠送，向下取整。',
    fields: [
      { key: 'gift_enabled', label: '启用礼物打赏（关闭后停止赠送但保留历史记录与已解锁权益）', type: 'switch' },
      { key: 'gift_tip_commission_rate', label: '礼物赠送平台抽佣比例（0~0.5，默认 0.1，0=关闭）', type: 'number', hint: '赠送即按此比例抽佣，向下取整；净额入账对方，影响此后新赠送' },
      { key: 'gift_catalog', label: '礼物目录', type: 'json', hint: '按礼遇值价格升序展示；可单独上架或停用' },
      { key: 'gift_unlock_levels', label: '累计赠送递进权益档位', type: 'json', hint: '按累计赠送门槛逐级开放深度档案、直接约见资格与红娘优先协调' }
    ]
  },
  {
    key: 'fees', label: '抽佣与手续费',
    hint: '抽佣比例 0~0.5（0=关闭，向下取整）；提现手续费从申请金额内扣，实际到账 = 申请额 − 手续费。',
    fields: [
      { key: 'gift_settle_commission_rate', label: '存量约见赠礼结算平台抽佣比例（0~0.5）', type: 'number' },
      { key: 'commission_settle_fee_rate', label: '红娘佣金结算平台抽佣比例（0~0.5）', type: 'number' },
      { key: 'withdraw_fee_rate', label: '红娘提现手续费比例（0~1）', type: 'number' },
      { key: 'withdraw_fee_fixed_cents', label: '红娘提现手续费固定额（分）', type: 'number' }
    ]
  },
  {
    key: 'local_audit', label: '本地审核规则',
    hint: '审核优先本地自动完成；需证件 OCR/公安比对等本地无法判定的材料转红娘人工复核。',
    fields: [
      { key: 'local_audit_idcard', label: '身份证校验位与生日/性别一致性', type: 'switch' },
      { key: 'local_audit_profile_consistency', label: '资料完整度与年龄区间校验', type: 'switch' },
      { key: 'local_audit_contact_leak', label: '动态/资料联系方式外泄拦截', type: 'switch' },
      { key: 'local_audit_sensitive_words', label: '敏感词拦截', type: 'switch' },
      { key: 'local_audit_sensitive_dict', label: '敏感词库', type: 'json', hint: '逐条添加，命中后拦截资料与动态内容' }
    ]
  },
  {
    key: 'verify_expiry', label: '认证有效期与更新',
    hint: '认证通过后按下表类型为每项材料设定有效期（天，0=长期有效）；实名认证如识别或填写了身份证到期日，则实际到期取「证件到期日」与「后台有效期」较早者。到期前提前提醒，到期后认证勋章灰显、诚信档案标记待更新，已购会员/礼遇值/已解锁资料/已约见单均不受影响；超过宽限期后暂停发起直接约见、报名线下活动与红娘入驻核验，用户在「婚恋资料」原地更新材料并通过后自动恢复。每日定时扫描并推送提醒。',
    fields: [
      { key: 'verify_expiry_enabled', label: '启用认证有效期管理', type: 'switch' },
      { key: 'verify_idcard_expiry_enabled', label: '实名认证采用身份证到期日取早', type: 'switch' },
      { key: 'verify_expiry_realname_days', label: '实名认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_expiry_education_days', label: '学历认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_expiry_occupation_days', label: '职业认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_expiry_house_days', label: '房产认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_expiry_car_days', label: '车辆认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_expiry_asset_days', label: '资产认证有效期（天，0=长期）', type: 'number' },
      { key: 'verify_advance_days', label: '到期前提前提醒天数', type: 'number' },
      { key: 'verify_grace_days', label: '到期后宽限天数（0=到期即暂停）', type: 'number' }
    ]
  },
  {
    key: 'points', label: '积分与成长',
    fields: [
      { key: 'point_signin', label: '每日签到积分', type: 'number' },
      { key: 'point_complete_profile', label: '资料完善达标奖励积分', type: 'number' },
      { key: 'point_complete_threshold', label: '资料完整度达标百分比', type: 'number' }
    ]
  },
  {
    key: 'lbs', label: 'LBS 与地图定位',
    hint: '地图 Key 仅服务端持有，绝不下发前端；未配置或外部服务不可用时自动降级到免费 IP 定位 API 与「定位兜底城市」中心坐标，并按分级模糊距离展示，不暴露精确坐标。城市坐标与启停在「LBS 与地图定位」页签管理。',
    fields: [
      { key: 'amap_key', label: '高德地图 Web 服务 Key（IP 定位/逆地理/地理编码，只写不回显）', type: 'password' },
      { key: 'tencent_map_key', label: '腾讯地图 Web 服务 Key（IP 定位/逆地理/地理编码，只写不回显）', type: 'password' },
      { key: 'map_provider', label: '地图服务商', type: 'text', options: true, hint: '留空默认高德 Web 服务' },
      { key: 'map_default_city', label: '定位兜底城市（定位失败时回落的城市中心）', type: 'text', options: true, hint: '从「LBS 与地图定位」已启用城市中选择' },
      { key: 'geo_enabled', label: '启用 IP 定位与地理编码兜底', type: 'switch' },
      { key: 'nearby_default_km', label: '附近的人默认半径（公里）', type: 'number' },
      { key: 'nearby_max_km', label: '附近的人最大半径（公里）', type: 'number' },
      { key: 'nearby_radius_options', label: '前端可选半径档位（公里）', type: 'json', hint: '逐条添加数字档位，超出最大半径的档位不会显示' },
      { key: 'encounter_days', label: '相遇轨迹回溯天数', type: 'number' }
    ]
  },
  {
    key: 'oss', label: '对象存储 OSS',
    hint: '图片默认存本地 DATA_DIR/uploads；切换阿里云 OSS / 腾讯云 COS 后，新图先落本地再传云端，/uploads 自动优先 302 到 OSS/CDN，云端异常即回落本地。密钥只写不回显，保存后可在「对象存储 OSS」页签测试连接并同步存量图片。',
    fields: [
      { key: 'oss_provider', label: '存储方式', type: 'text', options: true },
      { key: 'oss_region', label: '地域 Region', type: 'text', options: true, hint: '按所选存储方式提供常用地域；留空自动使用默认地域' },
      { key: 'oss_bucket', label: 'Bucket 名称', type: 'text' },
      { key: 'oss_access_key', label: 'AccessKey ID / SecretId（只写不回显）', type: 'password' },
      { key: 'oss_secret_key', label: 'AccessKey Secret / SecretKey（只写不回显）', type: 'password' },
      { key: 'oss_custom_domain', label: '自定义 CDN 域名（选填）', type: 'url', hint: '留空时阿里云生成长期签名 URL，腾讯云使用 COS 公开直链' },
      { key: 'oss_path_prefix', label: '存储路径前缀（多项目共用 Bucket 隔离）', type: 'text', hint: '如 matchmaking；代码自动拼 uploads/<文件名>' },
      { key: 'oss_max_mb', label: '单图上传大小上限（MB，1~20）', type: 'number' }
    ]
  },
  {
    key: 'access', label: '游客与访问',
    hint: '游客模式开启时，未登录用户可直接浏览发现、广场、活动与脱敏资料摘要（仅基础条件、认证勋章与服务端模糊照片，零原图、零联系方式、无融合度）；解锁、中意、约见、发布与个人中心等需要身份的操作会引导登录。关闭后回到进入即登录。',
    fields: [
      { key: 'guest_mode_enabled', label: '允许游客浏览（关闭则必须登录）', type: 'switch' }
    ]
  },
  {
    key: 'personality', label: '性格测试与相处维度',
    hint: '性格测试为辅助相处参考，不做心理诊断、不承诺匹配成功率。题库主题在「性格测试题库」页启停与轮换上线；仅双方完成同一主题且已解锁时才展示对照。权重设 0 即从融合度计算中移除，未测试者不受影响。',
    fields: [
      { key: 'personality_enabled', label: '启用性格测试', type: 'switch' },
      { key: 'personality_fusion_weight', label: '性格维度在融合度中的权重（0~0.30，0=仅展示不参与计算）', type: 'number' }
    ]
  },
  {
    key: 'matching', label: '匹配融合度',
    hint: '融合度由价值观、生活方式、择偶期待、基础条件、资料与认证五个基础维度加权计算；双方完成同一性格测试主题时，按后台权重追加「性格与相处」辅助维度（归一化后仍为 0~100）。C 端只展示契合等级、共同点与可沟通差异，红娘工作台展示精确分数与逐项明细；后台权重仅影响此后推荐排序，不硬性过滤候选。',
    fields: [
      { key: 'fusion_enabled', label: '启用融合度计算与排序加权', type: 'switch' },
      { key: 'fusion_weight', label: '融合度在推荐综合分中的权重（0~1）', type: 'number', hint: '0=只做展示不参与排序；建议 0.2~0.4' },
      { key: 'fusion_level_high', label: '「契合度很高」最低分', type: 'number' },
      { key: 'fusion_level_mid', label: '「契合度较高」最低分', type: 'number' }
    ]
  },
  {
    key: 'content', label: '内容与活动',
    hint: '结构化选项与资料减负字典在此逐条维护，前台资料页按此渲染点选与常用标签，并直接参与融合度计算；照片类型由用户自标，服务端做尺寸/格式/清晰度校验，取图失败时记录未校验而不阻断主流程。',
    fields: [
      { key: 'activity_default_capacity', label: '线下活动默认名额', type: 'number' },
      { key: 'activity_followup_hours', label: '活动互选后回访时限（小时，0=不提醒）', type: 'number', hint: '活动开场后互选成功且未建联回访的名单进入红娘待办' },
      { key: 'moment_max_images', label: '动态最多图片数', type: 'number' },
      { key: 'profile_max_photos', label: '资料最多生活照数', type: 'number' },
      { key: 'profile_values_options', label: '价值观标准选项', type: 'json' },
      { key: 'profile_lifestyle_options', label: '生活方式标准选项', type: 'json' },
      { key: 'profile_partner_options', label: '择偶期待标准选项', type: 'json' },
      { key: 'profile_occupation_options', label: '职业类型对应常见岗位', type: 'json' },
      { key: 'profile_tag_options', label: '常用兴趣标签', type: 'json' },
      { key: 'profile_story_examples', label: '趣味问答灵感示例', type: 'json' },
      { key: 'profile_photo_check_enabled', label: '启用服务端照片质量校验', type: 'switch' },
      { key: 'profile_photo_min_side', label: '照片最短边像素下限', type: 'number' },
      { key: 'profile_photo_max_mb', label: '照片大小上限（MB）', type: 'number' },
      { key: 'profile_photo_min_sharpness', label: '照片清晰度下限（拉普拉斯方差）', type: 'number', hint: '过低判定为模糊/空白图，取图失败不阻断' }
    ]
  },
  {
    key: 'pay', label: '支付参数（微信 V3 / 支付宝）',
    hint: '参照 MShop 支付配置范式：每种支付方式独立开关 + 独立必填参数；证书在「支付参数」页上传，配置存相对路径（certs/...），密钥与私钥只写不回显。回调地址按当前请求域名动态推导，无需手填。任一真实通道参数配齐后即关闭演示免单模式，未开启的通道一律拒绝下单；全部未配置时才允许演示桩支付。',
    fields: [
      { key: 'pay_wechat_enabled', label: '启用微信支付 V3', type: 'switch' },
      { key: 'pay_wechat_app_id', label: '微信 AppID', type: 'text' },
      { key: 'pay_wechat_mch_id', label: '微信商户号 MchID', type: 'text' },
      { key: 'pay_wechat_api_v3_key', label: '微信 APIv3 密钥（只写不回显）', type: 'password' },
      { key: 'pay_wechat_serial_no', label: '商户 API 证书序列号', type: 'text' },
      { key: 'pay_wechat_private_key_path', label: '商户私钥文件路径（certs/apiclient_key.pem，由本页上传）', type: 'text' },
      { key: 'pay_wechat_public_key_id', label: '微信支付公钥 ID（公钥模式，PUB_KEY_ID_ 开头）', type: 'text' },
      { key: 'pay_wechat_public_key_path', label: '平台证书/微信支付公钥路径（certs/...，由本页上传）', type: 'text' },
      { key: 'pay_alipay_enabled', label: '启用支付宝开放平台支付', type: 'switch' },
      { key: 'pay_alipay_app_id', label: '支付宝 AppID', type: 'text' },
      { key: 'pay_alipay_private_key', label: '支付宝应用私钥（只写不回显，支持裸 Base64 或完整 PEM）', type: 'secret_text' },
      { key: 'pay_alipay_pub_key', label: '支付宝公钥（只写不回显，支持裸 Base64 或完整 PEM）', type: 'secret_text' },
      { key: 'pay_alipay_gateway', label: '支付宝网关地址（留空用默认 openapi.alipay.com/gateway.do）', type: 'url' },
      { key: 'pay_notify_secret', label: '回调验签密钥（只写不回显，留空用站点密钥）', type: 'password' }
    ]
  },
  {
    key: 'oauth', label: '第三方登录',
    hint: '参照 MShop OAuth 范式：配置驱动、未配齐即不启用；未配置的渠道不会出现在登录页。公众号网页授权未单独配置时可复用微信支付 AppID/密钥。第三方身份与本站账号按 (provider, openid) 唯一绑定，首次登录须绑定手机号与红娘码，绝不跨渠道串号。回调地址按当前域名动态推导。',
    fields: [
      { key: 'oauth_wechat_mp_enabled', label: '启用微信公众号网页授权登录（仅微信内）', type: 'switch' },
      { key: 'oauth_wechat_mp_app_id', label: '公众号 AppID（留空复用支付 AppID）', type: 'text' },
      { key: 'oauth_wechat_mp_app_secret', label: '公众号 AppSecret（只写不回显）', type: 'password' },
      { key: 'oauth_wechat_mp_scope', label: '公众号授权范围', type: 'text', options: true },
      { key: 'oauth_wechat_open_enabled', label: '启用微信开放平台扫码登录（PC 浏览器）', type: 'switch' },
      { key: 'oauth_wechat_open_app_id', label: '微信开放平台网站应用 AppID', type: 'text' },
      { key: 'oauth_wechat_open_app_secret', label: '微信开放平台 AppSecret（只写不回显）', type: 'password' },
      { key: 'oauth_qq_enabled', label: '启用 QQ 互联登录', type: 'switch' },
      { key: 'oauth_qq_app_id', label: 'QQ 互联 AppID', type: 'text' },
      { key: 'oauth_qq_app_key', label: 'QQ 互联 AppKey（只写不回显）', type: 'password' },
      { key: 'oauth_alipay_enabled', label: '启用支付宝网页授权登录', type: 'switch' },
      { key: 'oauth_alipay_app_id', label: '支付宝登录 AppID', type: 'text' },
      { key: 'oauth_alipay_private_key', label: '支付宝登录应用私钥（只写不回显，支持裸 Base64 或完整 PEM）', type: 'secret_text' },
      { key: 'oauth_alipay_pub_key', label: '支付宝登录支付宝公钥（只写不回显，支持裸 Base64 或完整 PEM）', type: 'secret_text' },
      { key: 'oauth_alipay_gateway', label: '支付宝登录网关地址（留空用默认）', type: 'url' }
    ]
  },
  {
    key: 'providers', label: '第三方服务接入',
    hint: '全部第三方服务的服务商、端点与密钥均在此管理，未配置或外部异常时自动走内置实现/人工复核/功能入口，主链路不受影响。密钥类字段只写不回显；「第三方服务」页签可看缺参诊断与连通检测。',
    fields: [
      { key: 'provider_realname_enabled', label: '启用实名/活体核验', type: 'switch' },
      { key: 'provider_realname_provider', label: '实名核验服务商', type: 'text', options: true },
      { key: 'provider_realname_url', label: '实名核验服务地址（custom 时填写）', type: 'url' },
      { key: 'provider_realname_key', label: '实名核验密钥（只写不回显）', type: 'password' },
      { key: 'provider_ocr_enabled', label: '启用认证材料 OCR 识别', type: 'switch', hint: '关闭后认证材料仅走人工复核，不自动抽取证件字段' },
      { key: 'provider_ocr_provider', label: 'OCR 服务商', type: 'text', options: true, hint: 'local=内置中文离线识别；留空按 local' },
      { key: 'provider_ocr_url', label: '第三方 OCR 服务地址（留空走本地离线识别）', type: 'url' },
      { key: 'provider_ocr_key', label: '第三方 OCR 密钥（只写不回显）', type: 'password' },
      { key: 'provider_education_enabled', label: '启用学历在线核验', type: 'switch' },
      { key: 'provider_education_provider', label: '学历核验服务商', type: 'text', options: true },
      { key: 'provider_education_url', label: '学历核验服务地址', type: 'url' },
      { key: 'provider_pay_enabled', label: '启用真实支付网关', type: 'switch' },
      { key: 'provider_pay_provider', label: '支付服务商', type: 'text', options: true },
      { key: 'provider_pay_url', label: '支付网关地址（custom 时填写）', type: 'url' },
      { key: 'provider_pay_key', label: '支付商户密钥（只写不回显）', type: 'password' },
      { key: 'provider_pay_notify_secret', label: '支付回调验签密钥（只写不回显，留空用站点密钥）', type: 'password' },
      { key: 'provider_pay_app_id', label: '支付 AppID / 支付宝 AppID', type: 'text' },
      { key: 'provider_pay_mch_id', label: '微信支付商户号 MchID', type: 'text' },
      { key: 'provider_sms_enabled', label: '启用短信验证码', type: 'switch' },
      { key: 'provider_sms_provider', label: '短信服务商', type: 'text', options: true, hint: '留空按自定义端点' },
      { key: 'provider_sms_url', label: '短信服务地址（custom 时填写）', type: 'url' },
      { key: 'provider_sms_access_key_id', label: '短信 AccessKey ID / SecretId（只写不回显）', type: 'password' },
      { key: 'provider_sms_access_key_secret', label: '短信 AccessKey Secret / SecretKey（只写不回显）', type: 'password' },
      { key: 'provider_sms_sign_name', label: '短信签名', type: 'text' },
      { key: 'provider_sms_template_code', label: '短信模板 CODE / 模板 ID', type: 'text' },
      { key: 'provider_sms_sdk_app_id', label: '腾讯云短信 SDK AppID', type: 'text' },
      { key: 'provider_sms_region', label: '腾讯云短信地域 Region', type: 'text', options: true, hint: '留空默认广州（ap-guangzhou）' },
      { key: 'provider_virtual_phone_enabled', label: '启用虚拟号码保护', type: 'switch' },
      { key: 'provider_virtual_phone_provider', label: '虚拟号码服务商', type: 'text', options: true },
      { key: 'provider_virtual_phone_url', label: '虚拟号码服务地址', type: 'url' },
      { key: 'provider_virtual_phone_key', label: '虚拟号码密钥（只写不回显）', type: 'password' },
      { key: 'provider_content_audit_enabled', label: '启用自动内容风控', type: 'switch' },
      { key: 'provider_content_audit_provider', label: '内容风控服务商', type: 'text', options: true },
      { key: 'provider_content_audit_url', label: '内容风控服务地址', type: 'url' },
      { key: 'provider_content_audit_key', label: '内容风控密钥（只写不回显）', type: 'password' },
      { key: 'provider_photo_ai_enabled', label: '启用人像视觉识别（近身/半身/全身/场景）', type: 'switch' },
      { key: 'provider_photo_ai_provider', label: '人像识别服务商', type: 'text', options: true },
      { key: 'provider_photo_ai_url', label: '人像识别服务地址', type: 'url' },
      { key: 'provider_photo_ai_key', label: '人像识别密钥（只写不回显）', type: 'password' },
      { key: 'provider_training_verify_enabled', label: '启用培训机构结业编号查询接口', type: 'switch', hint: '未配置或接口异常时自动回落机构库查重 + 人工复核' },
      { key: 'provider_training_verify_provider', label: '培训机构查询服务商', type: 'text', options: true },
      { key: 'provider_training_verify_url', label: '培训机构查询服务地址', type: 'url' },
      { key: 'provider_training_verify_key', label: '培训机构查询密钥（只写不回显）', type: 'password' }
    ]
  }
]

const ALL_KEYS = GROUPS.reduce((acc, g) => acc.concat(g.fields.map(f => f.key)), [])
const FIELD_MAP = {}
for (const g of GROUPS) for (const f of g.fields) FIELD_MAP[f.key] = Object.assign({ group: g.key }, f)

// 敏感字段掩码：只写不回显（password 单行、secret_text 支持 PEM 多行）
function isSecret(key) { return !!FIELD_MAP[key] && (FIELD_MAP[key].type === 'password' || FIELD_MAP[key].type === 'secret_text') }

function num(key, fallback) {
  const v = Number(cfg(key, ''))
  return Number.isFinite(v) && v >= 0 ? v : fallback
}
function json(key, fallback) {
  try { return JSON.parse(cfg(key, '')) } catch (e) { return fallback }
}
function flag(key, envName) {
  if (cfg(key, '') !== '') return cfg(key) === '1'
  return envName ? process.env[envName] === '1' : false
}
// 后台配置优先，环境变量兜底（便于部署脚本注入）
function providerUrl(key, envName) {
  return cfg(key, '') || (envName ? process.env[envName] || '' : '')
}

// 游客模式：未配置时默认开启（自愈兜底，老库缺键不影响体验）
function guestMode() {
  const v = cfg('guest_mode_enabled', '')
  return v === '' ? true : v === '1'
}

// 礼物打赏：未配置时默认开启（老库缺键不影响体验）
function giftEnabled() {
  const v = cfg('gift_enabled', '')
  return v === '' ? true : v === '1'
}

// 定位与地图：高德/腾讯 Key 由后台独占，服务端按需读取并自动降级
function mapConfig() {
  return {
    provider: ['amap', 'tencent', 'osm'].includes(cfg('map_provider', 'amap')) ? cfg('map_provider', 'amap') : 'amap',
    amapKey: String(cfg('amap_key', '') || '').trim(),
    tencentKey: String(cfg('tencent_map_key', '') || '').trim(),
    defaultCity: String(cfg('map_default_city', '') || '成都').trim() || '成都',
    geoEnabled: cfg('geo_enabled', '') === '' ? true : cfg('geo_enabled') === '1'
  }
}

// 对象存储：后台为唯一真相源，密钥只写不回显；路径前缀归一为纯项目目录
function normPathPrefix(raw) {
  return String(raw || '').trim().replace(/^https?:\/\/[^/]+\/?/i, '')
    .replace(/^\/+|\/+$/g, '').replace(/^uploads\/?/i, '').replace(/\/+$/g, '')
    .split('/').filter(s => s && s !== '.' && s !== '..').slice(0, 6).join('/')
}
function ossConfig() {
  const raw = String(cfg('oss_provider', 'local') || 'local').trim().toLowerCase()
  const provider = ({ aliyun: 'aliyun', 'aliyun-oss': 'aliyun', tencent: 'tencent', cos: 'tencent' })[raw] || 'local'
  const region = String(cfg('oss_region', '') || '').trim().slice(0, 40)
  return {
    provider,
    region: region || (provider === 'aliyun' ? 'oss-cn-hangzhou' : 'ap-guangzhou'),
    bucket: String(cfg('oss_bucket', '') || '').trim().slice(0, 100),
    accessKey: String(cfg('oss_access_key', '') || '').trim(),
    secretKey: String(cfg('oss_secret_key', '') || '').trim(),
    customDomain: String(cfg('oss_custom_domain', '') || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
    pathPrefix: normPathPrefix(cfg('oss_path_prefix', '') || ''),
    maxMb: Math.min(20, Math.max(1, num('oss_max_mb', 8)))
  }
}
function providerOf(key, fallback) {
  return String(cfg('provider_' + key + '_provider', '') || fallback).trim().toLowerCase()
}

// 前端半径档位：按后台 max_km 过滤，脏值回落默认档位
function radiusOptions() {
  const max = num('nearby_max_km', 50)
  const fallback = [1, 3, 5, 10, 50].filter(x => x <= max)
  const arr = json('nearby_radius_options', fallback)
  if (!Array.isArray(arr)) return fallback.length ? fallback : [5]
  const clean = [...new Set(arr.map(Number).filter(x => Number.isFinite(x) && x >= 0.5 && x <= max))].sort((a, b) => a - b).slice(0, 10)
  return clean.length ? clean : (fallback.length ? fallback : [Math.min(5, max)])
}

// 第三方服务接入状态与缺参诊断（后台展示，密钥绝不回显）
function providerStatus() {
  const mc = mapConfig(), oc = ossConfig()
  const svc = [
    { key: 'oss', label: '对象存储 OSS（本地 / 阿里云 / 腾讯云）', fallback: '本地 DATA_DIR/uploads', group: '存储', required: '服务地址与密钥' },
    { key: 'realname', label: '实名核验 + 人脸识别活体', fallback: '人工复核认证材料', group: '认证', required: '实名核验服务地址' },
    { key: 'ocr', label: '证件材料 OCR 识别', fallback: '本地 tesseract.js 中文离线识别 + 人工复核', group: '认证', required: '第三方 OCR 服务地址' },
    { key: 'education', label: '学历在线核验（学信网）', fallback: '人工复核学历材料', group: '认证', required: '学历核验服务地址' },
    { key: 'occupation', label: '职业/在职证明核验', fallback: '人工复核工牌/在职证明', group: '认证', required: '职业核验服务地址' },
    { key: 'asset', label: '房产/车产核验', fallback: '人工复核房产证/行驶证', group: '认证', required: '资产核验服务地址' },
    { key: 'pay', label: '微信/支付宝支付（V3 / 开放平台）', fallback: '内置演示支付桩（仅未配置任何真实通道时开放）', group: '商业化', required: '微信 V3 或支付宝必填参数' },
    { key: 'sms', label: '短信验证码', fallback: '手机号密码注册登录（无需短信）', group: '账户', required: '短信服务地址与签名模板' },
    { key: 'virtual_phone', label: '线下见面虚拟号码', fallback: '功能入口已预留，待服务商确定', group: '安全', required: '虚拟号码服务地址' },
    { key: 'content_audit', label: '头像/动态/聊天自动风控', fallback: '本地审核引擎 + 红娘人工审核 + 风控日志', group: '风控', required: '内容风控服务地址' },
    { key: 'photo_ai', label: '照片近身/远身视觉识别', fallback: '用户自标 + sharp 尺寸/清晰度校验', group: '资料', required: '人像识别服务地址' },
    { key: 'map', label: '地图 Web 服务（IP 定位/逆地理/地理编码）', fallback: '免费 IP API + 后台城市中心坐标兜底', group: 'LBS', required: '地图 Web 服务 Key' },
    { key: 'training_verify', label: '红娘结业编号机构查询', fallback: '合作机构库 + 编号规则/查重 + 人工复核', group: '红娘资质', required: '培训机构查询服务地址' },
    { key: 'oauth', label: '第三方登录（微信/QQ/支付宝）', fallback: '手机号密码登录（第三方登录入口自动隐藏）', group: '账户', required: '对应开放平台 AppID 与密钥' }
  ]
  // 每项服务状态直通对应参数设置处：跨页直达归位页签并高亮字段，本页服务按前缀聚焦编辑
  const CONFIG_TARGET = {
    oss:             { tab: 'oss',       keys: ['oss_provider', 'oss_region', 'oss_bucket', 'oss_access_key', 'oss_secret_key'] },
    map:             { tab: 'lbs',       keys: ['map_provider', 'amap_key', 'tencent_map_key'] },
    pay:             { tab: 'payment',   keys: ['pay_wechat_enabled', 'pay_alipay_enabled', 'pay_wechat_app_id', 'pay_alipay_app_id'] },
    oauth:           { tab: 'oauth',     keys: ['oauth_wechat_mp_enabled', 'oauth_wechat_open_enabled', 'oauth_qq_enabled', 'oauth_alipay_enabled'] },
    realname:        { tab: 'providers', prefix: 'provider_realname_' },
    ocr:             { tab: 'providers', prefix: 'provider_ocr_' },
    education:       { tab: 'providers', prefix: 'provider_education_' },
    sms:             { tab: 'providers', prefix: 'provider_sms_' },
    virtual_phone:   { tab: 'providers', prefix: 'provider_virtual_phone_' },
    content_audit:   { tab: 'providers', prefix: 'provider_content_audit_' },
    photo_ai:        { tab: 'providers', prefix: 'provider_photo_ai_' },
    training_verify: { tab: 'providers', prefix: 'provider_training_verify_' }
  }
  let missingKeys = []
  const needFields = pairs => {
    missingKeys = []
    return pairs.filter(([k]) => {
      if (String(cfg(k, '') || '').trim()) return false
      missingKeys.push(k)
      return true
    }).map(([, label]) => label)
  }
  return svc.map(s => {
    missingKeys = []
    const target = CONFIG_TARGET[s.key] || null
    let enabled = true, provider = '', url = '', missing = [], configured = false, local = false, modeLabel = ''
    if (s.key === 'oss') {
      provider = oc.provider
      if (provider === 'aliyun') {
        missing = needFields([['oss_bucket', 'Bucket'], ['oss_access_key', 'AccessKey ID'], ['oss_secret_key', 'AccessKey Secret']])
        url = oc.customDomain ? 'https://' + oc.customDomain : 'https://' + oc.region + '.aliyuncs.com'
        modeLabel = '阿里云 OSS'
      } else if (provider === 'tencent') {
        missing = needFields([['oss_bucket', 'Bucket'], ['oss_access_key', 'SecretId'], ['oss_secret_key', 'SecretKey']])
        url = oc.customDomain ? 'https://' + oc.customDomain : 'https://' + oc.bucket + '.cos.' + oc.region + '.myqcloud.com'
        modeLabel = '腾讯云 COS'
      } else {
        url = ''; local = true
        modeLabel = '本地存储'
      }
      configured = local || !missing.length
    } else if (s.key === 'map') {
      enabled = mc.geoEnabled
      provider = mc.provider
      if (provider === 'amap') {
        missing = needFields([['amap_key', '高德 Web 服务 Key']])
        url = 'https://restapi.amap.com'
        modeLabel = '高德地图'
      } else if (provider === 'tencent') {
        missing = needFields([['tencent_map_key', '腾讯位置服务 Key']])
        url = 'https://apis.map.qq.com'
        modeLabel = '腾讯地图'
      } else { modeLabel = 'OpenStreetMap 免费' }
      configured = enabled && !missing.length
    } else if (s.key === 'sms') {
      enabled = flag('provider_sms_enabled', 'PROVIDER_SMS_ENABLED')
      provider = providerOf('sms', 'custom') || 'custom'
      if (provider === 'aliyun') {
        missing = needFields([['provider_sms_access_key_id', 'AccessKey ID'], ['provider_sms_access_key_secret', 'AccessKey Secret'], ['provider_sms_sign_name', '短信签名'], ['provider_sms_template_code', '模板 CODE']])
        url = 'https://dysmsapi.aliyuncs.com'
        modeLabel = '阿里云短信'
      } else if (provider === 'tencent') {
        missing = needFields([['provider_sms_access_key_id', 'SecretId'], ['provider_sms_access_key_secret', 'SecretKey'], ['provider_sms_sign_name', '短信签名'], ['provider_sms_template_code', '模板 ID'], ['provider_sms_sdk_app_id', 'SDK AppID']])
        url = 'https://sms.tencentcloudapi.com'
        modeLabel = '腾讯云短信'
      } else {
        url = providerUrl('provider_sms_url', 'PROVIDER_SMS_URL')
        if (!url) { missing = ['短信服务地址']; missingKeys = ['provider_sms_url'] }
        modeLabel = '自定义短信服务'
      }
      configured = enabled && !missing.length
    } else if (s.key === 'ocr') {
      enabled = flag('provider_ocr_enabled', 'PROVIDER_OCR_ENABLED')
      provider = providerOf('ocr', 'local') || 'local'
      if (provider === 'local') { local = true; configured = enabled; modeLabel = '内置本地 OCR' }
      else {
        url = providerUrl('provider_ocr_url', 'PROVIDER_OCR_URL')
        if (!url) { missing = ['第三方 OCR 服务地址']; missingKeys = ['provider_ocr_url'] }
        configured = enabled && !missing.length
        modeLabel = '第三方 OCR'
      }
    } else if (s.key === 'oauth') {
      const ready = require('./oauth').available()
      provider = ready.map(x => x.key).join(', ') || 'none'
      configured = ready.length > 0
      enabled = configured
      local = !configured
      modeLabel = configured ? ('已启用 ' + ready.map(x => x.name).join(' / ')) : '手机号密码登录'
      missing = ['至少一个第三方登录渠道的 AppID 与密钥']
    } else if (s.key === 'pay') {
      const st = require('./payment').status()
      provider = st.channels.filter(c => c.ready).map(c => c.key).join(', ') || 'none'
      enabled = st.experience_mode || st.channels.some(c => c.ready)
      configured = st.channels.some(c => c.ready) || st.custom_gateway_ready
      local = st.experience_mode
      modeLabel = configured ? ('已启用 ' + (provider === 'none' ? '自定义网关' : provider)) : '演示支付桩'
      missing = st.channels.filter(c => c.params_ready && !c.enabled).map(c => c.label + '开关未启用')
    } else if (!target) {
      // 职业/资产核验当前只有人工复核兜底，没有第三方参数，不虚报「待补参数」
      enabled = false; configured = false; local = true; modeLabel = '人工复核'
    } else {
      enabled = flag(`provider_${s.key}_enabled`, `PROVIDER_${s.key.toUpperCase()}_ENABLED`)
      provider = providerOf(s.key, 'custom') || 'custom'
      url = providerUrl(`provider_${s.key}_url`, `PROVIDER_${s.key.toUpperCase()}_URL`) ||
        (s.key === 'realname' ? process.env.VERIFY_PROVIDER_URL || '' : '')
      if (!url) { missing = [s.required]; missingKeys = [`provider_${s.key}_url`] }
      configured = enabled && !missing.length
      modeLabel = '已接入第三方'
    }
    return Object.assign({}, s, {
      provider, provider_label: providerLabel(provider),
      enabled, configured, ready: configured, missing,
      missing_keys: missingKeys,
      config_tab: target ? target.tab : '',
      config_keys: target ? (target.keys || []) : [],
      config_prefix: target ? (target.prefix || '') : '',
      mode: configured ? (local ? 'local' : 'external') : 'fallback',
      mode_label: configured ? modeLabel : '内置/人工兜底',
      url: configured ? url : ''
    })
  })
}

function list() {
  const rows = all('SELECT key,value,updated_at FROM config')
  const map = {}
  for (const r of rows) map[r.key] = r
  return {
    groups: GROUPS.map(g => ({
      key: g.key, label: g.label, hint: g.hint || '',
      fields: g.fields.map(f => ({
        key: f.key, label: f.label, type: f.type, hint: f.hint || '',
        options: f.options ? optionsForKey(f.key, map) : null,
        value: isSecret(f.key) ? (map[f.key] && map[f.key].value ? '******' : '') : (f.type === 'json' ? prettyJson(map[f.key] && map[f.key].value) : (map[f.key] ? map[f.key].value : '')),
        updated_at: map[f.key] ? map[f.key].updated_at : ''
      }))
    })),
    providers: providerStatus()
  }
}

function prettyJson(s) {
  if (!s) return ''
  try { return JSON.stringify(JSON.parse(s), null, 2) } catch (e) { return s }
}

// 套餐/充值档位/礼物目录的 code 是订单与流水关联的内部主键，由服务端自动生成并保留存量值，后台不暴露手填
const CODE_PREFIX = { plans: 'plan', credit_recharge_packs: 'pack', gift_catalog: 'gift' }
// 比例类参数后台保存即限幅，杜绝写入 2 倍抽佣等脏值
const RATE_MAX = {
  distribution_level1_rate: 1, distribution_level2_rate: 1,   distribution_level3_rate: 1,
  rank_weight_met: 1, rank_weight_mutual: 1, rank_weight_rate: 1,
  rank_level1_min: 100, rank_level2_min: 100, rank_level3_min: 100, rank_level4_min: 100,
  seeker_distribution_rate: 1, withdraw_fee_rate: 1,
  gift_tip_commission_rate: 0.5, gift_settle_commission_rate: 0.5, commission_settle_fee_rate: 0.5,
  personality_fusion_weight: 0.3
}
function normalizeCodes(key, rawJson) {
  const prefix = CODE_PREFIX[key]
  if (!prefix) return rawJson
  let arr
  try { arr = JSON.parse(rawJson) } catch (e) { return rawJson }
  if (!Array.isArray(arr)) return rawJson
  const used = new Set()
  const out = arr.map(it => {
    const row = Object.assign({}, it)
    let code = String(row.code || '').trim()
    if (!code || used.has(code)) {
      do { code = prefix + '_' + crypto.randomBytes(4).toString('hex') } while (used.has(code))
    }
    used.add(code)
    row.code = code
    return row
  })
  return JSON.stringify(out)
}

function set(key, rawValue, { allowNew = false, clear = false, rankCheck = true } = {}) {
  const f = FIELD_MAP[key]
  if (!f) {
    if (!allowNew) throw Object.assign(new Error('配置项不存在'), { status: 404 })
  } else {
    let v = rawValue
    if (f.type === 'number') {
      v = Number(v)
      const maxRate = RATE_MAX[key]
      if (!Number.isFinite(v) || v < 0 || (maxRate !== undefined && v > maxRate)) {
        throw Object.assign(new Error(f.label + (maxRate !== undefined ? ('须在 0~' + maxRate + ' 之间') : '须为非负数字')), { status: 400 })
      }
      v = String(v)
    } else if (f.type === 'switch') {
      v = (v === true || v === '1' || v === 1 || v === 'true') ? '1' : '0'
    } else if (f.type === 'json') {
      try { JSON.parse(v) } catch (e) { throw Object.assign(new Error(f.label + '须为合法 JSON'), { status: 400 }) }
      v = normalizeCodes(key, JSON.stringify(JSON.parse(v)))
    } else if (f.type === 'url') {
      v = String(v || '').trim().slice(0, 500)
      if (v) {
        let u
        try { u = new URL(v) } catch (e) { throw Object.assign(new Error('服务地址格式无效'), { status: 400 }) }
        if (u.username || u.password) throw Object.assign(new Error('服务地址不得包含账号密码'), { status: 400 })
        const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
        const localDev = h === 'localhost' || h === '127.0.0.1'
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && localDev)) {
          throw Object.assign(new Error('外部服务地址必须使用 https://'), { status: 400 })
        }
        if (h === '::1' || h === '0.0.0.0') {
          throw Object.assign(new Error('服务地址不可指向内网'), { status: 400 })
        }
        if (/^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) {
          throw Object.assign(new Error('服务地址不可指向内网'), { status: 400 })
        }
      }
    } else {
      v = String(v == null ? '' : v).slice(0, 20000)
    }
    // LBS / OSS / 第三方服务商枚举与路径语义校验（避免脏值导致链路失效）
    if (key === 'map_provider' && !['amap', 'tencent', 'osm', ''].includes(String(v).trim())) {
      throw Object.assign(new Error('地图服务商只能是 amap、tencent 或 osm'), { status: 400 })
    }
    if (key === 'oss_provider' && !['local', 'aliyun', 'aliyun-oss', 'tencent', 'cos', ''].includes(String(v).trim().toLowerCase())) {
      throw Object.assign(new Error('存储方式只能是 local、aliyun 或 tencent'), { status: 400 })
    }
    if (key === 'oss_path_prefix') {
      const p = String(v || '').trim()
      if (p && (/[\\<>?"'\r\n]/.test(p) || p.includes('..') || p.length > 120)) {
        throw Object.assign(new Error('存储路径前缀无效'), { status: 400 })
      }
      v = normPathPrefix(p)
    }
    if (key === 'oss_bucket' && v && !/^[A-Za-z0-9._-]{1,100}$/.test(v)) {
      throw Object.assign(new Error('Bucket 名称无效'), { status: 400 })
    }
    if ((key === 'pay_wechat_private_key_path' || key === 'pay_wechat_public_key_path') && v) {
      const p = String(v).trim().replace(/\\/g, '/')
      if (p.length > 160 || /[<>?*"'\r\n]/.test(p) || p.includes('..') || (p.startsWith('/') && !p.includes('certs/'))) {
        throw Object.assign(new Error('证书路径无效，请通过后台上传或填写 certs/ 下的相对路径'), { status: 400 })
      }
      v = p
    }
    if (key === 'oss_region' && v && !/^[A-Za-z0-9-]{1,40}$/.test(v)) {
      throw Object.assign(new Error('地域 Region 无效'), { status: 400 })
    }
    if (FIELD_MAP[key] && key.endsWith('_provider')) {
      const allowed = {
        provider_realname_provider: ['custom', 'aliyun', 'tencent', ''],
        provider_ocr_provider: ['local', 'custom', 'aliyun', 'tencent', ''],
        provider_education_provider: ['custom', 'local', ''],
        provider_pay_provider: ['custom', 'wechat', 'alipay', ''],
        provider_sms_provider: ['custom', 'aliyun', 'tencent', ''],
        provider_virtual_phone_provider: ['custom', 'aliyun', 'tencent', ''],
        provider_content_audit_provider: ['local', 'custom', 'aliyun', 'tencent', ''],
        provider_photo_ai_provider: ['custom', 'aliyun', 'tencent', '']
      }[key]
      if (allowed && !allowed.includes(String(v).trim().toLowerCase())) {
        throw Object.assign(new Error('服务商无效，可选：' + allowed.filter(Boolean).join(' / ')), { status: 400 })
      }
      v = String(v).trim().toLowerCase()
    }
    if (key === 'map_default_city') {
      const city = String(v).trim()
      if (!city || city.length > 30 || /[\r\n<>"]/.test(city)) throw Object.assign(new Error('兜底城市名称无效'), { status: 400 })
      const hit = get('SELECT code FROM geo_cities WHERE name=? AND enabled=1', [city])
      if (!hit) throw Object.assign(new Error('兜底城市须先在「LBS 与地图定位」城市列表中启用'), { status: 400 })
      v = city
    }
    if (key === 'nearby_radius_options') {
      let arr
      try { arr = JSON.parse(v) } catch (e) { throw Object.assign(new Error('半径档位须为 JSON 数字数组'), { status: 400 }) }
      if (!Array.isArray(arr) || !arr.length || arr.length > 10 || arr.some(x => !Number.isFinite(Number(x)) || Number(x) < 0.5 || Number(x) > 500)) {
        throw Object.assign(new Error('半径档位须为 1~10 个 0.5~500 的数字'), { status: 400 })
      }
      v = JSON.stringify([...new Set(arr.map(Number))].sort((a, b) => a - b))
    }
    if (rankCheck && /^rank_level[1-4]_min$/.test(key)) {
      const idx = Number(key.slice(10, 11))
      const mins = [1, 2, 3, 4].map(i => Number(cfg('rank_level' + i + '_min', i === 1 ? '0' : String((i - 1) * 25))))
      mins[idx - 1] = Number(v)
      if (mins.some((m, i) => i > 0 && m <= mins[i - 1])) {
        throw Object.assign(new Error('等级最低综合分须逐档递增'), { status: 400 })
      }
    }
    if (/^rank_level[1-4]_name$/.test(key)) {
      const name = String(v || '').trim().slice(0, 20)
      if (!name) throw Object.assign(new Error('等级名称不能为空'), { status: 400 })
      v = name
    }
    // 掩码值或空输入不覆盖库中旧密钥；显式清除才可清空
    if (isSecret(key) && !clear && (v === '******' || v === '')) return { ok: true, key, kept: true }
    run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', [key, v, now()])
    return { ok: true, key, value: isSecret(key) ? '******' : v }
  }
  run('INSERT INTO config(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', [key, String(rawValue), now()])
  return { ok: true, key, value: String(rawValue) }
}

function bulkSave(items) {
  if (!Array.isArray(items)) throw Object.assign(new Error('参数格式无效'), { status: 400 })
  const overrides = {}
  for (const it of items) if (it && /^rank_level[1-4]_min$/.test(it.key)) overrides[it.key] = Number(it.value)
  if (Object.keys(overrides).length) {
    const mins = [1, 2, 3, 4].map(i => overrides['rank_level' + i + '_min'] !== undefined
      ? overrides['rank_level' + i + '_min'] : Number(cfg('rank_level' + i + '_min', i === 1 ? '0' : String((i - 1) * 25))))
    if (mins.some((m, i) => !Number.isFinite(m) || m < 0 || m > 100) || mins.some((m, i) => i > 0 && m <= mins[i - 1])) {
      throw Object.assign(new Error('等级最低综合分须逐档递增且不超过 100'), { status: 400 })
    }
  }
  for (const it of items) set(it.key, it.value, { rankCheck: false })
  return list()
}

module.exports = { GROUPS, ALL_KEYS, FIELD_MAP, cfg, num, json, flag, guestMode, giftEnabled, mapConfig, ossConfig, normPathPrefix, providerOf, radiusOptions, providerUrl, list, set, bulkSave, providerStatus }
