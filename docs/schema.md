# 数据库表结构（SQLite · `server/src/db.js` 为唯一真相源）

启动即幂等自愈：`CREATE TABLE IF NOT EXISTS` + `addColumnIfMissing` + `INSERT OR IGNORE` 种子配置。数据目录由 `DATA_DIR` 控制，测试用临时目录隔离。

## 账户层（users）与资料层（profiles）严格分离

| 表 | 关键字段 | 说明 |
|---|---|---|
| `users` | id, phone, password_hash, wx_openid, wx_unionid, wx_nickname, wx_avatar, role, status, nickname, avatar, vip_level, vip_expires_at, points, invite_code, invited_by, created_at | 账户/登录/会员/积分/角色。role: user/matchmaker/admin |
| `profiles` | user_id, gender, birth_year, height, weight, city, district, lat, lng, education, occupation, occupation_type, income, marital, house, car, about, marriage_view, family_bg, future_plan, tags, photos, visible_nearby, privacy_zones, invisible, completeness | 婚恋资料与 LBS 隐私设置，与账户资料互不混用 |

## 认证与信任

| 表 | 说明 |
|---|---|
| `verifications` | type(realname/education/occupation/asset/house/car)、status(pending/approved/rejected)、material_url、provider、review_note、reviewer_id |
| `badges` | 审核通过后授予的勋章（user_id, type） |
| `risk_logs` | 虚拟定位等风控拦截记录 |

## LBS

| 表 | 说明 |
|---|---|
| `tracks` | (user_id, day, geohash) 近 7 天生活轨迹网格，用于「相遇轨迹」交集计算 |

## C2C 互动

| 表 | 说明 |
|---|---|
| `greetings` | 打招呼/礼物、status(pending/accepted/declined)、去重窗口 |
| `likes` | 喜欢关系，双向存在即「双向奔赴」解锁聊天 |
| `conversations` / `messages` | 会话与消息，read_at |

## 社区与运营

| 表 | 说明 |
|---|---|
| `moments` / `moment_likes` | 圈层广场动态与点赞，status(published/hidden) 供风控 |
| `crm_profiles` | 红娘内部标签、生命周期 stage(registered→active→paid→matched→met→deal/lost)、备注 |
| `matchmaker_intros` | 牵线记录、双方接受状态、三方群号 |
| `activities` / `activity_signups` | 线下相亲局与报名 |
| `orders` | 会员订阅订单，status(pending/paid)，幂等激活 |
| `point_logs` / `visit_logs` / `blocks` | 积分流水、谁看过我、双向屏蔽 |
| `config` | 种子配置（套餐、限额、积分规则），后台可改 |

## 空间索引说明

GeoHash 编码用于轨迹交集；附近的人当前基于 SQLite 全表经纬度过滤 + Haversine 距离 + 画像加权（MVP 用户量级足够，毫秒级）。数据量上量后可平滑切换到 Redis GEO，接口不变。
