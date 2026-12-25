# 同城缘 · 同城严肃婚恋相亲平台

WEB/H5 优先的严肃婚恋相亲平台，核心定位「同城严肃婚恋 + 特定圈层交友」，运营模式「红娘组织面约见为主」。

**业务角色只有红娘（`matchmaker`）与相亲者（`seeker`）**；`is_admin` 是平台运维权限标志，不是业务角色。相亲者注册必须归属红娘；红娘需付费或 CDK 兑换入驻并拥有分销能力；相亲者通过充值获得权益值（订阅会员也会赠送权益值），查看对方完整资料按次消耗权益值，但**不含任何联系信息**；表达中意后由红娘组织双方面约见，可能涉及双方各自的红娘（单/双红娘协作确认）。审核尽可能本地自动完成。

技术路线：**Vue3 + Vite（H5 自适应 + PC 桌面壳） / Node + Express + SQLite（Node 内置 `node:sqlite`，零原生编译）**。

## 启动

```bash
# 安装依赖
npm --prefix server install
npm --prefix client install

# 构建前端（服务端会 serve client/dist）
npm run build

# 启动服务（默认 3000 端口）
npm start
# 或开发模式分别起前后端
npm run dev:server
npm run dev:client
```

演示账号：
- 平台管理员 `13800000000` / `admin123456`（红娘角色 + 运维权限，邀请码 `MM-ADMIN-001`）
- 红娘林老师 `13900000000` / `matchmaker123`（邀请码 `MM-AGENT-001`）
- 红娘陈老师 `13900000001` / `matchmaker123`（邀请码 `MM-AGENT-002`）

新相亲者注册时选择上述任一红娘邀请码即可归属。

## 目录

- `server/src/` — 自愈 db.js、动态域名 utils/origin.js、services/、routes/、app.js
- `client/src/` — H5 + PC 桌面壳、BottomSelect 底部弹窗、api 封装、页面
- `docs/` — roadmap.md（里程碑）、schema.md（表结构）、api.md（接口清单）、mvp-pages.md（页面清单）
- `server/test/smoke.js` — 隔离实例全链路冒烟（临时 `DATA_DIR`，覆盖 16 项核心闭环，含权益值充值/扣费）

## 工程约定

1. 动态域名唯一真相源 `server/src/utils/origin.js`，禁止写死域名
2. 自愈健壮：启动幂等迁移、外部调用超时+try/catch、异步主流程成对防重入、可重入事务
3. 账户资料（users）与婚恋资料（profiles）严格分离；C 端资料白名单脱敏，绝不返回联系信息
4. 邀请归因零丢失：归属红娘首次绑定后不可覆盖；已有归属不因 CDK 兑换或升级被改写
5. 移动端下拉一律底部弹窗 `BottomSelect.vue`，禁止原生 `<select>`（Admin.vue 例外）
6. 信息展示区只放信息，操作按钮收进底部 dock，指引只在弹层
7. 先 H5 后 APP；改动完成自动 git commit + push

## 配置中心与第三方服务

管理后台「配置中心」按服务端 `services/settings.js` 的 GROUPS schema 自动渲染，管理全部运营参数（会员套餐、权益值充值档位、查看资料消耗权益值、订阅赠送权益值、红娘入驻费、相亲者/下级红娘分佣比例、最低提现额、CDK 前缀、本地审核规则与敏感词表、积分规则、LBS 半径与虚拟定位阈值、相遇轨迹天数、内容数量限制等），保存即刻生效，服务端 `config` 表为唯一真相源。

审核以 `services/local-audit.js` 为主：身份证 GB11643 校验位、出生日期/年龄/性别一致性、资料完整性、联系方式外泄、敏感词均可本地自动判定，全量写 `local_audit_logs`；明文身份证不落库（仅存掩码）。

第三方服务按「功能先落地 + 可插拔配置 + 兜底不阻塞」原则：实名/活体、学历核验、支付、短信、虚拟号码、自动内容风控均已有功能入口与接口；未配置时自动走本地审核/人工复核/内置桩（如模拟支付、手机号密码登录），后台「第三方服务」页签可查看接入状态；确定服务商后在「配置中心 → 第三方服务接入」填服务地址、启用开关即可切换，敏感密钥只写不回显。也可用环境变量 `PROVIDER_<KEY>_ENABLED/URL` 兜底注入。
