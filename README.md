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

## 商业化

基础免费 + VIP/SVIP 分层订阅；体验卡/月/季/年套餐存于 `config.plans`，后台可改；支付当前为内置桩，配置 `PAY_PROVIDER_URL` 即可接真实支付；实名核验配置 `VERIFY_PROVIDER_URL` 即可接第三方，未配置走红娘人工复核。
