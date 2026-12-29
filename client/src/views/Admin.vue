<template>
  <div class="page" style="max-width:960px">
    <h2 class="title">管理后台</h2>
    <div class="tabs">
      <button v-for="t in tabs" :key="t.k" class="tab" :class="{ active: tab === t.k }" @click="tab = t.k; load()">{{ t.label }}</button>
    </div>

    <template v-if="tab === 'stats'">
      <div class="card">
        <h3 class="title" style="font-size:16px">运营概览</h3>
        <div class="grid3">
          <div><div class="muted">注册用户</div><strong style="font-size:22px">{{ stats.users || 0 }}</strong></div>
          <div><div class="muted">待审核认证</div><strong style="font-size:22px">{{ stats.verifications_pending || 0 }}</strong></div>
          <div><div class="muted">付费订单</div><strong style="font-size:22px">{{ stats.paid_orders || 0 }}</strong></div>
          <div><div class="muted">GMV (元)</div><strong style="font-size:22px">{{ ((stats.gmv_cents || 0) / 100).toFixed(2) }}</strong></div>
          <div><div class="muted">面约见单</div><strong style="font-size:22px">{{ stats.arrangements || 0 }}</strong></div>
          <div><div class="muted">动态数</div><strong style="font-size:22px">{{ stats.moments || 0 }}</strong></div>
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

    <template v-else-if="tab === 'config'">
      <div class="muted" style="margin-bottom:12px">按类别进入对应设置页管理，保存即刻生效（服务端配置表为唯一真相源）。当前动态域名：{{ origin }}</div>
      <div class="settings-layout">
        <div class="card settings-nav">
          <button v-for="g in groups" :key="g.key" type="button" class="settings-nav-item" :class="{ active: currentGroup && currentGroup.key === g.key }" @click="openSetting(g.key)">{{ g.label }}</button>
        </div>
        <div v-if="currentGroup" class="card settings-body">
          <h3 class="title" style="font-size:17px">{{ currentGroup.label }}</h3>
          <div v-if="currentGroup.hint" class="muted" style="margin-bottom:14px">{{ currentGroup.hint }}</div>
          <div v-for="f in currentGroup.fields" :key="f.key" class="field">
            <label>{{ f.label }}</label>
            <template v-if="f.type === 'switch'">
              <button class="btn btn-sm" :class="f.value === '1' ? '' : 'btn-ghost'" @click="toggleSwitch(f)">{{ f.value === '1' ? '已启用' : '未启用' }}</button>
            </template>
            <template v-else-if="f.type === 'json'">
              <div v-if="f.hint" class="muted" style="font-size:12px;margin-bottom:6px">{{ f.hint }}</div>
              <ConfigJsonEditor :field="f" :busy="busy" @save="saveField" @invalid="toast" />
            </template>
            <template v-else>
              <input v-model="f.value" :type="f.type === 'password' ? 'password' : 'text'" />
              <div v-if="f.hint" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
              <button class="btn btn-sm btn-ghost" style="margin-top:6px" :disabled="busy" @click="saveField(f)">保存</button>
            </template>
            <div v-if="f.hint && f.type === 'switch'" class="muted" style="font-size:12px;margin-top:4px">{{ f.hint }}</div>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'providers'">
      <div class="muted" style="margin-bottom:12px">全部第三方服务商、端点与密钥均在「运营设置 → 第三方服务接入」参数化管理；未配置或外部异常时自动走内置实现/人工复核，主链路不受影响。密钥只写不回显。<button class="btn btn-ghost btn-sm" style="margin-left:6px" @click="openSetting('providers')">前往设置 ›</button></div>
      <div class="card">
        <div v-for="p in providers" :key="p.key" style="padding:12px 0;border-bottom:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ p.group }} · {{ p.label }}</strong><span class="tag" :class="p.mode === 'external' ? '' : 'tag-gray'">{{ p.mode_label }}</span></div>
          <div class="muted" style="margin-top:4px">{{ p.provider ? ('服务商：' + p.provider + ' · ') : '' }}{{ p.mode === 'external' ? ('服务地址：' + p.url) : ('当前兜底：' + p.fallback) }}</div>
          <div v-if="(p.missing || []).length" class="muted" style="color:var(--t-accent);margin-top:4px">待补参数：{{ p.missing.join('、') }}</div>
          <div v-if="probeKeys.includes(p.key)" style="margin-top:6px">
            <button class="btn btn-sm btn-ghost" :disabled="probeBusy" @click="probeProvider(p.key)">{{ probeBusy ? '检测中…' : '连通检测' }}</button>
            <span v-if="probeResults[p.key]" class="muted" style="margin-left:8px">{{ probeResults[p.key] }}</span>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'oss'">
      <div class="muted" style="margin-bottom:12px">图片默认存本地 DATA_DIR/uploads；切换阿里云 OSS / 腾讯云 COS 后，新图先落本地再同步云端，/uploads 自动优先 302 到 OSS/CDN，云端异常即回落本地。密钥在「运营设置 → 对象存储 OSS」只写不回显。</div>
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
          <button class="btn btn-sm btn-ghost" @click="openSetting('oss')">前往对象存储设置 ›</button>
        </div>
        <div v-if="ossProbeResult" class="muted" style="margin-top:8px">{{ ossProbeResult.ok ? '连接正常' : '连接不可用' }} · {{ ossProbeResult.message || ossProbeResult.error || '' }}<span v-if="ossProbeResult.elapsed_ms"> · {{ ossProbeResult.elapsed_ms }}ms</span></div>
        <div v-if="ossInfo.migration && (ossInfo.migration.running || ossInfo.migration.total)" class="muted" style="margin-top:8px">
          同步进度：{{ ossInfo.migration.done || 0 }}/{{ ossInfo.migration.total || 0 }} · 失败 {{ ossInfo.migration.failed || 0 }} · 跳过 {{ ossInfo.migration.skipped || 0 }}<span v-if="ossInfo.migration.lastError"> · {{ ossInfo.migration.lastError }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'cdks'">
      <div class="card">
        <h3 class="title" style="font-size:16px">生成红娘入驻 CDK</h3>
        <div class="row" style="flex-wrap:wrap">
          <input v-model.number="cdkCount" class="input" type="number" min="1" max="100" style="width:90px" />
          <input v-model.trim="cdkBatch" class="input" placeholder="批次备注" style="flex:1;min-width:160px" />
          <button class="btn btn-sm" :disabled="busy" @click="issueCdk">生成</button>
        </div>
        <div v-if="newCodes.length" style="margin-top:10px"><div v-for="c in newCodes" :key="c" class="tag">{{ c }}</div></div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">CDK 列表</h3>
        <div v-for="c in cdks" :key="c.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ c.code }} · {{ c.batch }} · {{ c.used_count }}/{{ c.max_uses }} · {{ c.status }} · {{ c.used_by_nickname || '' }}</div>
      </div>
    </template>

    <template v-else-if="tab === 'audit'">
      <div class="card">
        <h3 class="title" style="font-size:16px">本地审核日志</h3>
        <div v-for="l in audits" :key="l.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">{{ l.target_type }} · {{ l.decision }} · {{ (l.reasons || []).join('；') }} · {{ l.created_at.slice(0, 19).replace('T', ' ') }}</div>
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
            <div class="field"><label>裁决结论</label><BottomSelect v-model="resolveDecision" :options="dp.gift_credits > 0 ? decisionOptions : decisionOptions.filter(x => x.value !== 'refund_full' && x.value !== 'refund_partial')" /></div>
            <div v-if="dp.gift_credits > 0 && resolveDecision === 'refund_partial'" class="field">
              <label>退还约方礼遇值（须在 1 ~ {{ dp.gift_credits - 1 }} 之间）</label>
              <input v-model.number="refundCredits" class="input" type="number" min="1" :max="dp.gift_credits - 1" />
            </div>
            <div class="field"><label>裁决备注（选填）</label><input v-model.trim="resolveNote" class="input" placeholder="填写核实情况" /></div>
            <button class="btn btn-sm" :disabled="busy" @click="resolveDispute(dp)">{{ busy ? '提交中…' : '提交裁决' }}</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'fees'">
      <div class="card">
        <h3 class="title" style="font-size:16px">抽佣与手续费台账</h3>
        <div class="muted" style="margin-bottom:10px">费率在「运营设置 → 抽佣与手续费」管理；每笔结算抽佣与提现手续费按台账留痕，负数表示仲裁冲正。</div>
        <div v-if="!platformFees.length" class="muted">暂无抽佣或手续费记录</div>
        <div v-for="f in platformFees" :key="f.id" class="muted" style="padding:6px 0;border-bottom:1px solid var(--t-line)">
          {{ feeKindLabel(f.kind) }} · {{ f.fee_label }} · 比例 {{ (f.rate * 100).toFixed(1) }}% · {{ f.note || f.ref_id }} · {{ (f.created_at || '').slice(0, 19).replace('T', ' ') }}
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'lbs'">
      <div class="muted" style="margin-bottom:12px">地图 Key 仅在服务端使用并只写不回显，在「运营设置 → LBS 与地图定位」设置；未配置时自动降级到免费 IP 定位与城市中心坐标。城市坐标与启停在此管理，保存即时生效。<button class="btn btn-ghost btn-sm" style="margin-left:6px" @click="openSetting('lbs')">前往设置 ›</button></div>
      <div class="card">
        <div class="row-between"><h3 class="title" style="font-size:16px">定位服务状态</h3><button class="btn btn-sm btn-ghost" :disabled="lbsBusy" @click="testLbs">{{ lbsBusy ? '检测中…' : '重新检测' }}</button></div>
        <div v-if="lbsTest" class="muted" style="margin-top:8px;line-height:1.8">
          服务商：{{ lbsTest.provider === 'osm' ? 'OpenStreetMap（免费）' : '高德地图' }} · Key：{{ lbsTest.key_configured ? '已配置' : '未配置（自动兜底）' }} · 兜底城市：{{ lbsTest.default_city }} · 启用城市：{{ lbsTest.cities_count }}<br />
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

    <template v-if="citySheet">
      <div class="mask"></div>
      <div class="sheet">
        <div class="row-between" style="margin-bottom:10px"><strong>{{ cityForm._new ? '新增城市' : '编辑城市' }}</strong><button class="btn btn-ghost btn-sm" @click="citySheet = false">关闭</button></div>
        <div class="field"><label>城市编码（唯一，可与名称相同）</label><input v-model.trim="cityForm.code" class="input" :disabled="!cityForm._new" /></div>
        <div class="field"><label>城市名称</label><input v-model.trim="cityForm.name" class="input" placeholder="如 成都" /></div>
        <div class="field"><label>省份</label><input v-model.trim="cityForm.province" class="input" placeholder="如 四川省" /></div>
        <div class="field"><label>拼音首字母</label><input v-model.trim="cityForm.py" class="input" placeholder="如 CD" /></div>
        <div class="field"><label>中心坐标（GCJ-02）</label><div class="row"><input v-model.number="cityForm.lat" class="input" type="number" step="0.00001" placeholder="纬度" /><input v-model.number="cityForm.lng" class="input" type="number" step="0.00001" placeholder="经度" /></div></div>
        <div class="field"><label>层级（1省 2市 3区县 4街道） / 排序</label><div class="row"><input v-model.number="cityForm.level" class="input" type="number" min="1" max="4" style="width:110px" /><input v-model.number="cityForm.sort" class="input" type="number" min="0" /></div></div>
        <button class="btn btn-sm" :disabled="lbsBusy" @click="saveCity">{{ lbsBusy ? '保存中…' : '保存城市' }}</button>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, onUnmounted, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import BottomSelect from '../components/BottomSelect.vue'
import ConfigJsonEditor from '../components/ConfigJsonEditor.vue'
const route = useRoute(), router = useRouter(), toast = inject('toast')
const tabs = [
  { k: 'stats', label: '概览与风控' }, { k: 'config', label: '运营设置' },
  { k: 'providers', label: '第三方服务' }, { k: 'oss', label: '对象存储 OSS' }, { k: 'cdks', label: 'CDK 管理' },
  { k: 'audit', label: '本地审核日志' }, { k: 'withdrawals', label: '提现审核' },
  { k: 'disputes', label: '纠纷仲裁' }, { k: 'fees', label: '抽佣与手续费台账' },
  { k: 'lbs', label: 'LBS 与地图定位' }, { k: 'update', label: '自动更新' }
]
const tab = ref('stats'), stats = ref({}), risks = ref([]), groups = ref([]), providers = ref([]), origin = ref(''), busy = ref(false), selfCheck = ref(null)
const settingGroup = ref(String(route.query.group || 'membership'))
const currentGroup = computed(() => groups.value.find(g => g.key === settingGroup.value) || groups.value[0] || null)
function openSetting(key) {
  settingGroup.value = key
  tab.value = 'config'
  router.replace({ query: Object.assign({}, route.query, { group: key }) })
  load()
}
const targetId = ref(''), role = ref('seeker'), isAdmin = ref(false)
const cdkCount = ref(1), cdkBatch = ref(''), newCodes = ref([]), cdks = ref([]), audits = ref([]), withdrawals = ref([]), disputes = ref([]), platformFees = ref([])
function feeKindLabel(k) { return { gift_tip: '礼物打赏抽佣', gift_settle: '赠礼结算抽佣', commission_settle: '红娘佣金抽佣', withdraw_fee: '提现手续费' }[k] || k }
const decisionOptions = [{ value: 'uphold', label: '维持约见约定' }, { value: 'refund_full', label: '全额退还约方（仅存量预扣）' }, { value: 'refund_partial', label: '部分退还约方（仅存量预扣）' }]
const resolveDecision = ref('uphold'), refundCredits = ref(1), resolveNote = ref('')
const updInfo = ref({}), updCfg = ref({}), updResult = ref(null), updProgress = ref(null)
const updBusy = ref(false), restartBusy = ref(false)
const lbsBusy = ref(false), lbsCities = ref([]), lbsTest = ref(null), cityQ = ref(''), citySheet = ref(false)
const ossInfo = ref({}), ossBusy = ref(false), ossProbeResult = ref(null)
const probeBusy = ref(false), probeResults = ref({}), probeKeys = ['oss', 'sms', 'map']
const ossProviderLabel = computed(() => ({ local: '本地存储', aliyun: '阿里云 OSS', tencent: '腾讯云 COS' }[ossInfo.value.provider] || ossInfo.value.provider || '—'))
const ossModeLabel = computed(() => ossInfo.value.configured ? (ossInfo.value.synced ? 'OSS 优先已开启' : '云端已配置') : '本地存储兜底')
const cityForm = ref({ code: '', name: '', province: '', py: '', lat: 30.57, lng: 104.07, level: 2, sort: 0, _new: true })
let pollTimer = null
async function load() {
  try {
    if (tab.value === 'stats') {
      stats.value = await api.get('/admin/stats')
      risks.value = (await api.get('/admin/risk-logs')).items || []
    } else if (tab.value === 'config') {
      const r = await api.get('/admin/config')
      groups.value = r.groups || []; origin.value = r.origin
    } else if (tab.value === 'providers') {
      const r = await api.get('/admin/providers')
      providers.value = r.items || []
      ossInfo.value = r.oss || {}
    } else if (tab.value === 'oss') {
      ossInfo.value = await api.get('/admin/oss/status')
    } else if (tab.value === 'cdks') {
      cdks.value = (await api.get('/admin/cdks')).items || []
    } else if (tab.value === 'audit') {
      audits.value = (await api.get('/admin/audit-logs')).items || []
    } else if (tab.value === 'withdrawals') {
      withdrawals.value = (await api.get('/admin/withdrawals')).items || []
    } else if (tab.value === 'disputes') {
      disputes.value = (await api.get('/admin/disputes')).items || []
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
async function saveField(f) {
  if (busy.value) return
  const key = f.key, value = f.value
  const label = (currentGroup.value && currentGroup.value.fields.find(x => x.key === key) || {}).label || key
  busy.value = true
  try { await api.put('/admin/config/' + key, { value }); toast('已保存 ' + label); load() }
  catch (e) { toast(e.message) }
  finally { busy.value = false }
}
async function toggleSwitch(f) {
  if (busy.value) return
  busy.value = true
  const val = f.value === '1' ? '0' : '1'
  try { await api.put('/admin/config/' + f.key, { value: val }); f.value = val; toast('已' + (val === '1' ? '启用' : '关闭') + ' ' + f.label); load() }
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
  try { const r = await api.post('/admin/cdks', { count: cdkCount.value, batch: cdkBatch.value }); newCodes.value = r.codes || []; toast('已生成'); load() }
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
  busy.value = true
  try {
    await api.post('/admin/disputes/' + dp.id + '/resolve', {
      decision: resolveDecision.value,
      refund_credits: resolveDecision.value === 'refund_partial' ? Number(refundCredits.value) : 0,
      note: resolveNote.value
    })
    toast('纠纷裁决已提交，已通知双方')
    resolveNote.value = ''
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
onMounted(load)
onUnmounted(() => clearInterval(pollTimer))
</script>
<style scoped>
.settings-layout { display: flex; align-items: flex-start; gap: 14px; flex-wrap: wrap; }
.settings-nav { width: 210px; flex: 0 0 210px; padding: 8px !important; }
.settings-nav-item { display: block; width: 100%; text-align: left; border: 0; background: transparent; padding: 9px 10px; border-radius: 8px; cursor: pointer; color: inherit; font-size: 14px; }
.settings-nav-item:hover { background: rgba(0, 0, 0, 0.04); }
.settings-nav-item.active { background: var(--t-accent); color: #fff; font-weight: 600; }
.settings-body { flex: 1; min-width: 300px; }
@media (max-width: 720px) {
  .settings-nav { width: 100%; flex: 1 1 100%; display: flex; overflow-x: auto; gap: 4px; }
  .settings-nav-item { width: auto; flex: 0 0 auto; white-space: nowrap; }
}
</style>
