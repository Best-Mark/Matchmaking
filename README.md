# 同城缘 · 同城严肃婚恋相亲平台

WEB/H5 优先的严肃婚恋相亲平台，核心定位「同城严肃婚恋 + 特定圈层交友」，运营模式「平台自营红娘人工匹配为主 + C2C 自主互动为辅」。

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
- 管理员 `13800000000` / `admin123456`
- 红娘 `13900000000` / `matchmaker123`

## 目录

- `server/src/` — 自愈 db.js、动态域名 utils/origin.js、services/、routes/、app.js
- `client/src/` — H5 + PC 桌面壳、BottomSelect 底部弹窗、api 封装、MVP 页面
- `docs/` — roadmap.md（里程碑）、schema.md（表结构）、api.md（接口清单）、mvp-pages.md（页面清单）
- `server/test/smoke.js` — 隔离实例全链路冒烟

## 工程约定

1. 动态域名唯一真相源 `server/src/utils/origin.js`，禁止写死域名
2. 自愈健壮：启动幂等迁移、外部调用超时+try/catch、异步主流程成对防重入
3. 账户资料（users）与婚恋资料（profiles）严格分离
4. 移动端下拉一律底部弹窗 `BottomSelect.vue`，禁止原生 `<select>`（Admin.vue 例外）
5. 信息展示区只放信息，操作按钮收进底部 dock，指引只在弹层
6. 付费买效率与特权，不买匹配排序

## 配置中心与第三方服务

管理后台「配置中心」按服务端 `services/settings.js` 的 GROUPS schema 自动渲染，管理全部运营参数（套餐定价、打招呼限额与冷却、礼物与破冰语、积分规则、LBS 半径与虚拟定位阈值、相遇轨迹天数、内容数量限制等），保存即刻生效，服务端 `config` 表为唯一真相源。

第三方服务按「功能先落地 + 可插拔配置 + 兜底不阻塞」原则：实名/活体、学历核验、支付、短信、虚拟号码、自动内容风控均已有功能入口与接口；未配置时自动走人工复核/内置桩（如模拟支付、手机号密码登录），后台「第三方服务」页签可查看各服务接入状态；确定服务商后在「配置中心 → 第三方服务接入」填服务地址、启用开关即可切换，敏感密钥只写不回显。也可用环境变量 `PROVIDER_<KEY>_ENABLED/URL` 兜底注入。
