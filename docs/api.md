# 接口清单（`/api`）

鉴权：`Authorization: Bearer <token>`；`optionalAuth` 接口匿名放行不踢人；`GET /api/auth/invite-code` 匿名 200 空码，绝不能 401（分享兜底链路会触发）。`guestReadable` 接口在后台 `guest_mode_enabled=1`（默认）时匿名可读、关闭时返回 401 `LOGIN_REQUIRED`；其余需身份接口 401 均带 `code: LOGIN_REQUIRED`，前端弹底部登录引导而非强制跳转。`GET /api/meta` 返回 `guest_mode_enabled`。

业务角色仅 `seeker` / `matchmaker`；`is_admin` 为运维权限标志。除特别注明外，C 端资料接口均不含 `phone`、`wx_openid`、`id_no` 等联系/敏感字段。`GET /api/meta` 返回 `profile_options`（价值观/生活方式/择偶期待标准选项、出生年份与身高区间、职业岗位建议、常用兴趣标签、趣味问答灵感示例、照片类型与数量/体积上限），匿名可读。

## 认证 `/api/auth`
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /sms-code | 短信验证码（功能入口，未配置时 `available:false`） |
| POST | /register | 手机号注册，**必填 `agent_code`**（归属红娘码，自动转大写去空格），选填 `inviter_code`（相亲者分销开启时的邀请人码，写入独立 `distributor_id`），角色固定 `seeker` |
| POST | /login | 手机号密码 / 微信登录 |
| GET | /me | 账户资料（含 `role`、`is_admin`、`agent`、`agent_matchmaker_id`） |
| PUT | /profile | 账户昵称/头像（users 层，与婚恋资料分离） |
| GET | /invite-code | 邀请码（匿名放行） |
| GET | /matchmakers | 红娘公开列表（仅含 id/nickname/avatar/invite_code） |
| GET | /matchmaker-by-code?code= | 按红娘码实时查询归属红娘（匿名放行，未找到返回 404；仅回显昵称/头像/红娘码） |
| GET | /credentials/institutions | 合作培训机构列表（含编号前缀与官网查询入口，匿名可查） |
| GET | /credentials/mine | 我的结业编号核验记录 |
| GET | /credentials/lookup?code= | 实时查询结业编号是否有效（匿名放行，不暴露使用者身份） |
| POST | /credentials/verify | 核验并唯一核销结业编号（编号即凭证，自动获得红娘准入资格；一个编号只对应一个红娘） |
| POST | /become-matchmaker/cdk | 使用种子入驻费抵扣码抵付入驻费（须已核验结业编号且 `seed_cdk_enabled=1`，仅平台后台发放；可选 `inviter_code` 用于相亲者分销归因；返回 `403 SEED_CDK_DISABLED` 表示种子抵扣已停用） |
| POST | /become-matchmaker/pay | 创建红娘付费入驻订单（须结业编号核验通过，`order_type='matchmaker'`；入驻费为 0 时免付费直接开通） |
| GET | /distribution | 我的收益数据（邀请码、团队奖励层级配置、下级红娘、收益明细、可提现余额；相亲者在开关开启时可查看自身收益；C 端对应 `/earnings`） |
| POST | /signin | 每日签到积分 |
| GET | /point-logs | 积分流水 |
| GET | /oauth/channels | 已配齐的第三方登录渠道（匿名，仅 key/name/scene/label，不含凭据） |
| GET | /oauth/:provider/url?redirect= | 获取授权跳转 URL（`state` 为 HMAC 无状态签名 10 分钟 TTL，回调地址按动态域名推导；未配齐返回 400） |
| GET | /oauth/:provider/callback | OAuth 回调：验 state + code 换身份；已绑定则以 `#token=` 回跳，未绑定回 `/login?oauth_ticket=...` 引导绑定手机号与红娘码 |
| POST | /oauth/bind | 用一次性 `oauth_ticket` 将第三方身份唯一绑定到当前登录账号（同一第三方身份重复绑他人返回 409） |

## 资料 `/api/profile`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /options | 结构化资料选项字典（匿名可读，同 `/api/meta.profile_options`） |
| GET/PUT | /mine | 我的婚恋资料读写（含 `audit_logs`）；结构化选项 `values_tags`/`lifestyle_tags`/`partner_expect`（后台字典白名单）、趣味问答 `most_highlight`/`most_embarrassing`（≤300 字，走本地审核）、照片类型 `photo_types`（与 `photos` 下标对齐，近身/半身/全身/场景）；`photos` 仅接受 `/uploads/<safe-name>` 与 http(s) 白名单，新增或变更照片走 `sharp` 分辨率/格式/清晰度校验（取图失败只记原因不阻断） |
| GET | /blur | 签名模糊图代理（`u`+`sig`+`s`+`b`），支持站内 `/uploads/` 与 http(s) 来源，只输出服务端真模糊图，原图地址零下发 |
| GET | /:id | 他人资料（游客可读）：**未解锁/游客仅基础条件+认证勋章+模糊照片 `brief` + `locked:true`**；游客另返回 `guest:true`、`fusion:null`；解锁后白名单基础清晰资料（含照片类型与 C 端 `fusion` 等级/共同标签，无分数/明细），深度档案（结构化标签、趣味问答、婚恋与家庭）由 `deep_profile` 字段按累计礼物递进开放，永不含联系信息；同返 `gift_catalog`/`gift_progress`/`gift_eligible`/`can_request_date` |
| POST | /ocr | 认证材料 OCR 识别（`url`,`type`；第三方 OCR 优先，否则本地 tesseract.js 中文离线识别；实名返回 `fields{real_name,id_no,gender,birth_year,id_valid,side,hint}`，其它类型返回关键词与摘要；明文证件号仅接口返回用于当场面单回填，不落库） |
| POST | /verifications | 提交认证材料（`real_name`/`id_no`/`id_expiry`/`material_url`，缺项可由 OCR 结果辅助回填；本地审核优先，通过即授勋章并自动回填空缺出生年份与性别，已有值不覆盖；`id_expiry` 支持 `YYYY-MM-DD`/`长期`，实名有效期取与后台设定较早者；原地提交新材料审核通过即更新并保留 `renewed_from` 更新链；OCR 结果脱敏留痕在 `ocr` 字段） |
| GET | /verifications/mine | 我的认证记录（含 `expires_at`/`expiry_state`/`expired`/`days_left`/`grace_until`/`update_hint`） |
| GET | /verifications/expiry | 我的各类认证有效期状态（含提前提醒天数、宽限天数与更新提示） |
| GET | /visits | 谁看过我（VIP 权益） |
| GET | /unlocks | 我解锁过的资料 |
| POST/DELETE | /block/:id | 屏蔽/解除 |
| GET | /blocks | 屏蔽列表 |

## 上传 `/api/upload` 与静态 `/uploads`
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/upload` | 本地图片上传（需登录，`dataUrl` 为 JPG/PNG/WebP base64，按 `profile_photo_max_mb` 限体积；服务端 `sharp` 归一化压缩为 WebP 落 `DATA_DIR/uploads`，返回 `{url,width,height,size}`，`url` 形如 `/uploads/<timestamp>-<rand>.webp`） |
| GET | `/uploads/<name>` | 静态访问站内上传图，路径穿越防护，缺失返回 404 |

## 发现 `/api/discover`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /nearby | 附近的人（支持 `city`/`radius_km`/`gender` 等；登录 `seeker`：服务端自动定位原点=所选城市中心→公网 IP 定位→后台兜底城市中心，候选按城市中心计算分级模糊距离并按后台 `fusion_weight` 加权排序，未解锁仅摘要并附 C 端 `fusion` 等级；游客：按资料质量与认证排序的脱敏概览，`guest:true`、`fusion:null`；返回 `origin{city,source,quality}`、`radius_options`，零精确坐标与精确距离下发） |
| GET | /encounters | 近 7 天相遇轨迹交集（未解锁仅摘要，附 C 端 `fusion` 等级；游客返回空列表与登录提示） |

## 定位与城市 `/api/geo`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /meta | 公开定位元数据：兜底城市、服务商、半径档位与可用城市清单（零 Key、零精确坐标） |
| GET | /ip-locate | 匿名可读：仅有公网客户端 IP 时走高德/免费 IP API 竞速，否则回落兜底城市；只回 `city/province/source/quality` |
| GET | /reverse-geocode | 逆地理编码（高德优先、OSM 兜底），只回城市/省区县与来源 |
| GET | /geocode | 正地理编码（高德优先、OSM 兜底），只回城市与来源 |
| GET | /admin/geo/cities | 管理员：城市与区划列表（支持 `q` 搜索，含 GCJ-02 中心坐标与启停） |
| POST/PUT/DELETE | /admin/geo/cities[/:code] | 管理员：城市新增/编辑/启停/删除；当前兜底城市不可删 |
| GET | /admin/geo/test | 管理员：定位链路连通自检（不回显 Key，报告来源与耗时） |
| GET/PUT/POST | /admin/config[/:key] | 管理员：配置中心 GROUPS 参数读写（含对象存储 OSS、全部第三方服务商/端点/密钥，密钥类只写不回显，`******` 不覆盖旧值，改 OSS/短信/地图参数即时失效缓存） |
| GET | /admin/providers | 管理员：第三方服务状态与缺参诊断（`items` 含 `provider/mode/missing/ready/fallback`，`oss` 为对象存储状态；每项附 `config_tab`/`config_keys`/`config_prefix`/`missing_keys`，供后台状态与连通检测一键直通对应参数设置处并高亮待补字段） |
| POST | /admin/providers/probe/:key | 管理员：第三方连通检测（`oss`/`sms`/`map` 实际探测，其余按参数完整度诊断，绝不回显密钥） |
| GET | /admin/oss/status | 管理员：对象存储状态（provider/configured/synced/路径前缀/对象键示例/同步进度/缺参） |
| POST | /admin/oss/probe | 管理员：OSS 连通检测（写临时探针并删除，本地模式直接返回可用） |
| POST | /admin/oss/sync[/stop] | 管理员：存量本地图片幂等同步到 OSS（仅零失败才开启 OSS 优先）/停止同步 |

## 付费解锁、中意与约见 `/api/access`
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /unlock | 须有效订阅（未订阅或到期 403 `MEMBERSHIP_REQUIRED`），按次消耗礼遇值解锁查看一位相亲者资料（已解锁幂等不重复扣；礼遇值不足返回 `CREDIT_NOT_ENOUGH`） |
| POST | /interests | 表达中意（须先解锁或会员；记录双方红娘） |
| GET | /interests | 我的中意单 |
| POST | /interests/:id/decline | 婉拒中意 |
| GET | /arrangements | 我的面约见 |
| POST | /direct-dates | 发起直接约见申请（`to_user`,`note`）；须累计赠送礼物达约见资格档位（403 `DATE_LOCKED`），不再预扣赠礼；同意后由双方归属红娘协调面约见 |
| GET | /direct-dates | 我的约见申请（`box=incoming/outgoing`，附礼物目录与递进档位） |
| POST | /direct-dates/:id/respond | 被约方同意/拒绝（`decision=accepted/declined`）；同意进入 `locked` 锁约，拒绝或 48h 未回应自动关闭（礼物打赏已即时结算，不退还；存量预扣记录仍自动退还） |
| POST | /direct-dates/:id/complete | 约方确认约见完成，解除锁约（`completed`）；超时未确认自动视为完成，不重复结算礼物 |
| POST | /direct-dates/:id/dispute | 双方发起平台介入（`reason`）；锁约期与完成后 7 天窗口内可申诉，无预扣资金仅裁决约定，存量预扣记录支持退还 |
| POST | /direct-dates/:id/schedule | 锁约中双方调整时间地点，并据此重算完成确认时限 |
| GET | /direct-dates/:id/peer-profile | 仅被约方查看约方基础清晰资料（不扣礼遇值，无联系信息） |

## 礼物打赏与递进权益 `/api/gifts`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /catalog | 匿名可读：项目设计的礼物目录、累计递进权益档位、权益说明、开关与当前 `commission_rate`（礼物赠送抽佣比例） |
| GET | /progress/:to_user | 我对指定对象的累计赠送额、当前/下一档位与已解锁权益，以及赠送前置校验结果 |
| POST | /send | 赠送礼物（`to_user`,`gift_code`,`note`）；须有效订阅且已解锁查看对方资料，即时扣礼遇值、按 `gift_tip_commission_rate`（默认 0.1，后台可配）抽佣、净额入账对方且不可退；累计达档自动解锁深度档案/约见资格/红娘优先协调并通知双方 |
| GET | /history | 礼物打赏流水（`box=incoming/outgoing`） |
| GET | /received | 我收到的打赏汇总与送礼榜 |

## 红娘工作台 `/api/match`
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET/PUT | /workbench/crm | 红娘/管理员 | CRM 列表 `{items}` / 打标签与生命周期 |
| GET | /workbench/candidates | 红娘/管理员 | 系统初筛推荐候选；传 `for_user` 时按该会员与候选的融合度精确分降序返回，条目含 `fusion`（`score`/`level`/`details`） |
| GET | /workbench/fusion | 红娘/管理员 | 两位相亲者的精确融合度明细（`user_a`,`user_b` → `score`,`level`,`shared`,`details` 逐项得分与权重，`analysis` 含 `common_points`/`differences`/`dimensions` 五维共同与可沟通差异对照，双方完成同一性格测试主题时追加第六维「性格与相处」） |
| GET | /workbench/verifications | 红娘/管理员 | 待人工复核认证 |
| POST | /workbench/verifications/:id/review | 红娘/管理员 | 审核通过/驳回（授勋章） |
| GET | /workbench/audit-logs | 红娘/管理员 | 本地审核日志 |
| GET | /workbench/interests | 红娘/管理员 | 需组织约见的中意单 |
| GET/POST | /workbench/arrangements | 红娘/管理员 | 面约见列表 / 依中意创建约见（自动识别单/双红娘） |
| POST | /workbench/arrangements/:id/confirm | 红娘/管理员 | 接单确认（双红娘时双方确认后生效） |
| POST | /workbench/arrangements/:id/schedule | 红娘/管理员 | 排定时间地点 |
| POST | /workbench/arrangements/:id/finish | 红娘/管理员 | 记录面约反馈闭环 |
| GET/POST | /workbench/cdks | 红娘 | 已关闭：种子入驻费抵扣码仅由平台后台发放，返回 `403 SEED_CDK_ADMIN_ONLY` |
| GET | /workbench/distribution | 红娘/管理员 | 分销数据 |
| GET | /workbench/circle/:userId/profile | 红娘/管理员 | 仅自己相亲团成员的资料完整度、缺项清单与核心婚恋资料（归属隔离） |
| GET/POST | /workbench/invitees | 红娘/管理员 | 相亲团成员名单与注册进度（GET 支持 `stage`/`keyword` 筛选，返回各阶段统计与徽章步骤；C 端对应 `/circle`） |
| GET/POST | /workbench/withdrawals | 红娘/管理员 | 提现余额与记录 / 申请提现（事务内预占余额，账号脱敏展示） |
| GET | /rankings | 游客可读 | 红娘榜单（`city` 同城/全站、`limit`），按面约完成+互选+完成率加权综合分倒序；仅返回昵称/城市/等级/成功数/相亲团人数，零联系方式与收益 |
| GET | /rankings/me | 登录用户 | 我的红娘等级徽章与全站/同城名次（非红娘返回空） |
| GET | /rankings/:userId | 游客可读 | 指定红娘的公开等级徽章（仅安全字段） |
| POST | /virtual-phone | 登录用户 | 线下见面虚拟号码保护（功能入口） |
| GET/POST | /activities | 游客可读 / 红娘 | 线下活动列表（游客可读）/创建 |
| POST | /activities/:id/signup | 登录用户 | 报名活动 |

## 会员与订单 `/api/membership`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /plans | 套餐列表（种子配置） |
| GET | /mine | 我的会员状态与解锁/入驻定价 |
| GET | /orders | 我的订单 |
| POST | /orders | 创建会员订阅订单 |
| GET | /credits | 礼遇值余额、流水、充值档位与查看消耗 |
| POST | /orders/credits | 创建充值礼遇值订单（`pack_code`，`order_type='credit_recharge'`） |
| POST | /orders/view-unlock | 历史单次现金解锁订单（兼容保留，当前查看走礼遇值扣费） |
| POST | /orders/matchmaker | 红娘入驻订单 |
| POST | /orders/:id/pay | 支付确认（幂等激活并结算分佣；真实支付网关返回 `status='pending', payment_required=true`，不误报成功） |
| POST | /redeem-points | 积分兑换时长 |
| POST | /notify | 第三方支付网关异步回调入口：仅启用真实支付网关时开放，须带 `X-Pay-Timestamp`（±5 分钟）与 `X-Pay-Sign`（HMAC-SHA256(`order_id|trade_no|timestamp`, `pay_notify_secret` / `provider_pay_notify_secret` 或站点密钥)），验签后幂等激活 |

## 通知中心 `/api/notifications`（登录用户）
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | / | 通知列表（`unread=1` 仅未读），含 `unread_count` |
| GET | /unread-count | 未读数（角标唯一真相源） |
| POST | /read | 标为已读（`id`），返回最新未读数 |
| POST | /read-all | 全部已读 |

触达事件：礼物打赏收到/递进权益解锁、直接约见申请与红娘提示/锁约/完成/拒绝/超时关闭/排期更新/纠纷介入与裁决、收到中意、红娘约见确认/排期、认证审核结果、提现审核/打款、订单生效、性格测试新主题上线（`personality_new_theme`，仅提醒完成过旧主题的用户一次）；按 `(user_id,type,ref_id)` 幂等去重。

## 性格测试 `/api/personality`
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /themes | 游客可读 | 主题库、开关 `personality_enabled`、融合度权重 `personality_fusion_weight` 与当前上线主题（不含单题答案与用户结果） |
| GET | /active | 游客可读 | 当前上线主题与我的作答结果（仅自己） |
| GET | /mine | 登录用户 | 我已完成的所有主题测试与画像 |
| GET | /result/:themeId | 登录用户 | 我在指定主题的画像与轴分（单题答案仅本人可读） |
| POST | /submit | 登录用户 | 提交主题答案（`theme_id`,`answers`），须答全全部场景题，按双极坐标轴均值生成画像 |
| GET | /compare | 登录用户 | 与指定对象的性格对照（`user_id`,可选 `theme_id`）；仅在已解锁对方资料且双方完成同一主题时返回对照，绝不暴露单题答案 |

后台另有 `GET /admin/personality/themes`、`POST /admin/personality/activate`（同一时刻仅一个主题上线，切换时幂等提醒旧主题完成者）、`POST /admin/personality/notify`（对指定主题未完成用户一键补发提醒）。

## 动态 `/api/feed`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /?city=&scope= | 圈层广场：默认 `scope=local` 按当前城市（英文/拼音自动归一）过滤本地区动态，`scope=all` 看全站；`city` 为空时兼容老客户端返回全站；作者仅给脱敏简卡（昵称/头像/城市/勋章，零完整资料与照片） |
| GET | /mine | 我的动态 |
| POST | / | 发布动态（文本敏感词/联系方式 + 图片规格与图中文字 OCR 审核；待人工复核返回 `status='pending'`） |
| POST | /:id/like | 点赞 |
| POST | /:id/moderate | 内容风控（红娘/管理员） |

## 培训机构 `/api/org`（独立机构管理员令牌 `kind=institution`，与用户/后台令牌隔离）
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /login | 机构管理员手机号密码登录，返回独立令牌 |
| GET | /me | 机构信息与当前时段配额 |
| GET | /quota | 当前时段已发/上限/剩余 |
| GET | /certificates | 本机构结业编号列表（支持 `status`） |
| POST | /certificates | 按配额发放结业编号（`count` 1~50、`student_name`、`expires_at`） |
| POST | /certificates/:id/revoke | 撤销未使用的结业编号 |

## 后台 `/api/admin`（`is_admin`）
GET `/config`（GROUPS 分组运营参数 + 动态域名）、GET `/personality/themes`、POST `/personality/activate`、POST `/personality/notify`、PUT `/config/:key`、POST `/config/bulk`、GET `/verify-expiry`（到期名单，支持 `state`/`type`）、POST `/verify-expiry/remind`（幂等提醒）、GET `/providers`、GET `/payment/status`（微信 V3/支付宝通道与证书状态、体验模式、动态回调路径）、POST `/payment/probe`（配置自检，不回显密钥）、POST `/payment/cert/upload`（`type`/`content` Base64/`filename`，证书 0600 落盘 `certs/` 存相对路径）、GET `/oauth/status`（各渠道开关/就绪/缺失参数/动态回调路径）、GET `/cdks`、POST `/cdks`、GET `/credentials/institutions`、POST `/credentials/institutions`、PUT `/credentials/institutions/:id`、GET `/credentials/admins`、POST `/credentials/admins`、PUT `/credentials/admins/:id/status`、GET `/credentials/quotas`、GET `/credentials/certificates`（支持 `institution_id`/`status`）、GET `/rank`（榜单快照）、POST `/rank/recalc`（按当前权重与阈值立即重算榜单与等级）、GET `/audit-logs`、GET `/moments`、POST `/moments/:id/moderate`（动态内容复核放行/下架）、GET `/risk-logs`、GET `/audit/self-check`（只读账目守恒自检，不自动改账）、GET `/disputes`、POST `/disputes/:id/resolve`（平台裁决 `uphold`/`refund_full`/`refund_partial`）、GET `/platform-fees`（抽佣与手续费台账）、GET `/stats`、GET `/withdrawals`（提现申请，含完整收款账号）、POST `/withdrawals/:id/review`（审核通过/驳回，驳回释放预占）、POST `/withdrawals/:id/pay`（标记打款，幂等）、POST `/users/:id/role`（仅 `seeker`/`matchmaker` + `is_admin`）、POST `/users/:id/status`

## 后台自动更新 `/api/admin/update`（`is_admin`）
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /status | 当前版本、运行/磁盘 commit、`needsRestart`、更新配置与异步任务进度 |
| POST | /check | 异步启动版本检查（立即返回，轮询 `/status` 取进度） |
| POST | /apply | 异步执行更新：git fetch + stash + ff-only pull + 依赖/前端重建 + 失败回滚 + pm2 自动重启 |
| POST | /restart | 主动重启（需 pm2 托管，否则 400 提示手动重启） |
| PUT | /config | 修改 `repo`/`branch`/`autoCheck`/`autoApply`/`intervalHours`（校验仓库与分支格式，防路径穿越） |
