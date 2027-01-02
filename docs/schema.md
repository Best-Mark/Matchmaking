# 数据库表结构（SQLite · `server/src/db.js` 为唯一真相源）

启动即幂等自愈：`CREATE TABLE IF NOT EXISTS` + `addColumnIfMissing` + `INSERT OR IGNORE` 种子配置，并可重入事务 `tx()`。老库角色自动迁移：`user → seeker`、`admin → matchmaker + is_admin=1`。数据目录由 `DATA_DIR` 控制，测试用临时目录隔离。

## 账户层（users）与资料层（profiles）严格分离

| 表 | 关键字段 | 说明 |
|---|---|---|
| `users` | id, phone, password_hash, wx_openid, wx_unionid, wx_nickname, wx_avatar, role, is_admin, agent_matchmaker_id, status, nickname, avatar, vip_level, vip_expires_at, points, credit_balance, invite_code, invited_by, distributor_id, created_at | 业务角色 `seeker`/`matchmaker`；`is_admin` 为运维权限；`agent_matchmaker_id` 为相亲者归属红娘（首次绑定不可覆盖）；`invited_by` 为红娘三级分销层级链（首次绑定不可覆盖）；`distributor_id` 为相亲者分销员（独立字段，开关关闭只停用该归因，不影响 `invited_by` 层级）；`credit_balance` 为礼遇值余额 |
| `profiles` | user_id, gender, birth_year, height, weight, city, district, lat, lng, education, occupation, occupation_type, income, marital, house, car, about, marriage_view, family_bg, future_plan, values_tags, lifestyle_tags, partner_expect, most_highlight, most_embarrassing, tags, photos, photo_types, visible_nearby, privacy_zones, invisible, completeness | 婚恋资料与 LBS 隐私设置，与账户资料互不混用；公开读走白名单；结构化选项与趣味问答参与完整度和融合度，并对普通观众按礼物递进开放（`deep_profile`）；`photo_types` 与 `photos` 下标一一对应；`gift_tiers` 为老库保留列，已不再写入 |

## 认证与本地审核

| 表 | 说明 |
|---|---|
| `verifications` | type(realname/education/occupation/asset/house/car)、status(pending/approved/rejected)、`id_no_mask`（明文不落库）、material_url、provider、review_note、reviewer_id、`expires_at`、`expires_source`(policy/id_card)、`id_expiry`（证件有效期或 `long_term`）、`renewed_from`（原地更新链上一条认证 id） |
| `badges` | 本地审核或人工复核通过后授予的勋章（user_id, type） |
| `local_audit_logs` | 本地审核全量日志（目标类型/ID、动作、原因列表、详情） |
| `risk_logs` | 礼物打赏即时结算、存量约见预扣/退款、提现审核/打款、账目自检异常等风控与资金留痕（只读，绝不自动改账） |

## LBS

| 表 | 说明 |
|---|---|
| `tracks` | (user_id, day, geohash) 近 7 天生活轨迹网格，用于「相遇轨迹」交集计算 |

## 付费解锁、中意与面约见

| 表 | 说明 |
|---|---|
| `view_unlocks` | (id, user_id, target_user_id, order_id, created_at) 单次付费查看授权，幂等唯一 |
| `interests` | (id, from_user, to_user, note, status, matchmaker_a, matchmaker_b) 中意单，自动记录双方归属红娘 |
| `date_arrangements` | (id, interest_id, matchmaker_a, matchmaker_b, ma_status, mb_status, status, meeting_at, meeting_place, feedback) 单/双红娘面约见；双红娘时 `ma_status`/`mb_status` 均确认后生效 |
| `gift_sends` | (id, from_user, to_user, gift_code, gift_name, credits, platform_fee_credits, net_credits, note, reached_level, created_at) 礼物打赏流水唯一真相源；赠送即扣礼遇值并按 `gift_tip_commission_rate`（默认 0.1，后台可配，向下取整）抽佣、净额入账被约方、不可退；按 `(from_user,to_user)` 累计 `credits` 决定递进权益档位；守恒 `credits = net_credits + platform_fee_credits` |
| `direct_dates` | (id, from_user, to_user, tier_index, gift_name, gift_credits, note, status, meeting_at, meeting_place, feedback, refunded, responded_at, locked_at, completed_at, complete_source, complete_due_at, dispute_until, settled_credits, refunded_credits, pre_dispute_status, platform_fee_credits) 凭礼物累计达约见资格后可发起，新记录 `gift_credits=0`；状态 `pending→locked→completed`，拒绝或超时未回应（默认 48h）自动关闭，同意后锁约，约方确认或超默认时限（默认 72h，自见面时间起算）视为完成；`disputed/arbitrated` 仅裁决约定争议。老库 `gift_credits>0` 记录仍按原预扣/退还/抽佣结算口径处理并保持 `settled_credits + refunded_credits + platform_fee_credits = gift_credits` |
| `direct_date_disputes` | (id, direct_date_id, from_user, reason, status(open/resolved), decision(uphold/refund_full/refund_partial), refund_credits, resolver_id, resolve_note, created_at, resolved_at) 锁约期与完成后 7 天内申诉记录；无预扣资金仅可 `uphold`，存量预扣记录支持全额/部分退还；裁决事务幂等并留风控日志 |

## 红娘分销与种子入驻费抵扣码（C 端展示名：相亲团 / 我的收益）

**概念严格分离**：`certificate_numbers` 结业编号是红娘唯一准入凭证（机构发放、唯一核销）；`cdks` 是平台后台发放给前期种子红娘的入驻费抵扣码，仅抵付 `matchmaker_fee_cents` 入驻费，绝不授予准入资格，须先有 `matchmaker_credentials` approved 记录方可使用；`seed_cdk_enabled` 后台开关可一键停用抵扣码，红娘工作台 `/workbench/cdks` 自签发接口已关闭（`403 SEED_CDK_ADMIN_ONLY`）。

**红娘码口径**：`matchmaker_code_prefix`（默认 M）+ 6 位事务内原子升序序号（`config.matchmaker_code_seq`）+ 1 位加权校验码，共 8 位（如 `M0000024`）；序号超 6 位自动扩位，支持全国百万级红娘。相亲者邀请码走独立 `S` 序号不消耗红娘码；旧格式红码（MM-AGENT-001 / MM+8 位随机）保持可查可绑定，演示账号一次性迁移至简码。

| 表 | 说明 |
|---|---|
| `matchmaker_institutions` | 合作培训机构库：name, prefix(结业编号发号前缀，必填), website(官网查询入口), note, enabled, created_at, updated_at |
| `institution_admins` | 机构独立管理员账号：institution_id, phone(UNIQUE), password_hash, name, status, last_login_at；签发 `kind=institution` 独立令牌，绝不混入用户/后台鉴权 |
| `certificate_numbers` | 机构发放的结业编号：institution_id, code(UNIQUE), student_name, status(unused/used/revoked), issued_by, issued_at, used_by(部分唯一索引，一码仅对应一个红娘), used_at, revoked_at, expires_at, note；发号按后台日/周/月时段配额（`certificate_quota_period`/`certificate_quota_limit`）拦截，编号即凭证、核验即唯一核销自动准入 |
| `matchmaker_credentials` | 结业编号核销留痕：user_id, institution_id/name, certificate_no, status='approved', review_note='结业编号核验通过', reviewed_at；入驻闸门读此表 approved 记录 |
| `matchmaker_rankings` | user_id(PK), city, met_count, mutual_count, arrangement_total, completion_rate, score, level_index, level_name, circle_size, updated_at；综合分 =（面约完成数×`rank_weight_met` + 互选对数×`rank_weight_mutual` + 面约完成率×`rank_weight_rate`）÷ 权重之和，上限 100；互选对数含双向中意与线下活动互选，完成率=已面约÷已结单约见；等级按四档后台阈值（`rank_level1..4_min/name`）自动升降；启动/约见结单/互选/后台改配置时幂等重算，读取超 `rank_sync_minutes` 自动刷新；纯荣誉展示，不改变分销层级与佣金比例 |
| `cdks` | code, batch, role_target, status(unused/used), max_uses, used_count, expires_at, issuer_id, used_by, used_at；平台后台专属发放的种子入驻费抵扣码，仅抵扣红娘入驻费、不替代结业编号准入，`seed_cdk_enabled=0` 时停用兑换 |
| `commissions` | agent_id, from_user_id, order_id, amount_cents, platform_fee_cents, net_cents, rate, kind(`seeker_pay`/`subagent_pay`/`subagent_join`/`seeker_distribution`), `level`(0=相亲者分销,1/2/3=红娘三级), status, 按 `(order_id,agent_id,kind)` 幂等；净额 `net_cents = amount_cents - platform_fee_cents` 计入可提现余额 |

**三级分销口径**：按红娘 `invited_by` 邀请链向上追溯 L1（归属/直接上级）→ L2（上上级）→ L3（上上上级），层级按有效红娘祖先深度固定，每级可独立开关与设置比例（0~1），关闭某级不改变其它级次；累计计提比例封顶订单金额 100%。相亲者订单从归属红娘起算，红娘入驻付费订单从直接邀请人起算；配置即时生效，仅作用于此后新订单。相亲者分销员开关独立控制 `distributor_id` 归因与相亲者拿佣，关闭后红娘三级层级与提成照常结算。
| `withdrawals` | agent_id, amount_cents, fee_cents, actual_cents, channel(wechat/alipay/bank), account, real_name, status(pending/approved/rejected/paid), trade_no, review_note, reviewer_id, paid_at；手续费从申请额内扣，实到 `actual_cents = amount_cents - fee_cents`；pending/approved 按申请额预占可提现余额，驳回自动释放 |
| `platform_fees` | (id, user_id, kind(`gift_tip`/`gift_settle`/`commission_settle`/`withdraw_fee`), ref_id, amount, unit(`credit`/`cent`), rate, note, created_at) 抽佣与手续费台账；`gift_tip` 为礼物打赏即时抽佣，`gift_settle` 为存量约见结算抽佣（仲裁冲正记负数） |
| `orders` | user_id, amount_cents, plan_code, status(pending/paid), `order_type`(`membership`/`credit_recharge`/`view_unlock`/`matchmaker`), `target_id`, `agent_id`, `credit_amount`, trade_no |
| `credit_logs` | (user_id, delta, balance_after, reason, ref_id, created_at) 礼遇值充入、订阅赠送、查看扣减、礼物打赏收支、存量约见预扣/退还/结算/仲裁追回全量流水 |
| `notifications` | (id, user_id, type, title, body, link, ref_id, read_at, created_at) 全局通知中心，按 `(user_id,type,ref_id)` 幂等去重 |

## 结构化资料、融合度与照片校验

| 项 | 说明 |
|---|---|
| `services/profile.js` | `values_tags`/`lifestyle_tags`/`partner_expect` 按后台 `profile_*_options` 白名单校验（每项最多 10 项）；`most_highlight`/`most_embarrassing` ≤300 字并纳入本地审核联系方式/敏感词检测；`calcCompleteness()` 计入结构化字段；选项字典由 `GET /api/meta` 与 `GET /api/profile/options` 下发 |
| `services/fusion.js` | 融合度 0~100：价值观 0.35 + 生活方式 0.20 + 择偶期待 0.15 + 基础条件 0.20 + 资料与认证 0.10；双方完成同一性格测试主题且 `personality_fusion_weight > 0`（默认 0.10，后台可配 0~0.30）时追加第六维「性格与相处」，权重归一化后总分仍 0~100；缺数据给中性 50 不臆断；`brief()` 仅两位 `seeker` 之间返回等级与共同标签（C 端零分数，解锁时附 `analysis.common_points`/`differences` 中性措辞），`full()` 提供精确分、逐项明细与共同/差异分析（红娘工作台） |
| `services/personality.js` | 性格测试唯一真相源：后台多套主题题库轮换上线（同一时刻仅一个 `active=1`，切换时仅对完成过旧主题且未完成新主题的用户推一次 `personality_new_theme`）；`submit()` 校验全题并按双极坐标轴均值生成画像；单题答案仅本人可读，`comparison()` 仅在「已解锁对方资料 + 双方完成同一主题」时返回轴对照，零单题答案；`fusionDimension()` 供 `fusion.full()` 追加第六维 |
| `services/photo-check.js` | 用户自标 `closeup`/`half`/`full`/`scene`；`sharp` 校验 JPG/PNG/WebP、最短边 ≥ 后台阈值（默认 300px）、拉普拉斯方差 ≥ 清晰度阈值（默认 12）；外部图片不可达或校验关闭只记 `checked:false` 不阻断资料保存；第三方视觉识别 `provider_photo_ai_*` 可插拔，结果仅作未标注项的 AI 建议 |

## 性格测试题库与结果

| 表 | 说明 |
|---|---|
| `personality_themes` | (id, code UNIQUE, title, subtitle, description, axes JSON, questions JSON, active INTEGER, notified_at, sort, created_at, updated_at) 后台轮换上线的主题题库；内置 `communication`/`conflict`/`rhythm` 三套，每套 2 条双极坐标轴 + 4 道场景题，选项映射轴分 0~100；`active=1` 同一时刻仅一条，`notified_at` 保证新主题提醒仅发一次 |
| `personality_results` | (user_id, theme_id, answers JSON, profile JSON, summary, completed_at, PRIMARY KEY(user_id,theme_id)) 用户按主题作答结果与画像；`answers` 仅本人读取接口返回，对照接口与公开资料零下发 |

## 认证有效期与原地更新

| 项 | 说明 |
|---|---|
| `services/verify-expiry.js` | 唯一真相源：`computeExpiry()` 取后台按类型有效期（实名默认 1825 天、其余 1095 天，0=长期）与身份证到期日（`id_expiry`）较早者；`stateOf()` 按 `verify_advance_days`（默认 30）与 `verify_grace_days`（默认 30）实时推导 `valid/expiring/grace/blocked`；`badgeTypes()` 到期即灰显认证勋章；`assertRealnameUsable()` 仅实名超宽限期才以 403 `VERIFY_EXPIRED` 暂停发起直接约见、报名线下活动与红娘入驻资质核验；`scan()` 每小时幂等推送 `verify_expiring`/`verify_expired`/`verify_blocked` 系统通知 |
| 权益分层 | 到期（含宽限）仅灰显勋章与诚信档案降级为「待更新」，不影响已购会员、礼遇值、已解锁资料与已约见单；原地提交新材料通过即恢复勋章与能力，旧记录留作历史并通过 `renewed_from` 保留更新链；后台「认证有效期与更新」同页管理有效期参数、到期名单与一键提醒 |
| `services/ocr.js` | 身份证国徽面抽取有效期限（`YYYY-MM-DD` 或 `long_term`），提交认证时 OCR 辅助回填 `id_expiry`（手填值严格校验，OCR 脏值静默忽略不阻断提交） |

## 游客模式

| 项 | 说明 |
|---|---|
| `guest_mode_enabled` | 配置中心「游客与访问」开关，种子默认开启；`settings.guestMode()` 缺键兜底 true，`GET /api/meta` 下发 |
| `utils/auth.guestReadable` | 游客可读中间件：关闭时匿名返回 401 `LOGIN_REQUIRED`；开启时匿名放行且 `req.user` 为空 |
| 匿名只读范围 | `/discover/nearby`（`guestNearby()` 脱敏概览，不依赖定位）、`/discover/encounters`（空列表+提示）、`/profile/:id`（统一 `briefProfile` + `guest:true` + `fusion:null`）、`/match/activities`、`/feed` 列表、`/auth/matchmakers`、`/profile/options`、`/membership/plans`；原图地址与联系方式零下发 |
| 按需登录 | 需身份接口 401 统一 `code: LOGIN_REQUIRED`；前端 `api.loginPrompt` + `LoginPrompt.vue` 弹底部引导，登录成功按 `redirect` 回跳原页面 |

## 未解锁摘要与服务端模糊

| 项 | 说明 |
|---|---|
| `access.briefProfile()` | 未解锁时仅返回基础条件（昵称、性别、年龄、城市、身高、学历、职业、婚况）+ 认证勋章 + 照片张数；头像与相册仅返回 `/api/profile/blur` 签名模糊图 URL，原图地址零下发，绝不含联系信息 |
| `GET /api/profile/blur` | `u`(原图地址)+`e`(有效期)+`sig`(绑定 `u/s/b/e` 的 HMAC 签名)+`s`(尺寸)+`b`(模糊强度)，`sharp` 服务端真模糊并缓存（1 小时，最多 200 条），失败回退模糊占位 SVG 且绝不回退原图；校验签名与有效期、拦截 IPv4/IPv6 私网与映射地址、超时 4s、响应上限 4MB |
| 解锁闸门 | `POST /api/access/unlock` 须有效订阅（`isVipActive`，未订阅/已到期返回 403 `MEMBERSHIP_REQUIRED`）+ 礼遇值充足；已解锁记录不因订阅到期失效，到期后续费可继续解锁新对象 |

## 礼物打赏与递进权益

| 项 | 说明 |
|---|---|
| `config.gift_tip_commission_rate` | 礼物赠送平台抽佣比例（默认 0.1，范围 0~0.5，0=关闭，向下取整），后台即改即生效且仅影响此后新赠送；`services/fees.js` 的 `giftTipRate()`/`calcGiftTipFee()` 唯一口径，`platform_fees` 记 `kind='gift_tip'`；`gift_settle_commission_rate` 仅用于存量约见赠礼结算 |
| `config.gift_catalog` | 项目统一设计的礼物目录（`code/name/icon/credits/desc/enabled`），后台 JSON 即改即生效；`services/gifts.catalog()` 清洗脏值并回落默认目录 |
| `config.gift_unlock_levels` | 累计赠送递进档位（`level/name/threshold_credits/unlocks/desc`），`unlocks` 白名单：`deep_profile`（深度档案）、`date_request`（直接约见资格）、`priority`（红娘优先协调）；高等级累积包含低等级权益 |
| `services/gifts.js` | 赠送前置 = `gift_enabled` + 有效订阅 + 已花礼遇值解锁查看；扣费、抽佣（`gift_tip_commission_rate` 向下取整）、净额入账与 `gift_sends` 流水同一事务完成，赠送即结算不可退；跨档写通知并触发 `gift_level_reached` |
| `services/access.js` | `splitProfile()` 把深度字段从基础清晰资料分离到 `deep_profile`；运营/红娘与达档用户可见，普通用户仅在累计礼物达 `deep_profile` 门槛后可见，零联系信息 |

## 社区与运营

| 表 | 说明 |
|---|---|
| `moments` / `moment_likes` | 圈层广场动态与点赞，本地审核拦截文本联系方式外泄与敏感词，并校验图片规格与图中文字 OCR（`services/image-audit.js`，第三方内容风控可插拔）；待人工复核内容以 `status='pending'` 落库并由后台复核 |
| `crm_profiles` | 红娘内部标签、生命周期 stage(registered→active→paid→matched→met→deal/lost)、归属红娘 `matchmaker_id`、备注 |
| `activities` / `activity_signups` | 线下相亲局与报名 |
| `point_logs` / `visit_logs` / `blocks` | 积分流水、谁看过我、双向屏蔽 |
| `config` | 运营参数唯一真相源（套餐定价、解锁/入驻费、分佣与抽佣比例、礼物目录与递进档位、本地审核词典与开关、LBS 与地图定位、积分、第三方接入、游客模式、融合度权重、性格测试开关与第六维权重），后台可改；`amap_key`/`tencent_map_key`/`oss_access_key`/`oss_secret_key` 及全部 `provider_*_key`/`provider_*_access_key_secret` 只写不回显；另存 `update_*` 键供 `services/updater.js` 记录自动更新配置、上次检查时间与结果、`geo_cities_seed_v1` 一次性城市种子标记与 `oss_sync_state` 存量同步标记 |

## 对象存储与第三方服务参数

| 服务 | 配置键 | 实现与降级 |
|---|---|---|
| 对象存储 | `oss_provider`(local/aliyun/tencent)、`oss_region`、`oss_bucket`、`oss_access_key`、`oss_secret_key`、`oss_custom_domain`、`oss_path_prefix`、`oss_max_mb`、`oss_sync_state` | `services/oss.js` 配置仅读 DB；`ali-oss` / `cos-nodejs-sdk-v5` 懒加载单例，缺凭据或 SDK 异常降级本地；新图先落 `DATA_DIR/uploads` 再传云端，`/uploads` 四级降级（OSS 302 优先 → 本地直出 → 本地缺失再 302 OSS → 404）；存量同步仅零失败才开 OSS 优先 |
| 短信 | `provider_sms_enabled`、`provider_sms_provider`(aliyun/tencent/custom)、`provider_sms_url`、`provider_sms_access_key_id`、`provider_sms_access_key_secret`、`provider_sms_sign_name`、`provider_sms_template_code`、`provider_sms_sdk_app_id`、`provider_sms_region` | `services/sms.js` 内置阿里云 HMAC-SHA1 与腾讯云 TC3-HMAC-SHA256 签名发送，custom 走 `withProvider` 超时封装；未启用返回 `available:false` 走手机号密码登录；后台只读查询探测凭据不发送真短信 |
| 地图 | `map_provider`(amap/tencent/osm)、`amap_key`、`tencent_map_key`、`geo_enabled`、`map_default_city` | `services/geo.js` 腾讯位置服务 Web API 与高德 Web 服务可切换，全败回落免费 IP API + 后台城市中心坐标；Key 仅服务端持有，前台零精确坐标 |
| 支付参数 | `pay_wechat_*`（`enabled/app_id/mch_id/api_v3_key/serial_no/private_key_path/public_key_id/public_key_path`）、`pay_alipay_*`（`enabled/app_id/private_key/pub_key/gateway`）、`pay_notify_secret`；兼容自定义网关 `provider_pay_*` | `services/payment.js` 参照 MShop 按渠道独立开关/必填参数与证书上传（0600 落盘 `DATA_DIR/certs`、配置存相对路径 `certs/...`、迁移自愈），密钥只写不回显；任一真实通道参数配齐即关闭演示免单，回调地址按动态域名推导 |
| 第三方登录 | `oauth_{wechat_mp,wechat_open,qq,alipay}_*`（各渠道 `enabled`、AppID 与 Secret/Key，支付宝另含私钥/公钥/网关） | `services/oauth.js` 配置驱动未配齐即隐藏；`oauth_accounts(provider,openid,unionid,user_id,nickname,avatar,created_at,updated_at)` 主键唯一绑定，绝不跨渠道串号；`state` 与 `oauth_bind` 凭证为 HMAC 无状态签名 10 分钟 TTL |
| 其它第三方 | `provider_{realname,ocr,education,pay,virtual_phone,content_audit,photo_ai}_*` | 服务商枚举、端点、密钥均在配置中心管理，`settings.providerStatus()` 输出缺参诊断；OCR 默认 `local` 走 tesseract.js 中文离线识别，其余未配置走本地审核引擎/人工复核/功能入口，绝不阻断主链路 |
| `geo_cities` | 后台可维护的城市/区划中心坐标（`code,name,province,lat,lng,py,level,sort,enabled`，GCJ-02，346 城一次性幂等种子），驱动城市选择、四级定位兜底与距离粗排；坐标转换见 `utils/geoCoord.js`，外部地理编码见 `services/geo.js` |

## 兼容保留表

`greetings`、`likes`、`conversations`、`messages`、`matchmaker_intros` 为老库兼容保留（启动幂等建表/补列），当前业务不再使用 C2C 直接打招呼、聊天与牵线，无活跃路由。

## 空间索引说明

GeoHash 编码用于轨迹交集；附近的人当前基于 SQLite 全表经纬度过滤 + Haversine 距离 + 画像加权（MVP 用户量级足够，毫秒级）。数据量上量后可平滑切换到 Redis GEO，接口不变。
