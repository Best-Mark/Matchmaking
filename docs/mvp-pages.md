# MVP 页面清单（WEB/H5 优先 + PC 桌面壳）

导航唯一真相源：`client/src/config/nav.js`，H5 抽屉与 PC 侧栏共用。设备判断：`client/src/utils/device.js`（min-width 1024 + pointer:fine）。

## 页面

| 路由 | 页面 | 层级 | 说明 |
|---|---|---|---|
| `/login` | Login.vue | 独立 | 手机号注册/登录，邀请码归因 |
| `/discover` | Discover.vue | 主 | 附近的人（距离/加权/筛选）、相遇轨迹 tab |
| `/profile/:id` | ProfileView.vue | 主 | 他人结构化资料：信息展示区只放信息，操作（打招呼/喜欢/屏蔽）收进底部 dock |
| `/me/profile` | ProfileEdit.vue | 我的 | 结构化资料编辑、认证材料提交、勋章、位置隐私 |
| `/chat` | Chat.vue | 主 | 会话列表 + 聊天窗口；未双向奔赴显示引导 |
| `/me` | Me.vue | 我的 | 个人中心入口（账户资料与婚恋资料分开） |
| `/me/account` | AccountProfile.vue | 我的 | 账户昵称/头像（users 层） |
| `/me/membership` | Membership.vue | 我的 | 会员分层、套餐下单、支付、积分兑换 |
| `/workbench` | Workbench.vue | 红娘 | 审核工作台、CRM、推荐候选、牵线 |
| `/admin` | Admin.vue | 管理员 | 配置、风控日志、统计、角色管理 |
| `/feed` | Feed.vue | 主 | 圈层广场 |

## 全局约定

- 信息展示区只放信息，操作按钮统一收进底部 dock，多步骤指引只在弹层
- 移动端下拉一律 `BottomSelect.vue` 底部弹窗，禁原生 `<select>`（Admin.vue 例外）
- 所有异步主流程成对防重入（`:loading` + `:disabled` + busy 守卫）
- 宽屏条件挂载 DesktopShell（左侧固定导航 + 顶栏 + 内容区），公开登录/管理后台不套壳
