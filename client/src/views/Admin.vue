<template>
  <div class="page" style="max-width:1180px">
    <div class="row-between" style="flex-wrap:wrap;gap:8px">
      <h2 class="title">管理后台</h2>
      <button class="btn btn-sm btn-ghost admin-menu-btn" @click="menuOpen = !menuOpen">{{ menuOpen ? '收起菜单 ✕' : '☰ 后台菜单' }}</button>
    </div>
    <div class="muted" style="margin-bottom:12px">当前动态域名：{{ origin || '—' }} · 各项参数在对应功能页内直接管理，保存即刻生效</div>

    <div class="admin-layout">
      <aside class="admin-side" :class="{ open: menuOpen }">
        <div v-for="g in navGroups" :key="g.label" class="admin-nav-group">
          <button type="button" class="admin-nav-title" @click="toggleGroup(g.label)">
            <span>{{ g.label }}</span><span class="muted">{{ collapsed[g.label] ? '＋' : '−' }}</span>
          </button>
          <template v-if="!collapsed[g.label]">
            <button v-for="it in g.items" :key="it.k" type="button" class="admin-nav-item"
              :class="{ active: tab === it.k }" @click="switchTab(it.k)">{{ it.label }}</button>
          </template>
        </div>
      </aside>
      <div class="admin-main">
    <template v-if="tab === 'stats'">
      <div class="card dash-head">
        <div class="row-between" style="flex-wrap:wrap;gap:10px">
          <div>
            <h3 class="title" style="font-size:18px;margin:0">运营看板</h3>
            <div class="muted" style="margin-top:4px">30 秒自动更新 · 上次刷新 {{ statsUpdated || '—' }}</div>
          </div>
          <div class="row" style="gap:8px">
            <label class="muted row" style="gap:5px;font-size:12px;cursor:pointer"><input type="checkbox" v-model="autoRefresh" />自动刷新</label>
            <button class="btn btn-sm btn-ghost" :disabled="statsBusy" @click="loadStats()">{{ statsBusy ? '刷新中…' : '立即刷新' }}</button>
          </div>
        </div>
        <div v-if="stats.todos && stats.todos.length" class="dash-todos">
          <button v-for="t in stats.todos" :key="t.key" class="dash-todo" @click="switchTab(t.tab)">
            <span>待处理 · {{ t.label }}</span><strong>{{ t.count }}</strong><span class="muted">去处理 ›</span>
          </button>
        </div>
        <div v-else class="muted" style="margin-top:10px">✓ 当前没有待处理的认证、提现或纠纷</div>
      </div>
      <div class="dash-kpis">
        <button v-for="k in kpiCards" :key="k.key" class="dash-kpi" @click="k.tab && switchTab(k.tab)">
          <div class="row" style="gap:8px"><span class="dash-kpi-icon">{{ k.icon }}</span><span class="muted" style="font-size:12px">{{ k.label }}</span></div>
          <strong class="dash-kpi-num">{{ k.value }}</strong>
          <div class="muted" style="font-size:12px">{{ k.hint }}</div>
        </button>
      </div>
      <div class="card dash-trend">
        <div class="row-between"><h3 class="title" style="font-size:16px;margin:0">近 7 日趋势</h3><span class="muted" style="font-size:12px">新增用户 · 新增正式订阅者</span></div>
        <div class="dash-chart">
          <div v-for="d in (stats.trend || [])" :key="d.date" class="dash-col"
            :title="d.date + '：新增 ' + d.users + ' 人 · 新增订阅者 ' + d.new_subscribers + ' 人 · 实收 ¥' + ((d.paid_cents || 0) / 100).toFixed(2)">
            <div class="dash-bars">
              <i class="dash-bar-users" :style="{ height: barHeight(d.users, 'users') }"></i>
              <i class="dash-bar-orders" :style="{ height: barHeight(d.new_subscribers, 'new_subscribers') }"></i>
            </div>
            <span class="muted" style="font-size:11px">{{ d.day }}</span>
          </div>
        </div>
        <div class="row" style="gap:14px;font-size:12px;margin-top:8px">
          <span class="muted row" style="gap:5px"><i class="dash-legend dash-bar-users"></i>新增用户</span>
          <span class="muted row" style="gap:5px"><i class="dash-legend dash-bar-orders"></i>新增正式订阅者</span>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">角色与账号状态</h3>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.trim="targetId" class="input" placeholder="用户 ID" style="flex:1;min-width:160px" />
          <select v-model="role" class="input" style="width:130px"><option value="seeker">相亲者</option><option value="matchmaker">红娘</option></select>
          <label class="muted row" style="gap:4px"><input type="checkbox" v-model="isAdmin" />平台运维权限</label>
          <button class="btn btn-sm" :disabled="busy" @click="setRole">设角色</button>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('disabled')">禁用</button>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="setStatus('active')">解禁</button>
        </div>
      </div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px;margin:0">账目守恒自检</h3><button class="btn btn-sm" :disabled="busy" @click="runSelfCheck">{{ busy ? '检查中…' : '立即自检' }}</button></div>
        <div class="muted" style="margin-top:6px">只读校验礼遇值余额与流水、礼物打赏与结算抽佣台账、约见退款标记；发现异常只记录告警，绝不自动改账。</div>
        <div v-if="selfCheck" :style="selfCheck.ok ? 'color:#2e7d32;font-weight:500;margin-top:8px' : 'color:var(--t-accent);font-weight:500;margin-top:8px'">
          {{ selfCheck.ok ? ('账目一致（已核对 ' + selfCheck.users_checked + ' 位用户）') : ('发现 ' + selfCheck.issues.length + ' 项异常，详见风控日志') }}
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">风控日志</h3>
        <div v-if="!risks.length" class="muted">暂无风控记录</div>
        <div v-for="r in risks" :key="r.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ r.kind }} · {{ r.user_id || '匿名' }} · {{ r.detail }} · {{ r.created_at.slice(0, 19).replace('T', ' ') }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'providers'">
      <div class="muted" style="margin-bottom:12px">全部第三方服务商、端点与密钥在本页下方参数化管理；未配置或外部异常时自动走内置实现/人工复核，主链路不受影响。密钥只写不回显。</div>
      <div class="card">
        <div v-for="p in providers" :key="p.key" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ p.group }} · {{ p.label }}</strong><span class="tag" :class="p.mode === 'external' ? '' : 'tag-gray'">{{ p.mode_label }}</span></div>
          <div class="muted" style="margin-top:4px">{{ p.provider ? ('服务商：' + (p.provider_label || p.provider) + ' · ') : '' }}{{ p.mode === 'external' ? ('服务地址：' + p.url) : ('当前兜底：' + p.fallback) }}</div>
          <div v-if="(p.missing || []).length" class="muted provider-jump" style="color:var(--t-accent);margin-top:4px" @click="openProviderConfig(p)">待补参数：{{ p.missing.join('、') }} ›</div>
          <div class="row" style="margin-top:6px;flex-wrap:wrap;align-items:center">
            <button v-if="probeKeys.includes(p.key)" class="btn btn-sm btn-ghost" :disabled="probeBusy" @click="probeProvider(p.key)">{{ probeBusy ? '检测中…' : '连通检测' }}</button>
            <button v-if="p.config_tab" class="btn btn-sm btn-ghost" @click="openProviderConfig(p)">参数设置 ›</button>
            <span v-if="probeResults[p.key]" class="muted" style="margin-left:8px">{{ probeResults[p.key] }}</span>
            <button v-if="p.config_tab && probeResults[p.key] && probeResults[p.key].startsWith('✗')" class="btn btn-sm btn-ghost" @click="openProviderConfig(p)">去补全参数 ›</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'oss'">
      <div class="muted" style="margin-bottom:12px">图片默认存本地 DATA_DIR/uploads；切换阿里云 OSS / 腾讯云 COS 后，新图先落本地再同步云端，/uploads 自动优先 302 到 OSS/CDN，云端异常即回落本地。存储参数在本页下方管理，密钥只写不回显。</div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">存储状态</h3><span class="tag" :class="ossInfo.configured ? '' : 'tag-gray'">{{ ossModeLabel }}</span></div>
        <div class="muted" style="margin-top:8px;line-height:1.8">
          存储方式：{{ ossProviderLabel }} · 地域：{{ ossInfo.region || '—' }} · Bucket：{{ ossInfo.bucket || '—' }}<br />
          CDN 域名：{{ ossInfo.custom_domain || '默认云端地址' }} · 路径前缀：{{ ossInfo.path_prefix || '（根目录）' }} · 单图上限：{{ ossInfo.max_mb || 8 }}MB<br />
          对象键示例：{{ ossInfo.object_key_example || '—' }} · 存量同步：{{ ossInfo.synced ? '已开启 OSS 优先' : '未开启（本地直出）' }}
        </div>
        <div v-if="(ossInfo.diagnostics && ossInfo.diagnostics.missing || []).length" class="muted" style="color:var(--t-accent);margin-top:8px">待补参数：{{ ossInfo.diagnostics.missing.join('、') }}</div>
        <div class="row" style="flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-sm" :disabled="ossBusy" @click="ossProbe">{{ ossBusy ? '处理中…' : '测试连接' }}</button>
          <button class="btn btn-sm btn-ghost" :disabled="ossBusy || !ossInfo.configured" @click="ossSync">同步存量图片</button>
        </div>
        <div v-if="ossProbeResult" class="muted" style="margin-top:8px">{{ ossProbeResult.ok ? '连接正常' : '连接不可用' }} · {{ ossProbeResult.message || ossProbeResult.error || '' }}<span v-if="ossProbeResult.elapsed_ms"> · {{ ossProbeResult.elapsed_ms }}ms</span></div>
        <div v-if="ossInfo.migration && (ossInfo.migration.running || ossInfo.migration.total)" class="muted" style="margin-top:8px">
          同步进度：{{ ossInfo.migration.done || 0 }}/{{ ossInfo.migration.total || 0 }} · 失败 {{ ossInfo.migration.failed || 0 }} · 跳过 {{ ossInfo.migration.skipped || 0 }}<span v-if="ossInfo.migration.lastError"> · {{ ossInfo.migration.lastError }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'payment'">
      <div class="muted" style="margin-bottom:12px">支付参数参照 MShop 范式按渠道独立配置；证书上传后仅服务端 0600 落盘、配置存相对路径；回调地址按当前动态域名推导。任真实通道参数配齐即关闭演示免单。参数在本页下方管理，密钥只写不回显。</div>
      <div class="card">
        <div class="row-between" style="flex-wrap:wrap;gap:8px">
          <h3 class="title" style="font-size:16px;margin:0">支付通道状态</h3>
          <div class="row" style="gap:8px">
            <span class="tag" :class="payInfo.experience_mode ? 'tag-gray' : ''">{{ payInfo.experience_mode ? '演示支付桩（真实通道未配置）' : '真实支付参数已配置 · 演示免单已关闭' }}</span>
            <button class="btn btn-sm btn-ghost" :disabled="payBusy" @click="probePay">{{ payBusy ? '检测中…' : '配置自检' }}</button>
          </div>
        </div>
        <div class="muted" style="margin:8px 0;line-height:1.8">
          异步回调地址：{{ (origin || '') + (payInfo.notify_path || '/api/membership/notify') }}<br />
          可用支付渠道：{{ payInfo.available_methods && payInfo.available_methods.length ? payInfo.available_methods.join('、') : '暂无已启用渠道' }}
        </div>
        <div v-for="c in (payInfo.channels || [])" :key="c.key" class="row-between muted" style="padding:7px 0;border-top:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ c.label }}</strong> · {{ c.enabled ? (c.ready ? '已启用' : '待补参数/文件') : '未启用' }}</span>
          <span v-if="(c.missing || []).length" style="color:var(--t-accent)">待补：{{ c.missing.join('、') }}</span>
          <span v-else>✓ 参数齐备</span>
        </div>
        <div v-if="payProbe" class="muted" style="margin-top:10px">
          <div v-for="(ck, i) in (payProbe.checks || [])" :key="i">{{ ck.ok ? '✓ ' : '· ' }}{{ ck.name }}：{{ ck.detail }}</div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">微信支付证书上传</h3>
        <div class="muted" style="margin-bottom:8px">证书仅落盘到服务端 DATA_DIR/certs 目录（0600），后台不回显私钥内容；更换域名或迁移部署目录时相对路径自动生效。</div>
        <div v-for="cert in (payInfo.certs || [])" :key="cert.type" class="row-between muted" style="padding:8px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ cert.label }}</strong> · {{ cert.path }} · {{ cert.exists ? (cert.size + ' bytes · ' + cert.updated_at) : '未上传' }}</span>
          <label class="btn btn-sm btn-ghost" style="cursor:pointer">
            {{ cert.exists ? '重新上传' : '上传证书' }}
            <input type="file" accept=".pem,.key,.crt,.cer,.txt" style="display:none" @change="uploadCert(cert.type, $event)" />
          </label>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'personality'">
      <ConfigFields :group="groups.personality" @saved="loadAll" />
      <div class="card" style="margin-top:12px">
        <div class="row-between" style="flex-wrap:wrap;gap:8px">
          <h3 class="title" style="font-size:16px;margin:0">题库主题与轮换上线</h3>
          <button class="btn btn-sm btn-ghost" :disabled="persBusy" @click="loadPersonality">刷新</button>
        </div>
        <div class="muted" style="margin:6px 0 10px">同一时刻仅一个主题上线；切换到新主题时自动给已完成过旧主题的用户一条轻提醒（不重复打扰已完成新主题者）。性格测试仅作相处参考，不做心理评估或匹配承诺。</div>
        <div v-for="t in personalityThemes" :key="t.id" class="row-between muted" style="padding:10px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap;gap:8px">
          <div>
            <strong style="color:var(--t-text)">{{ t.title }}</strong>
            <span class="tag" :class="t.active ? '' : 'tag-gray'" style="margin-left:6px">{{ t.active ? '当前上线' : '轮换题库' }}</span>
            <div class="muted" style="margin-top:3px">{{ t.subtitle }} · {{ t.question_count }} 题 · {{ t.completion_count }} 人完成 · 维度：{{ (t.axes || []).map(a => a.label).join('、') }}</div>
          </div>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm" :class="t.active ? 'btn-ghost' : ''" :disabled="persBusy || t.active" @click="activatePersonality(t.id)">{{ t.active ? '已上线' : '轮换上线并提醒' }}</button>
            <button v-if="t.active" class="btn btn-sm btn-ghost" :disabled="persBusy" @click="notifyPersonality(t.id)">再次提醒</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'oauth'">
      <div class="muted" style="margin-bottom:12px">第三方登录按渠道独立配置，未配齐的渠道不会出现在登录页；公众号网页授权可复用微信支付 AppID。回调地址按当前动态域名推导；首次授权须绑定本站手机号与红娘码。</div>
      <div class="card">
        <div class="row-between" style="flex-wrap:wrap;gap:8px">
          <h3 class="title" style="font-size:16px;margin:0">登录渠道状态</h3>
          <button class="btn btn-sm btn-ghost" :disabled="oauthBusy" @click="loadOauth">刷新</button>
        </div>
        <div v-for="c in oauthChannels" :key="c.key" class="row-between muted" style="padding:9px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ c.name }} · {{ c.label }}</strong> · {{ c.scene === 'wechat' ? '微信内' : (c.scene === 'browser' ? '浏览器' : '通用') }}<br />
            回调：{{ (origin || '') + c.callback_path }}</span>
          <span :class="c.ready ? '' : 'tag-gray'" class="tag">{{ c.ready ? '已启用' : (c.enabled ? '待补：' + c.missing.join('、') : '未启用') }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'matchmaker'">
      <div class="card">
        <h3 class="title" style="font-size:16px">结业编号时段配额</h3>
        <div class="muted" style="margin-bottom:8px">发放时段与上限在「会员与商业化 → 红娘入驻与分销」中配置；编号由机构在其独立入口发放，编号即红娘准入凭证、唯一不可复用。</div>
        <div v-for="q in certQuotas" :key="q.institution_id" class="row-between muted" style="padding:8px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ q.institution_name }}</strong> · {{ q.period_label }} {{ q.start }} ~ {{ q.end }}</span>
          <span>已发 {{ q.issued }} / 上限 {{ q.limit }} · 剩余 {{ q.remaining }}</span>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">合作培训机构与机构管理员</h3>
        <div class="muted" style="margin-bottom:8px">机构管理员登录独立入口 `/org/login` 发放与撤销本机构结业编号；平台不代填编号。</div>
        <div v-for="i in institutions" :key="i.id" class="row-between muted" style="padding:7px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ i.name }}</strong> · 编号前缀 {{ i.prefix }}
            <a v-if="i.website" :href="i.website" target="_blank" rel="noopener" style="margin-left:6px">官网 ›</a></span>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="toggleInstitution(i)">{{ i.enabled ? '停用' : '启用' }}</button>
        </div>
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
          <input v-model.trim="instForm.name" class="input" placeholder="机构名称" style="flex:1;min-width:150px" />
          <input v-model.trim="instForm.prefix" class="input" placeholder="编号前缀（必填）" style="width:130px" />
          <input v-model.trim="instForm.website" class="input" placeholder="官网查询地址（选填）" style="flex:1;min-width:160px" />
          <button class="btn btn-sm" :disabled="busy" @click="addInstitution">添加机构</button>
        </div>
        <div v-for="a in orgAdmins" :key="a.id" class="row-between muted" style="padding:8px 0;border-top:1px solid var(--t-line);margin-top:8px;flex-wrap:wrap">
          <span>{{ a.institution_name }} · {{ a.name || '管理员' }}（{{ a.phone }}） · {{ a.status === 'active' ? '启用' : '停用' }}</span>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="toggleOrgAdmin(a)">{{ a.status === 'active' ? '停用账号' : '启用账号' }}</button>
        </div>
        <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
          <select v-model="orgForm.institution_id" class="input" style="width:180px">
            <option value="">选择机构</option>
            <option v-for="i in institutions" :key="i.id" :value="i.id">{{ i.name }}</option>
          </select>
          <input v-model.trim="orgForm.name" class="input" placeholder="管理员姓名" style="width:120px" />
          <input v-model.trim="orgForm.phone" class="input" placeholder="机构管理员手机号" style="flex:1;min-width:150px" />
          <input v-model.trim="orgForm.password" type="password" class="input" placeholder="初始密码（至少6位）" style="flex:1;min-width:150px" />
          <button class="btn btn-sm" :disabled="busy" @click="addOrgAdmin">创建机构账号</button>
        </div>
      </div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px;margin:0">结业编号发放记录</h3>
          <select v-model="certStatus" class="input" style="width:130px" @change="loadCerts">
            <option value="">全部</option><option value="unused">未使用</option>
            <option value="used">已核销</option><option value="revoked">已撤销</option>
          </select>
        </div>
        <div v-if="!certs.length" class="muted" style="margin-top:8px">暂无结业编号</div>
        <div v-for="c in certs" :key="c.id" class="muted" style="padding:7px 0;border-bottom:1px solid var(--t-line)">
          <strong style="color:var(--t-text)">{{ c.code }}</strong> · {{ c.institution_name }} · {{ certStatusLabel(c.status) }}
          · {{ c.student_name || '未填学员' }} · 发放 {{ (c.issued_at || '').slice(0, 10) }}
          <span v-if="c.used_by_nickname"> · 核销给 {{ c.used_by_nickname }}</span>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">种子红娘入驻费抵扣码（CDK）</h3>
        <div class="muted" style="margin-bottom:8px">仅由平台后台发放，用于前期种子红娘抵付入驻费，不替代机构结业编号的准入资格；启用开关在本页下方参数组，种子期结束可关闭。</div>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.number="cdkCount" class="input" type="number" min="1" max="100" style="width:90px" />
          <input v-model.trim="cdkBatch" class="input" placeholder="批次备注" style="flex:1;min-width:160px" />
          <button class="btn btn-sm" :disabled="busy" @click="issueCdk">生成抵扣码</button>
        </div>
        <div v-if="newCodes.length" style="margin-top:10px"><div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div></div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">抵扣码发放记录</h3>
        <div v-for="c in cdks" :key="c.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ c.code }} · {{ c.batch }} · {{ c.used_count }}/{{ c.max_uses }} · {{ cdkStatus(c.status) }} · {{ c.used_by_nickname || '' }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'audit'">
      <div class="card">
        <h3 class="title" style="font-size:16px">本地审核日志</h3>
        <div v-for="l in audits" :key="l.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ auditTarget(l.target_type) }} · {{ auditDecision(l.decision) }} · {{ (l.reasons || []).join('；') }} · {{ (l.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">动态内容复核</h3>
        <div class="muted" style="margin-bottom:8px">动态图片经规格校验与图中文字 OCR 本地审核；待复核内容由平台放行或下架，外部内容风控接入后自动增强。</div>
        <div v-if="!moments.length" class="muted">暂无动态</div>
        <div v-for="mo in moments" :key="mo.id" style="padding:10px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ mo.author_nickname }}</strong><span class="tag">{{ momentStatus(mo.status) }}</span></div>
          <div class="muted" style="margin:4px 0">{{ mo.content || '（仅图片）' }}</div>
          <div class="row" style="gap:6px;flex-wrap:wrap;margin:6px 0">
            <a v-for="(img, idx) in (mo.images || [])" :key="idx" :href="img" target="_blank" rel="noopener"><img :src="img" alt="动态图片" style="width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid var(--t-line)" /></a>
          </div>
          <div class="row" style="gap:8px">
            <button v-if="mo.status !== 'published'" class="btn btn-sm" :disabled="busy" @click="moderateMoment(mo.id, 'published')">通过并展示</button>
            <button v-if="mo.status !== 'hidden'" class="btn btn-sm btn-ghost" :disabled="busy" @click="moderateMoment(mo.id, 'hidden')">下架隐藏</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'withdrawals'">
      <div class="card">
        <h3 class="title" style="font-size:16px">红娘提现审核</h3>
        <div v-if="!withdrawals.length" class="muted">暂无提现申请</div>
        <div v-for="w in withdrawals" :key="w.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ w.agent_nickname }} · ¥{{ (w.amount_cents / 100).toFixed(2) }}</strong><span class="tag">{{ w.status_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ w.real_name }} · {{ w.channel_label }} {{ w.account }} · 手续费 ¥{{ ((w.fee_cents || 0) / 100).toFixed(2) }} · 实到 ¥{{ ((w.actual_cents || w.amount_cents) / 100).toFixed(2) }} · 申请于 {{ (w.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
          <div v-if="w.review_note" class="muted">审核备注：{{ w.review_note }}</div>
          <div v-if="w.status === 'pending'" class="row" style="margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="reviewWd(w.id, 'approved')">审核通过</button>
            <button class="btn btn-sm btn-ghost" :disabled="busy" @click="reviewWd(w.id, 'rejected')">驳回</button>
          </div>
          <div v-else-if="w.status === 'approved'" class="row" style="margin-top:8px">
            <button class="btn btn-sm" :disabled="busy" @click="payWd(w.id)">标记已打款</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'arrangement'">
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">红娘面约见单与流程节点</h3><button class="btn btn-sm btn-ghost" :disabled="busy" @click="load">刷新</button></div>
        <div class="muted" style="margin:6px 0 10px">超时兜底参数在本页下方管理；各节点流水与通知全程留痕，本流程不涉及资金结算与抽佣。</div>
        <div v-if="!arrangements.length" class="muted">暂无面约见单</div>
        <div v-for="a in arrangements" :key="a.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ a.user_a_info?.nickname || '—' }} ↔ {{ a.user_b_info?.nickname || '—' }}</strong><span class="tag">{{ aStatusText(a.status) }}</span></div>
          <div class="muted" style="margin-top:4px">组织红娘：{{ a.matchmaker_a_name || '—' }}{{ a.two_matchmakers ? ' + ' + a.matchmaker_b_name : '' }} · {{ a.current_hint }}</div>
          <div v-if="a.meeting_at" class="muted">时间：{{ a.meeting_at }} · 地点：{{ a.meeting_place }}</div>
          <div v-if="a.cancel_reason" class="muted">取消原因：{{ a.cancel_reason }}（{{ a.auto_closed ? '超时自动关闭' : '红娘操作' }}）</div>
          <details style="margin-top:6px">
            <summary class="muted" style="cursor:pointer;font-size:12px">查看流程节点（{{ (a.logs || []).length }}）</summary>
            <ArrangementTimeline :logs="a.logs || []" />
          </details>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'disputes'">
      <div class="card">
        <h3 class="title" style="font-size:16px">约见纠纷仲裁</h3>
        <div class="muted" style="margin-bottom:10px">处理约见约定争议并记录裁决结论；礼物打赏已即时结算不可退，仅存量预扣赠礼约见支持按裁决退还，全程留痕并通知双方。</div>
        <div v-if="!disputes.length" class="muted">暂无纠纷记录</div>
        <div v-for="dp in disputes" :key="dp.id" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ dp.applicant_nickname }} · 约见 {{ dp.direct_date_id }}</strong><span class="tag">{{ dp.status === 'open' ? '待裁决' : dp.decision_label }}</span></div>
          <div class="muted" style="margin:4px 0">{{ dp.gift_credits > 0 ? ('存量预扣赠礼：' + dp.gift_name + ' ' + dp.gift_credits + ' 礼遇值') : '礼物递进解锁约见，无预扣资金' }} · 申诉原因：{{ dp.reason || '—' }} · {{ (dp.created_at || '').slice(0, 19).replace('T', ' ') }}</div>
          <div v-if="dp.resolve_note" class="muted">裁决备注：{{ dp.resolve_note }}</div>
          <div v-if="dp.status === 'open'" style="margin-top:8px">
            <div class="field"><label>裁决结论</label><BottomSelect v-model="formOf(dp).decision" :options="dp.gift_credits > 0 ? decisionOptions : decisionOptions.filter(x => x.value !== 'refund_full' && x.value !== 'refund_partial')" /></div>
            <div v-if="dp.gift_credits > 0 && formOf(dp).decision === 'refund_partial'" class="field">
              <label>退还约方礼遇值（须在 1 ~ {{ dp.gift_credits - 1 }} 之间）</label>
              <input v-model.number="formOf(dp).refund_credits" class="input" type="number" min="1" :max="dp.gift_credits - 1" />
            </div>
            <div class="field"><label>裁决备注（选填）</label><input v-model.trim="formOf(dp).note" class="input" placeholder="填写核实情况" /></div>
            <button class="btn btn-sm" :disabled="busy" @click="resolveDispute(dp)">{{ busy ? '提交中…' : '提交裁决' }}</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'fees'">
      <div class="card">
        <h3 class="title" style="font-size:16px">抽佣与手续费台账</h3>
        <div class="muted" style="margin-bottom:10px">费率在本页下方管理；每笔结算抽佣与提现手续费按台账留痕，负数表示仲裁冲正。</div>
        <div v-if="!platformFees.length" class="muted">暂无抽佣或手续费记录</div>
        <div v-for="f in platformFees" :key="f.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">
          {{ feeKindLabel(f.kind) }} · {{ f.fee_label }} · 比例 {{ (f.rate * 100).toFixed(1) }}% · {{ f.note || f.ref_id }} · {{ (f.created_at || '').slice(0, 19).replace('T', ' ') }}
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'lbs'">
      <div class="muted" style="margin-bottom:12px">地图 Key 仅在服务端使用并只写不回显，参数在本页下方管理；未配置时自动降级到免费 IP 定位与城市中心坐标。城市坐标与启停在本页管理，保存即时生效。</div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">定位服务状态</h3><button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="testLbs">{{ lbsBusy ? '检测中…' : '重新检测' }}</button></div>
        <div v-if="lbsTest" class="muted" style="margin-top:8px;line-height:1.8">
          服务商：{{ lbsTest.provider === 'osm' ? 'OpenStreetMap（免费）' : (lbsTest.provider === 'tencent' ? '腾讯位置服务' : '高德地图') }} · Key：{{ lbsTest.key_configured ? '已配置' : '未配置（自动兜底）' }} · 兜底城市：{{ lbsTest.default_city }} · 启用城市：{{ lbsTest.cities_count }}<br />
          外部连通探测：{{ lbsTest.ip_locate.city || '未识别' }}（{{ lbsTest.ip_locate.source }}）· 地理编码：{{ lbsTest.geocode ? lbsTest.geocode.source : '不可用' }} · 耗时 {{ lbsTest.elapsed_ms }}ms<br />
          兜底中心：{{ lbsTest.center.city }} · {{ lbsTest.center.lat }}, {{ lbsTest.center.lng }}
        </div>
      </div>
      <div class="card">
        <div class="row-between" style="flex-wrap:wrap;gap:8px">
          <h3 class="title" style="font-size:16px">城市与区划管理</h3>
          <div class="row" style="flex-wrap:wrap">
            <input v-model.trim="cityQ" class="input" placeholder="搜索城市/拼音/省份" style="width:180px" />
            <button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="loadLbs">搜索</button>
            <button class="btn btn-sm" :disabled="lbsBusy" @click="newCity">＋ 新增城市</button>
          </div>
        </div>
        <div class="muted" style="margin:6px 0">坐标采用 GCJ-02，仅用于城市中心与距离粗排；前台只展示分级模糊距离，不暴露精确坐标。</div>
        <div v-if="!lbsCities.length" class="muted">暂无城市数据</div>
        <div v-for="c in lbsCities" :key="c.code" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line);flex-wrap:wrap">
          <div><strong>{{ c.name }}</strong> <span v-if="c.code !== c.name" class="muted">{{ c.code }}</span> <span class="tag" :class="c.enabled ? '' : 'tag-gray'">{{ c.enabled ? '启用' : '停用' }}</span><div class="muted">{{ c.province || '—' }} · {{ c.py || '—' }} · {{ c.lat }}, {{ c.lng }} · 排序 {{ c.sort }}</div></div>
          <div class="row">
            <button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="editCity(c)">编辑</button>
            <button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="toggleCity(c)">{{ c.enabled ? '停用' : '启用' }}</button>
            <button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="removeCity(c)">删除</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'update'">
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">版本与自动更新</h3><span class="tag">v{{ updInfo.current || '0.0.0' }}</span></div>
        <div class="muted" style="margin:8px 0">运行 commit：{{ updInfo.runningCommit || '—' }} · 磁盘 commit：{{ updInfo.commit || '—' }}</div>
        <div v-if="updInfo.needsRestart" class="tag" style="margin-bottom:10px">代码已更新，需重启服务生效</div>
        <div v-if="updResult && updResult.hasUpdate" class="muted" style="margin-bottom:10px">发现新版本 v{{ updResult.latest }}（远端 {{ updResult.remoteCommit || '—' }}）· 来源 {{ updResult.source }}</div>
        <div v-if="updProgress && (updProgress.kind || updBusy)" style="margin-bottom:10px">
          <div class="row-between muted" style="font-size:12px"><span>{{ updProgress.step }}</span><span>{{ updProgress.pct || 0 }}%</span></div>
          <div style="height:8px;background:#f1eeec;border-radius:999px;overflow:hidden;margin-top:4px"><div :style="{ width: (updProgress.pct || 0) + '%', height: '100%', background: 'var(--t-accent)' }"></div></div>
          <div v-if="updProgress.detail" class="muted" style="margin-top:4px">{{ updProgress.detail }}</div>
          <div v-if="updProgress.error" style="color:var(--t-accent);margin-top:4px">{{ updProgress.error }}</div>
        </div>
        <div class="row" style="flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-sm" :disabled="updBusy" @click="checkUpdate">{{ updBusy ? '处理中…' : '检查更新' }}</button>
          <button class="btn btn-sm btn-ghost" :disabled="updBusy" @click="applyUpdate">立即更新</button>
          <button class="btn btn-sm btn-ghost" :disabled="updBusy || restartBusy" @click="restartService">重启服务</button>
        </div>
        <div class="muted" style="margin-top:8px">服务器需由 pm2 托管方可自动重启；更新含依赖或前端变更时自动安装并重建，失败自动回滚。</div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">更新设置</h3>
        <div class="row-between" style="padding:8px 0"><span>定时自动检查</span><button class="btn btn-sm" :class="updCfg.autoCheck ? '' : 'btn-ghost'" @click="toggleUpd('autoCheck')">{{ updCfg.autoCheck ? '已开启' : '已关闭' }}</button></div>
        <div class="row-between" style="padding:8px 0"><span>发现新版本自动应用</span><button class="btn btn-sm" :class="updCfg.autoApply ? '' : 'btn-ghost'" @click="toggleUpd('autoApply')">{{ updCfg.autoApply ? '已开启' : '已关闭' }}</button></div>
        <div class="field" style="margin-top:8px"><label>检查间隔（小时，1~720）</label><div class="row"><input v-model.number="updCfg.intervalHours" class="input" type="number" min="1" max="720" style="width:120px" /><button class="btn btn-sm" :disabled="updBusy" @click="saveUpdCfg">保存</button></div></div>
        <div class="muted">仓库：{{ updCfg.repo || 'Best-Mark/Matchmaking' }} · 分支：{{ updCfg.branch || 'main' }} · 上次检查：{{ (updCfg.lastCheck || '').slice(0, 19).replace('T', ' ') || '从未' }}</div>
        <div v-if="updCfg.lastResult" class="muted" style="margin-top:8px">
          {{ updCfg.lastResult.stale ? '网络不可用，显示上次结果：' : '' }}
          {{ updCfg.lastResult.kind === 'apply' ? (updCfg.lastResult.updated ? `已更新至 ${updCfg.lastResult.to}` : '已是最新版本') : `最新版本 v${updCfg.lastResult.latest}` }}
          <span v-if="updCfg.lastResult.error"> · {{ updCfg.lastResult.error }}</span>
        </div>
      </div>
    </template>

    <template v-if="tab === 'content'">
      <div class="card">
        <h3 class="title" style="font-size:16px">线下相亲活动</h3>
        <div class="muted" style="margin:4px 0 10px">活动由平台统一发布与维护，会员可在广场报名；参数在本页下方管理。</div>
        <div class="row" style="flex-wrap:wrap;margin-bottom:10px">
          <input v-model.trim="act.title" class="input" placeholder="活动标题" style="flex:1;min-width:160px" />
          <input v-model.trim="act.city" class="input" placeholder="城市" style="width:110px" />
          <input v-model.trim="act.address" class="input" placeholder="地址" style="flex:1;min-width:140px" />
          <button class="btn btn-sm" :disabled="busy" @click="createAct">发布活动</button>
        </div>
        <div v-if="!activities.length" class="muted">暂无活动</div>
        <div v-for="a in activities" :key="a.id" class="row-between" style="padding:8px 0;border-bottom:1px solid var(--t-line)">
          <div><strong>{{ a.title }}</strong><div class="muted">{{ a.city }} · {{ a.address }} · {{ a.start_at || '时间待定' }}</div></div>
          <span class="muted">报名 {{ a.signup_count }}/{{ a.capacity }} · 签到 {{ a.checkin_count || 0 }} · 互选 {{ a.mutual_count || 0 }} 对</span>
        </div>
      </div>
    </template>

    <div v-if="tab === 'rank'" class="card" style="margin-bottom:12px">
      <div class="row-between" style="flex-wrap:wrap;gap:8px">
        <div class="muted">修改权重或等级阈值保存后自动重算；也可按当前数据立即重算一次榜单与等级。</div>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="recalcRank">{{ busy ? '重算中…' : '立即重算榜单' }}</button>
      </div>
    </div>
    <div v-if="tab === 'verify_expiry'" class="card" style="margin-bottom:12px">
      <div class="row-between" style="flex-wrap:wrap;gap:8px">
        <div>
          <h3 class="title" style="font-size:16px">认证到期名单</h3>
          <div class="muted" style="margin-top:4px">到期即灰显勋章与诚信档案降级，超宽限期才暂停直接约见、活动报名与红娘入驻核验；已购会员、礼遇值与已约见单不受影响</div>
        </div>
        <div class="row" style="gap:8px">
          <BottomSelect v-model="expiryFilter" :options="expiryFilterOptions" style="width:140px" />
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="remindExpiry">{{ busy ? '发送中…' : '立即提醒' }}</button>
        </div>
      </div>
      <div v-if="!expiryRows.length" class="muted" style="margin-top:10px">当前无符合条件的到期认证</div>
      <div v-for="r in expiryRows" :key="r.id" class="row-between" style="padding:9px 0;border-bottom:1px solid var(--t-line)">
        <div><strong>{{ r.nickname }}</strong><span class="muted"> · {{ r.type_label }} · {{ r.expires_at }}</span>
          <div class="muted">{{ r.state === 'expiring' ? '剩 ' + r.days_left + ' 天' :
            (r.state === 'grace' ? '已到期，宽限至 ' + r.grace_until : '已超过宽限期，相关能力已暂停') }}
            · 来源：{{ r.expires_source === 'id_card' ? '身份证到期日' : '后台有效期' }}</div>
        </div>
        <span class="tag" :class="r.state === 'blocked' ? '' : 'tag-gray'">{{ expiryStateLabel(r.state) }}</span>
      </div>
    </div>
    <template v-if="tab === 'providers'">
      <ConfigFields v-if="focusedProvider" :key="'pv-' + focusedProvider.key" data-provider-config :group="focusedConfigGroup" :highlight="highlightKeys" @saved="afterProviderSaved" />
      <div v-else class="card muted">点上方任一服务的「参数设置 ›」或「待补参数」即可直接编辑该项参数；已归位到独立页签的服务会自动跳转并定位到对应字段。</div>
    </template>
    <ConfigFields v-else-if="activeGroup" :group="activeGroup" :highlight="highlightKeys" @saved="afterConfigSaved" />
      </div>
    </div>

    <template v-if="citySheet">
      <div class="mask"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:10px"><strong>{{ cityForm._new ? '新增城市' : '编辑城市' }}</strong><button class="btn btn-ghost btn-sm" @click="citySheet = false">关闭</button></div>
        <div class="field"><label>城市编码（唯一，可与名称相同）</label><input v-model.trim="cityForm.code" class="input" :disabled="!cityForm._new" /></div>
        <div class="field"><label>城市名称</label><input v-model.trim="cityForm.name" class="input" placeholder="如 成都" /></div>
        <div class="field"><label>省份</label><input v-model.trim="cityForm.province" class="input" placeholder="如 四川省" /></div>
        <div class="field"><label>拼音首字母</label><input v-model.trim="cityForm.py" class="input" placeholder="如 CD" /></div>
        <div class="field"><label>中心坐标（GCJ-02）</label><div class="row"><input v-model.number="cityForm.lat" class="input" type="number" step="0.00001" placeholder="纬度" /><input v-model.number="cityForm.lng" class="input" type="number" step="0.00001" placeholder="经度" /></div></div>
        <div class="field"><label>层级 / 排序</label><div class="row"><select v-model.number="cityForm.level" class="input" style="width:110px"><option :value="1">省级</option><option :value="2">市级</option><option :value="3">区县</option><option :value="4">街道</option></select><input v-model.number="cityForm.sort" class="input" type="number" min="0" /></div></div>
        <button class="btn btn-sm" :disabled="lbsBusy" @click="saveCity">{{ lbsBusy ? '保存中…' : '保存城市' }}</button>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
import ConfigFields from '../components/ConfigFields.vue'
import ArrangementTimeline from '../components/ArrangementTimeline.vue'
const route = useRoute(), router = useRouter(), toast = inject('toast')
// 每项运营参数都归位到对应功能页；左侧按业务域分组导航，不堆一排平铺菜单
const navGroups = [
  { label: '概览', items: [
    { k: 'stats', label: '概览与风控' }
  ] },
  { label: '会员与商业化', items: [
    { k: 'membership', label: '会员与定价', g: 'membership' },
    { k: 'credits', label: '礼遇值与充值', g: 'credits' },
    { k: 'gifts', label: '礼物打赏与权益', g: 'gifts' },
    { k: 'fees', label: '抽佣与手续费', g: 'fees' },
    { k: 'payment', label: '支付参数', g: 'pay' },
    { k: 'points', label: '积分与成长', g: 'points' }
  ] },
  { label: '红娘与分销', items: [
    { k: 'matchmaker', label: '红娘入驻与种子抵扣码', g: 'matchmaker' },
    { k: 'arrangement', label: '红娘面约见', g: 'arrangement' },
    { k: 'rank', label: '红娘榜单与等级', g: 'rank' },
    { k: 'distribution', label: '三级分销层级', g: 'distribution' },
    { k: 'withdrawals', label: '提现审核' }
  ] },
  { label: '内容与关系', items: [
    { k: 'content', label: '内容与活动', g: 'content' },
    { k: 'matching', label: '匹配融合度', g: 'matching' },
    { k: 'personality', label: '性格测试题库', g: 'personality' },
    { k: 'access', label: '游客与访问', g: 'access' },
    { k: 'audit', label: '本地审核与规则', g: 'local_audit' },
    { k: 'verify_expiry', label: '认证有效期与更新', g: 'verify_expiry' },
    { k: 'disputes', label: '纠纷仲裁' }
  ] },
  { label: '系统与接入', items: [
    { k: 'lbs', label: 'LBS 与地图定位', g: 'lbs' },
    { k: 'oss', label: '对象存储 OSS', g: 'oss' },
    { k: 'providers', label: '第三方服务', g: 'providers' },
    { k: 'oauth', label: '第三方登录', g: 'oauth' },
    { k: 'update', label: '自动更新' }
  ] }
]
const tabs = navGroups.flatMap(g => g.items)
const menuOpen = ref(false), collapsed = ref({})
function toggleGroup(label) { collapsed.value = Object.assign({}, collapsed.value, { [label]: !collapsed.value[label] }) }
function switchTab(k) { tab.value = k; menuOpen.value = false; load() }
const tab = ref('stats'), stats = ref({}), risks = ref([]), groups = ref([]), providers = ref([]), origin = ref(''), busy = ref(false), selfCheck = ref(null)
const autoRefresh = ref(true), statsBusy = ref(false), statsUpdated = ref('')
let statsTimer = null
const kpiCards = computed(() => [
  { key: 'users', label: '注册用户', icon: '◎', value: stats.value.users || 0, hint: '累计注册', tab: '' },
  { key: 'verifications', label: '待审核认证', icon: '◈', value: stats.value.verifications_pending || 0, hint: stats.value.verifications_pending ? '需人工复核' : '无积压', tab: 'audit' },
  { key: 'subscribers', label: '正式订阅者', icon: '✦', value: stats.value.active_subscribers || 0, hint: '有效订阅中的相亲者', tab: 'membership' },
  { key: 'paid', label: '累计实收 (元)', icon: '¥', value: ((stats.value.paid_cents || 0) / 100).toFixed(2),
    hint: '服务 ¥' + ((stats.value.service_cents || 0) / 100).toFixed(2) + ' · 充值 ¥' + ((stats.value.recharge_cents || 0) / 100).toFixed(2), tab: 'fees' },
  { key: 'arrangements', label: '面约见单', icon: '❖', value: stats.value.arrangements || 0, hint: '红娘组织约见', tab: 'arrangement' },
  { key: 'moments', label: '动态数', icon: '◍', value: stats.value.moments || 0, hint: '广场内容', tab: 'content' }
])
function barHeight(v, field) {
  const trend = stats.value.trend || []
  const max = Math.max(1, ...trend.map(d => Number(d[field] || 0)))
  const val = Number(v || 0)
  return (val > 0 ? Math.max(6, Math.round(val / max * 100)) : 0) + '%'
}
async function loadStats(silent = false) {
  if (statsBusy.value) return
  statsBusy.value = true
  try {
    stats.value = await api.get('/admin/stats')
    statsUpdated.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  } catch (e) { if (!silent) toast(e.message) }
  finally { statsBusy.value = false }
}
function stopStatsTimer() { if (statsTimer) { clearInterval(statsTimer); statsTimer = null } }
function startStatsTimer() {
  stopStatsTimer()
  if (autoRefresh.value) statsTimer = setInterval(() => {
    if (tab.value === 'stats' && document.visibilityState !== 'hidden') loadStats(true)
  }, 30000)
}
watch(tab, v => { if (v === 'stats') loadStats(true) })
watch(autoRefresh, () => startStatsTimer())
const activeGroup = computed(() => {
  const g = (tabs.find(t => t.k === tab.value) || {}).g
  return g ? (groups.value.find(x => x.key === g) || null) : null
})
const providerFocus = ref(''), highlightKeys = ref([])
let highlightTimer = null
const focusedProvider = computed(() => providers.value.find(x => x.key === providerFocus.value) || null)
const focusedConfigGroup = computed(() => {
  const p = focusedProvider.value, g = activeGroup.value
  if (!p || !g) return null
  const prefix = p.config_prefix || ''
  return {
    key: 'provider_focus_' + p.key,
    label: p.group + ' · ' + p.label + ' · 参数设置',
    hint: p.missing && p.missing.length ? ('待补参数：' + p.missing.join('、')) : '密钥只写不回显，留空保存不覆盖旧值，保存即刻生效',
    fields: g.fields.filter(f => f.key.indexOf(prefix) === 0)
  }
})
function clearHighlight() {
  clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { highlightKeys.value = [] }, 8000)
}
// 状态检测/待补参数直通参数设置处：归位页签直接跳转并高亮字段，本页服务按前缀聚焦编辑
function openProviderConfig(p) {
  if (!p || !p.config_tab) return
  if (p.config_tab !== tab.value) {
    providerFocus.value = ''
    highlightKeys.value = p.config_keys || []
    switchTab(p.config_tab)
    clearHighlight()
    return
  }
  providerFocus.value = p.key
  highlightKeys.value = p.missing_keys || []
  clearHighlight()
  nextTick(() => {
    const el = document.querySelector('[data-provider-config]')
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}
function afterProviderSaved() { load(); clearHighlight() }
function afterConfigSaved() { load() }
async function recalcRank() {
  if (busy.value) return
  busy.value = true
  try { const r = await api.post('/admin/rank/recalc'); toast('已重算 ' + (r.count || 0) + ' 位红娘的榜单与等级') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
const expiryRows = ref([]), expiryFilter = ref('')
const expiryFilterOptions = [
  { value: '', label: '全部状态' }, { value: 'expiring', label: '即将到期' },
  { value: 'grace', label: '宽限中' }, { value: 'blocked', label: '已暂停' }
]
function expiryStateLabel(s) { return { expiring: '即将到期', grace: '宽限中', blocked: '已暂停', valid: '有效' }[s] || s }
async function loadExpiry() {
  const r = await api.get('/admin/verify-expiry', { state: expiryFilter.value })
  expiryRows.value = r.items || []
}
async function remindExpiry() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await api.post('/admin/verify-expiry/remind')
    toast('已发送 ' + (r.notified || 0) + ' 条到期提醒'); await loadExpiry()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
watch(expiryFilter, () => { if (tab.value === 'verify_expiry') loadExpiry().catch(e => toast(e.message)) })
const arrangements = ref([])
const activities = ref([]), act = ref({ title: '', city: '', address: '' })
async function createAct() {
  if (busy.value || !act.value.title) return toast('请填写活动标题')
  busy.value = true
  try {
    await api.post('/match/activities', act.value)
    toast('活动已发布')
    act.value = { title: '', city: '', address: '' }
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
function aStatusText(s) { return { pending: '待双红娘确认', confirmed: '已确认待排期', scheduled: '已排定', met: '已面约', cancelled: '已取消' }[s] || s }
const targetId = ref(''), role = ref('seeker'), isAdmin = ref(false)
const cdkCount = ref(1), cdkBatch = ref(''), newCodes = ref([]), cdks = ref([]), audits = ref([]), moments = ref([]), withdrawals = ref([]), disputes = ref([]), platformFees = ref([])
const institutions = ref([]), orgAdmins = ref([]), certQuotas = ref([]), certs = ref([]), certStatus = ref('')
const instForm = reactive({ name: '', prefix: '', website: '' })
const orgForm = reactive({ institution_id: '', name: '', phone: '', password: '' })
function certStatusLabel(s) { return ({ unused: '未使用', used: '已核销', revoked: '已撤销' })[s] || s }
async function loadCerts() {
  certs.value = (await api.get('/admin/credentials/certificates' + (certStatus.value ? '?status=' + encodeURIComponent(certStatus.value) : ''))).items || []
}
async function addInstitution() {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/admin/credentials/institutions', Object.assign({}, instForm))
    instForm.name = ''; instForm.prefix = ''; instForm.website = ''
    toast('已添加培训机构'); load()
  } catch (e) { toast(e.message) } finally { busy.value = false }
}
async function toggleInstitution(i) {
  if (busy.value) return
  busy.value = true
  try { await api.put('/admin/credentials/institutions/' + i.id, { enabled: !i.enabled }); load() }
  catch (e) { toast(e.message) } finally { busy.value = false }
}
async function addOrgAdmin() {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/admin/credentials/admins', Object.assign({}, orgForm))
    orgForm.name = ''; orgForm.phone = ''; orgForm.password = ''
    toast('已创建机构管理员账号'); load()
  } catch (e) { toast(e.message) } finally { busy.value = false }
}
async function toggleOrgAdmin(a) {
  if (busy.value) return
  busy.value = true
  try { await api.put('/admin/credentials/admins/' + a.id + '/status', { enabled: a.status !== 'active' }); load() }
  catch (e) { toast(e.message) } finally { busy.value = false }
}
function feeKindLabel(k) { return { gift_tip: '礼物打赏抽佣', gift_settle: '赠礼结算抽佣', commission_settle: '红娘佣金抽佣', withdraw_fee: '提现手续费' }[k] || k }
const decisionOptions = [{ value: 'uphold', label: '维持约见约定' }, { value: 'refund_full', label: '全额退还约方（仅存量预扣）' }, { value: 'refund_partial', label: '部分退还约方（仅存量预扣）' }]
const CDK_STATUS = { unused: '未使用', used: '已用完', disabled: '已停用' }
const AUDIT_DECISION = { approved: '通过', rejected: '驳回', manual: '人工复核', published: '放行', hidden: '隐藏' }
const AUDIT_TARGET = { verification: '认证审核', profile: '资料审核', moment: '动态审核', direct_date: '约见审核' }
function cdkStatus(s) { return CDK_STATUS[s] || s }
function auditDecision(s) { return AUDIT_DECISION[s] || s }
function auditTarget(s) { return AUDIT_TARGET[s] || s }
const MOMENT_STATUS = { published: '已展示', pending: '待复核', hidden: '已下架' }
function momentStatus(s) { return MOMENT_STATUS[s] || s }
async function moderateMoment(id, status) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/admin/moments/' + id + '/moderate', { status }); toast(status === 'published' ? '已通过并展示' : '已下架隐藏'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
// 每条纠纷独立表单状态，避免多个待裁决记录串档
const disputeForms = reactive({})
function formOf(dp) {
  if (!disputeForms[dp.id]) disputeForms[dp.id] = { decision: 'uphold', refund_credits: 1, note: '' }
  return disputeForms[dp.id]
}
const updInfo = ref({}), updCfg = ref({}), updResult = ref(null), updProgress = ref(null)
const updBusy = ref(false), restartBusy = ref(false)
const lbsBusy = ref(false), lbsCities = ref([]), lbsTest = ref(null), cityQ = ref(''), citySheet = ref(false)
const ossInfo = ref({}), ossBusy = ref(false), ossProbeResult = ref(null)
const payInfo = ref({}), payBusy = ref(false), payProbe = ref(null)
const oauthChannels = ref([]), oauthBusy = ref(false)
const personalityThemes = ref([]), persBusy = ref(false)
const probeBusy = ref(false), probeResults = ref({}), probeKeys = ['oss', 'sms', 'map']
const ossProviderLabel = computed(() => ({ local: '本地存储', aliyun: '阿里云 OSS', tencent: '腾讯云 COS' }[ossInfo.value.provider] || ossInfo.value.provider || '—'))
const ossModeLabel = computed(() => ossInfo.value.configured ? (ossInfo.value.synced ? 'OSS 优先已开启' : '云端已配置') : '本地存储兜底')
const cityForm = ref({ code: '', name: '', province: '', py: '', lat: 30.57, lng: 104.07, level: 2, sort: 0, _new: true })
let pollTimer = null
async function load() {
  try {
    const cfg = await api.get('/admin/config')
    groups.value = cfg.groups || []; origin.value = cfg.origin
    if (tab.value === 'stats') {
      await loadStats(true)
      risks.value = (await api.get('/admin/risk-logs')).items || []
    } else if (tab.value === 'providers') {
      const r = await api.get('/admin/providers')
      providers.value = r.items || []
      ossInfo.value = r.oss || {}
    } else if (tab.value === 'oss') {
      ossInfo.value = await api.get('/admin/oss/status')
    } else if (tab.value === 'payment') {
      payInfo.value = await api.get('/admin/payment/status')
    } else if (tab.value === 'oauth') {
      await loadOauth()
    } else if (tab.value === 'personality') {
      await loadPersonality()
    } else if (tab.value === 'matchmaker') {
      const [cdkList, instList, adminList, quotaList] = await Promise.all([
        api.get('/admin/cdks'), api.get('/admin/credentials/institutions'),
        api.get('/admin/credentials/admins'), api.get('/admin/credentials/quotas')
      ])
      cdks.value = cdkList.items || []
      institutions.value = instList.items || []
      orgAdmins.value = adminList.items || []
      certQuotas.value = quotaList.items || []
      await loadCerts()
    } else if (tab.value === 'audit') {
      audits.value = (await api.get('/admin/audit-logs')).items || []
      moments.value = (await api.get('/admin/moments')).items || []
    } else if (tab.value === 'verify_expiry') {
      await loadExpiry()
    } else if (tab.value === 'withdrawals') {
      withdrawals.value = (await api.get('/admin/withdrawals')).items || []
    } else if (tab.value === 'disputes') {
      disputes.value = (await api.get('/admin/disputes')).items || []
    } else if (tab.value === 'arrangement') {
      arrangements.value = (await api.get('/admin/arrangements')).items || []
    } else if (tab.value === 'content') {
      activities.value = (await api.get('/match/activities')).items || []
    } else if (tab.value === 'fees') {
      platformFees.value = (await api.get('/admin/platform-fees')).items || []
    } else if (tab.value === 'lbs') {
      await loadLbs()
    } else if (tab.value === 'update') {
      await loadUpdate()
    }
  } catch (e) { toast(e.message) }
}
async function loadLbs() {
  const r = await api.get('/admin/geo/cities', { q: cityQ.value })
  lbsCities.value = r.items || []
  lbsTest.value = await api.get('/admin/geo/test')
}
async function testLbs() {
  if (lbsBusy.value) return
  lbsBusy.value = true
  try { lbsTest.value = await api.get('/admin/geo/test'); toast('定位链路检测完成') }
  catch (e) { toast(e.message) }
  finally { lbsBusy.value = false }
}
async function ossProbe() {
  if (ossBusy.value) return
  ossBusy.value = true
  try { ossProbeResult.value = await api.post('/admin/oss/probe', {}); toast(ossProbeResult.value.ok ? '对象存储连接正常' : '对象存储连接不可用') }
  catch (e) { toast(e.message) }
  finally { ossBusy.value = false }
}
async function ossSync() {
  if (ossBusy.value) return
  ossBusy.value = true
  try {
    const r = await api.post('/admin/oss/sync', {})
    ossInfo.value = r
    toast(r.ok ? ('存量同步完成，成功 ' + ((r.migration && r.migration.done) || 0) + ' 张') : '同步未完成，仍使用本地存储')
  } catch (e) { toast(e.message) }
  finally { ossBusy.value = false }
}
async function loadPersonality() {
  persBusy.value = true
  try { personalityThemes.value = (await api.get('/admin/personality/themes')).items || [] }
  catch (e) { toast(e.message) }
  finally { persBusy.value = false }
}
async function activatePersonality(themeId) {
  if (persBusy.value) return
  persBusy.value = true
  try {
    const r = await api.post('/admin/personality/activate', { theme_id: themeId })
    toast('已轮换上线「' + r.theme + '」，通知 ' + r.notified + ' 人')
    await loadPersonality()
  } catch (e) { toast(e.message) }
  finally { persBusy.value = false }
}
async function notifyPersonality(themeId) {
  if (persBusy.value) return
  persBusy.value = true
  try {
    const r = await api.post('/admin/personality/notify', { theme_id: themeId })
    toast('已提醒 ' + r.notified + ' 人')
  } catch (e) { toast(e.message) }
  finally { persBusy.value = false }
}
async function loadOauth() {
  oauthBusy.value = true
  try { oauthChannels.value = (await api.get('/admin/oauth/status')).items || [] }
  catch (e) { toast(e.message) }
  finally { oauthBusy.value = false }
}
async function probePay() {
  if (payBusy.value) return
  payBusy.value = true
  try {
    payProbe.value = await api.post('/admin/payment/probe', {})
    payInfo.value = await api.get('/admin/payment/status')
    toast(payProbe.value.ok ? '支付参数自检完成' : '支付参数待补')
  } catch (e) { toast(e.message) }
  finally { payBusy.value = false }
}
async function uploadCert(type, ev) {
  const file = ev && ev.target && ev.target.files && ev.target.files[0]
  if (!file) return
  if (file.size > 64 * 1024) return toast('证书文件不能超过 64KB')
  payBusy.value = true
  try {
    const content = await new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result || '').split(',').pop())
      r.onerror = () => reject(new Error('读取证书失败'))
      r.readAsDataURL(file)
    })
    await api.post('/admin/payment/cert/upload', { type, content, filename: file.name })
    toast('证书已上传并保存相对路径'); await probePay()
  } catch (e) { toast(e.message) }
  finally { payBusy.value = false; if (ev && ev.target) ev.target.value = '' }
}
async function probeProvider(key) {
  if (probeBusy.value) return
  probeBusy.value = true
  try {
    const r = await api.post('/admin/providers/probe/' + key, {})
    probeResults.value = Object.assign({}, probeResults.value, { [key]: (r.ok ? '✓ ' : '✗ ') + (r.message || r.error || '') })
  } catch (e) { toast(e.message) }
  finally { probeBusy.value = false }
}
function newCity() {
  cityForm.value = { code: '', name: '', province: '', py: '', lat: 30.57, lng: 104.07, level: 2, sort: lbsCities.value.length, _new: true }
  citySheet.value = true
}
function editCity(c) {
  cityForm.value = Object.assign({ _new: false }, c)
  citySheet.value = true
}
async function saveCity() {
  if (lbsBusy.value) return
  const f = cityForm.value
  if (!f.name || !Number.isFinite(Number(f.lat)) || !Number.isFinite(Number(f.lng))) return toast('请填写城市名称与有效坐标')
  lbsBusy.value = true
  try {
    const body = { code: f.code || f.name, name: f.name, province: f.province, py: f.py, lat: Number(f.lat), lng: Number(f.lng), level: Number(f.level) || 2, sort: Number(f.sort) || 0 }
    if (f._new) await api.post('/admin/geo/cities', body)
    else await api.put('/admin/geo/cities/' + encodeURIComponent(f.code), body)
    citySheet.value = false; toast('城市已保存'); await loadLbs()
  } catch (e) { toast(e.message) }
  finally { lbsBusy.value = false }
}
async function toggleCity(c) {
  if (lbsBusy.value) return
  lbsBusy.value = true
  try { await api.put('/admin/geo/cities/' + encodeURIComponent(c.code), Object.assign({}, c, { enabled: c.enabled ? 0 : 1 })); await loadLbs() }
  catch (e) { toast(e.message) }
  finally { lbsBusy.value = false }
}
async function removeCity(c) {
  if (lbsBusy.value || !window.confirm('确认删除城市「' + c.name + '」？')) return
  lbsBusy.value = true
  try { await api.del('/admin/geo/cities/' + encodeURIComponent(c.code)); toast('已删除'); await loadLbs() }
  catch (e) { toast(e.message) }
  finally { lbsBusy.value = false }
}
async function reviewWd(id, decision) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/admin/withdrawals/' + id + '/review', { decision }); toast(decision === 'approved' ? '审核通过，待打款' : '已驳回'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function payWd(id) {
  if (busy.value) return
  busy.value = true
  try { await api.post('/admin/withdrawals/' + id + '/pay', {}); toast('已标记打款'); await load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setRole() {
  if (busy.value) return
  if (!targetId.value) return toast('请填写用户 ID')
  busy.value = true
  try { await api.post('/admin/users/' + targetId.value + '/role', { role: role.value, is_admin: isAdmin.value ? 1 : 0 }); toast('角色已更新') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function issueCdk() {
  if (busy.value) return
  busy.value = true
  try { const r = await api.post('/admin/cdks', { count: cdkCount.value, batch: cdkBatch.value }); newCodes.value = r.codes || []; toast('已生成 ' + (r.codes || []).length + ' 个抵扣码'); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function setStatus(status) {
  if (busy.value) return
  if (!targetId.value) return toast('请填写用户 ID')
  busy.value = true
  try { await api.post('/admin/users/' + targetId.value + '/status', { status }); toast('状态已更新') }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function runSelfCheck() {
  if (busy.value) return
  busy.value = true
  try { selfCheck.value = await api.get('/admin/audit/self-check'); if (tab.value === 'stats') risks.value = (await api.get('/admin/risk-logs')).items || [] }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function resolveDispute(dp) {
  if (busy.value) return
  const f = formOf(dp)
  busy.value = true
  try {
    await api.post('/admin/disputes/' + dp.id + '/resolve', {
      decision: f.decision,
      refund_credits: f.decision === 'refund_partial' ? Number(f.refund_credits) : 0,
      note: f.note
    })
    toast('纠纷裁决已提交，已通知双方')
    delete disputeForms[dp.id]
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function loadUpdate() {
  const d = await api.get('/admin/update/status')
  updInfo.value = d
  updCfg.value = Object.assign({}, d.config || {})
  updProgress.value = d.progress || null
  updResult.value = (d.config && d.config.lastResult) || null
}
// 异步任务进度轮询：重启窗口期短暂 502 属预期，连续失败 30 次才判失联
function startPolling(onDone) {
  clearInterval(pollTimer)
  let misses = 0, doneCalled = false
  const tick = async () => {
    try {
      misses = 0
      await loadUpdate()
      const p = updProgress.value
      if (p && p.done) {
        if (doneCalled) return
        doneCalled = true
        clearInterval(pollTimer)
        if (onDone(p) !== true) {
          updBusy.value = false
          setTimeout(() => { if (tab.value === 'update') loadUpdate().catch(() => {}) }, 1500)
        }
      }
    } catch (e) {
      if (++misses >= 30) {
        clearInterval(pollTimer); updBusy.value = false
        updProgress.value = Object.assign({}, updProgress.value, { done: true, error: '更新服务失联，请刷新页面查看结果' })
      }
    }
  }
  pollTimer = setInterval(tick, 1000)
  tick()
}
function waitAfterRestart(doneMsg) {
  let retried = 0
  const recheck = setInterval(async () => {
    try {
      await loadUpdate()
      const p = updProgress.value
      if (!updInfo.value.needsRestart && !(p && p.restartScheduled)) {
        clearInterval(recheck); updBusy.value = false; toast(doneMsg)
      }
    } catch (e) { if (++retried > 40) { clearInterval(recheck); updBusy.value = false; toast('服务重启较慢，请刷新页面确认') } }
  }, 1500)
}
async function checkUpdate() {
  if (updBusy.value) return
  updBusy.value = true
  updProgress.value = { kind: 'check', step: '正在启动检查…', pct: 2, done: false, error: '' }
  try {
    await api.post('/admin/update/check')
    startPolling(p => {
      if (p.error) toast('检查失败：' + p.error)
      else if (updResult.value && updResult.value.stale) toast('远端不可用，已显示上次检查结果')
      else toast(updResult.value && updResult.value.hasUpdate ? '发现新版本 v' + updResult.value.latest : '已是最新版本')
    })
  } catch (e) { updBusy.value = false; toast(e.message) }
}
async function applyUpdate() {
  if (updBusy.value) return
  updBusy.value = true
  updProgress.value = { kind: 'apply', step: '正在启动更新…', pct: 2, done: false, error: '' }
  try {
    await api.post('/admin/update/apply')
    startPolling(p => {
      if (p.error) toast('更新失败：' + p.error)
      else if (p.restartScheduled) {
        toast('更新完成，服务正在重启，请稍候…')
        waitAfterRestart('服务已重启，新代码已生效')
        return true
      } else toast('更新完成，新代码已生效')
    })
  } catch (e) { updBusy.value = false; toast(e.message) }
}
async function restartService() {
  if (restartBusy.value || updBusy.value) return
  restartBusy.value = true
  try {
    await api.post('/admin/update/restart')
    toast('正在重启服务，页面会短暂断连…')
    let retried = 0
    const recheck = setInterval(async () => {
      try {
        await loadUpdate()
        if (!updInfo.value.needsRestart) {
          clearInterval(recheck); restartBusy.value = false; toast('服务已重启，新代码已生效')
        }
      } catch (e) { if (++retried > 30) { clearInterval(recheck); restartBusy.value = false; toast('重启超时，请刷新页面确认') } }
    }, 1500)
  } catch (e) { restartBusy.value = false; toast(e.message) }
}
async function toggleUpd(key) {
  if (updBusy.value) return
  updBusy.value = true
  try { await api.put('/admin/update/config', { [key]: !updCfg.value[key] }); await loadUpdate(); toast('更新设置已保存') }
  catch (e) { toast(e.message) }
  finally { updBusy.value = false }
}
async function saveUpdCfg() {
  if (updBusy.value) return
  updBusy.value = true
  try { await api.put('/admin/update/config', { intervalHours: updCfg.value.intervalHours }); await loadUpdate(); toast('更新设置已保存') }
  catch (e) { toast(e.message) }
  finally { updBusy.value = false }
}
onMounted(() => {
  // 兼容旧链接 /admin?group=oss 等，直接落到对应功能页
  const g = String(route.query.group || '')
  if (g) {
    const hit = tabs.find(t => t.g === g)
    if (hit) tab.value = hit.k
    router.replace({ query: {} })
  }
  load()
  startStatsTimer()
})
onUnmounted(() => { clearInterval(pollTimer); stopStatsTimer() })
</script>
<style scoped>
.admin-layout { display: flex; align-items: flex-start; gap: 14px; }
.admin-side { width: 196px; flex: 0 0 196px; position: sticky; top: 12px; padding: 10px 8px !important; }
.admin-nav-group + .admin-nav-group { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--t-line); }
.admin-nav-title { display: flex; justify-content: space-between; align-items: center; width: 100%; border: 0; background: transparent; padding: 4px 8px; font-size: 12px; font-weight: 600; color: inherit; opacity: 0.68; cursor: pointer; }
.admin-nav-item { display: block; width: 100%; text-align: left; border: 0; background: transparent; padding: 8px 10px; border-radius: 8px; color: inherit; font-size: 14px; cursor: pointer; }
.admin-nav-item:hover { background: rgba(0, 0, 0, 0.04); }
.admin-nav-item.active { background: var(--t-accent); color: #fff; font-weight: 600; }
.admin-main { flex: 1; min-width: 0; }
.provider-jump { cursor: pointer; }
.provider-jump:hover { text-decoration: underline; }
.admin-menu-btn { display: none; }
.dash-todos { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.dash-todo { display: inline-flex; align-items: center; gap: 10px; border: 1px solid var(--t-accent-soft); background: var(--t-accent-soft); color: var(--t-text); border-radius: 10px; padding: 8px 12px; font-size: 13px; cursor: pointer; }
.dash-todo:hover { border-color: var(--t-accent); }
.dash-todo strong { color: var(--t-accent); font-size: 18px; }
.dash-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.dash-kpi { text-align: left; border: 1px solid var(--t-line); background: #fff; border-radius: 14px; padding: 14px 16px; cursor: pointer; box-shadow: 0 1px 4px rgba(20, 20, 30, .04); }
.dash-kpi:hover { border-color: var(--t-accent); }
.dash-kpi-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; background: var(--t-accent-soft); color: var(--t-accent); font-size: 15px; }
.dash-kpi-num { display: block; font-size: 26px; line-height: 1.3; margin-top: 8px; color: var(--t-text); }
.dash-chart { display: flex; align-items: flex-end; gap: 10px; height: 140px; margin-top: 16px; padding-top: 8px; }
.dash-col { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; }
.dash-bars { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; gap: 4px; }
.dash-bar-users, .dash-bar-orders { display: block; width: 16px; border-radius: 4px 4px 0 0; }
.dash-bar-users { background: var(--t-accent); }
.dash-bar-orders { background: #d9a05b; }
.dash-legend { display: inline-block; width: 10px; height: 10px; border-radius: 3px; }
@media (max-width: 720px) {
  .dash-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 820px) {
  .admin-menu-btn { display: inline-flex; }
  .admin-layout { display: block; }
  .admin-side { display: none; width: auto; position: static; margin-bottom: 12px; }
  .admin-side.open { display: block; }
}
</style>
