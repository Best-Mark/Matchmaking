# 接口清单（`/api`）

鉴权：`Authorization: Bearer <token>`；`optionalAuth` 接口匿名放行不踢人；`GET /api/auth/invite-code` 匿名 200 空码，绝不能 401（分享兜底链路会触发）。

## 认证 `/api/auth`
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /register | 手机号注册（支持 invited_by 邀请归因） |
| POST | /login | 手机号密码 / 微信登录 |
| GET | /me | 账户资料 |
| PUT | /profile | 账户昵称/头像（与名片资料分离） |
| GET | /invite-code | 邀请码（匿名放行） |
| POST | /signin | 每日签到积分 |
| GET | /point-logs | 积分流水 |

## 资料 `/api/profile`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET/PUT | /mine | 我的婚恋资料读写 |
| GET | /:id | 他人资料（记录「谁看过我」、隐身不记） |
| POST | /location | 上报经纬度（虚拟定位风控） |
| POST | /verifications | 提交认证材料 |
| GET | /verifications/mine | 我的认证记录 |
| GET | /visits | 谁看过我（VIP 权益） |
| POST/DELETE | /block/:id | 屏蔽/解除 |
| GET | /blocks | 屏蔽列表 |
| GET | /greet-templates | 破冰语与礼物列表 |

## 发现 `/api/discover`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /nearby | 附近的人（radius_km、gender、年龄/学历筛选、分级模糊距离+加权） |
| GET | /encounters | 近 7 天相遇轨迹交集 |

## 互动 `/api/interaction`
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /greet | 打招呼/礼物（免费每日限额、VIP 无限、1 小时去重） |
| GET | /greetings | 收到的/发出的招呼 |
| POST | /greetings/:id/respond | 接受/拒绝（接受即互相关注+建会话） |
| POST | /like/:id | 喜欢/取消（双向奔赴解锁聊天） |
| GET | /conversations | 我的会话 |
| POST | /messages | 发消息（双向奔赴或 VIP） |
| GET | /messages/:convId | 拉取会话消息 |

## 红娘/匹配 `/api/match`
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /workbench/crm | 红娘/管理员 | CRM 列表 |
| PUT | /workbench/crm/:userId | 红娘/管理员 | 打标签/改生命周期 |
| GET | /workbench/candidates | 红娘/管理员 | 系统初筛推荐候选 |
| GET | /workbench/verifications | 红娘/管理员 | 待审核认证 |
| POST | /workbench/verifications/:id/review | 红娘/管理员 | 审核通过/驳回（授勋章） |
| GET/POST | /workbench/intros | 红娘/管理员 | 牵线发卡 |
| GET | /intros | 用户 | 我的牵线 |
| POST | /intros/:id/respond | 用户 | 同意/拒绝牵线（双方同意建三方群） |
| GET/POST | /activities | 公开/红娘 | 线下活动列表/创建 |
| POST | /activities/:id/signup | 用户 | 报名活动 |

## 会员 `/api/membership`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /plans | 套餐列表（种子配置） |
| GET | /mine | 我的会员状态 |
| GET | /orders | 我的订单 |
| POST | /orders | 下单 |
| POST | /orders/:id/pay | 支付确认（幂等激活，可替换第三方支付） |
| POST | /redeem-points | 积分兑换时长 |

## 动态 `/api/feed`
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | / | 圈层广场 |
| GET | /mine | 我的动态 |
| POST | / | 发布动态 |
| POST | /:id/like | 点赞 |
| POST | /:id/moderate | 内容风控（红娘/管理员） |

## 后台 `/api/admin`（仅 admin）
GET `/config`（GROUPS 分组运营参数 + 第三方服务状态）、PUT `/config/:key`、POST `/config/bulk`、GET `/providers`、GET `/risk-logs`、GET `/stats`、POST `/users/:id/role`、POST `/users/:id/status`

## 第三方服务功能入口
POST `/auth/sms-code` 短信验证码、POST `/match/virtual-phone` 虚拟号码、POST `/membership/notify` 支付回调；未配置服务商时返回 `available:false` 或走内置桩，不阻塞主流程。
