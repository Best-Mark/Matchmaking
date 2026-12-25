# 页面清单（WEB/H5 优先 + PC 桌面壳）

导航唯一真相源：`client/src/config/nav.js`，H5 抽屉与 PC 侧栏共用。设备判断：`client/src/utils/device.js`（min-width 1024 + pointer:fine）。

## 页面

| 路由 | 页面 | 层级 | 说明 |
|---|---|---|---|
| `/login` | Login.vue | 独立 | 手机号注册/登录；注册时 `BottomSelect` 选择归属红娘 |
| `/discover` | Discover.vue | 主 | 附近的人（未解锁仅摘要）、相遇轨迹 tab |
| `/profile/:id` | ProfileView.vue | 主 | 未订阅显示基础条件、认证勋章与服务端模糊照片（点击照片弹引导层），dock 引导开通会员；已订阅按权益值余额引导充值或「消耗 X 权益值查看」；解锁后显示白名单完整资料 + dock「表达中意」；对方设了赠礼门槛时 dock 另有「赠礼约见」底部弹层选档；绝不展示联系信息 |
| `/me/profile` | ProfileEdit.vue | 我的 | 结构化资料编辑、认证材料提交、勋章、本地审核日志、位置隐私 |
| `/arrangements` | Arrangements.vue | 主 | 我的中意、面约见、赠礼约见（三档门槛、同意并锁约、约方确认完成、超时视为完成、平台介入申诉、拒绝/超时退款）、已解锁资料 |
| `/notifications` | Notifications.vue | 主 | 全局通知中心（H5 右上铃铛 + PC 顶栏铃铛带未读角标，仅数量 > 0 显示；点击已读并跳转对应页面，支持全部已读） |
| `/feed` | Feed.vue | 主 | 圈层广场（本地审核拦截联系方式与敏感词） |
| `/me` | Me.vue | 我的 | 个人中心（账户资料与婚恋资料分开、角色与归属红娘、红娘/分销/后台入口） |
| `/me/account` | AccountProfile.vue | 我的 | 账户昵称/头像（users 层） |
| `/me/membership` | Membership.vue | 我的 | 会员分层、套餐下单、订阅赠送权益值、支付、积分兑换 |
| `/me/credits` | Credits.vue | 我的 | 权益值余额、充值档位下单、权益值明细、查看消耗说明 |
| `/me/become-matchmaker` | BecomeMatchmaker.vue | 我的 | CDK 兑换 / 付费入驻成为红娘 |
| `/distribution` | Distribution.vue | 红娘 | 邀请码、名下相亲者、下级红娘、佣金明细（抽佣后净额）、佣金提现（余额/手续费规则/收款方式/申请/实到与手续费记录）、CDK 生成、推广链接 |
| `/workbench` | Workbench.vue | 红娘 | 中意单、面约见（确认/排期/反馈）、邀请名单（注册/资料/实名/付费/中意/约见进度跟踪与筛选）、人工复核、CRM、候选、CDK、本地审核日志、活动 |
| `/admin` | Admin.vue | 管理员 | 配置中心（含抽佣与手续费）、第三方服务状态、CDK 管理、提现审核（通过/驳回/打款，含手续费与实到）、纠纷仲裁（维持/全额退/部分退）、抽佣与手续费台账、本地审核日志、风控日志与只读账目守恒自检、统计、角色管理 |

## 全局约定

- 信息展示区只放信息，操作按钮统一收进底部 dock，多步骤指引只在弹层
- 移动端下拉一律 `BottomSelect.vue` 底部弹窗，禁原生 `<select>`（Admin.vue 例外）
- 所有异步主流程成对防重入（处理中文案 + `:disabled` + busy 守卫），写失败必提示
- 表单弹层只认按钮关闭，禁止点遮罩关闭
- 宽屏条件挂载 DesktopShell（左侧固定导航 + 顶栏 + 内容区），登录/管理后台不套壳
