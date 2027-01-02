<template>
  <div class="page">
    <div class="row-between" style="align-items:center;gap:10px">
      <h2 class="title">性格测试 · 相处偏好</h2>
      <router-link to="/me" class="btn btn-sm btn-ghost">‹ 返回</router-link>
    </div>
    <div v-if="!enabled" class="card muted">性格测试暂未开放，可稍后再来看看</div>
    <template v-else>
      <div class="muted" style="margin-bottom:12px;line-height:1.7">
        通过日常相处场景了解彼此的沟通、分歧与生活节奏偏好。仅作交流参考，不构成心理评估或匹配承诺；单题答案只有自己可见，双方完成同一主题并解锁资料后才会展示契合对照。
      </div>
      <div v-if="loading" class="empty">加载中…</div>
      <template v-else-if="activeTheme && !completedActive">
        <div class="card">
          <div class="row-between">
            <h3 class="title" style="font-size:17px">{{ activeTheme.title }}</h3>
            <span class="tag">{{ answeredCount }} / {{ activeTheme.questions.length }} 题</span>
          </div>
          <div class="muted" style="margin-top:4px">{{ activeTheme.subtitle }}</div>
          <p style="margin:8px 0 0">{{ activeTheme.description }}</p>
        </div>
        <div v-for="(q, qi) in activeTheme.questions" :key="q.id" class="card">
          <div style="font-weight:600">{{ qi + 1 }}. {{ q.text }}</div>
          <div style="margin-top:10px">
            <button v-for="op in q.options" :key="op.key" class="btn btn-sm"
              :class="answers[q.id] === op.key ? '' : 'btn-ghost'"
              style="display:block;width:100%;margin-top:6px;text-align:left;white-space:normal;min-height:38px;padding:8px 12px"
              @click="answers[q.id] = op.key">{{ op.label }}</button>
          </div>
        </div>
        <button class="btn" style="width:100%" :disabled="busy || answeredCount < activeTheme.questions.length"
          @click="submit">{{ busy ? '提交中…' : (answeredCount < activeTheme.questions.length ? '请完成全部题目' : '提交并生成画像') }}</button>
      </template>
      <div v-if="activeResult" class="card">
        <div class="row-between">
          <h3 class="title" style="font-size:16px">{{ activeResult.title }} · 我的画像</h3>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="startRetake">重新测一次</button>
        </div>
        <div class="muted" style="margin-top:6px">{{ activeResult.summary }}</div>
        <div v-for="ax in activeResult.axes" :key="ax.key" style="margin-top:10px">
          <div class="row-between muted" style="font-size:12px"><span>{{ ax.low }}</span><strong style="color:var(--t-text)">{{ ax.label }}</strong><span>{{ ax.high }}</span></div>
          <div class="axis-bar"><i :style="{ left: (activeResult.profile[ax.key] || 50) + '%' }"></i></div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">已完成的主题</h3>
        <div v-if="!mine.length" class="muted" style="margin-top:8px">还没有测试记录，选择上方主题开始吧</div>
        <div v-for="r in mine" :key="r.theme_id" style="padding:10px 0;border-top:1px solid var(--t-line)">
          <div class="row-between"><strong>{{ r.title }}</strong><span class="muted">{{ r.completed_at.slice(0, 10) }}</span></div>
          <div class="muted" style="margin-top:4px">{{ r.summary }}</div>
        </div>
      </div>
      <div class="card">
        <h3 class="title" style="font-size:16px">题库主题</h3>
        <div v-for="t in themes" :key="t.id" class="row-between muted" style="padding:8px 0;border-top:1px solid var(--t-line);flex-wrap:wrap">
          <span><strong style="color:var(--t-text)">{{ t.title }}</strong> · {{ t.subtitle }}</span>
          <span class="tag" :class="t.active ? '' : 'tag-gray'">{{ t.active ? '当前上线' : '轮换题库' }} · {{ t.completion_count }} 人已完成</span>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { api } from '../api'
const toast = inject('toast')
const enabled = ref(true), themes = ref([]), activeTheme = ref(null), mine = ref([])
const loading = ref(true), busy = ref(false), answers = ref({}), retaking = ref(false)
const activeResult = computed(() => mine.value.find(r => activeTheme.value && r.theme_id === activeTheme.value.id) || null)
const completedActive = computed(() => !!activeResult.value && !retaking.value)
const answeredCount = computed(() => Object.keys(answers.value).length)
async function load() {
  loading.value = true
  try {
    const [ts, ac, mr] = await Promise.all([api.get('/personality/themes'), api.get('/personality/active'), api.get('/personality/mine')])
    enabled.value = ts.enabled !== false
    themes.value = ts.items || []
    activeTheme.value = ac.theme || null
    mine.value = mr.items || []
    answers.value = {}
    retaking.value = false
  } catch (e) { toast(e.message) }
  finally { loading.value = false }
}
function startRetake() { answers.value = {}; retaking.value = true }
async function submit() {
  if (busy.value || !activeTheme.value) return
  busy.value = true
  try {
    const r = await api.post('/personality/submit', { theme_id: activeTheme.value.id, answers: answers.value })
    retaking.value = false
    toast('已生成「' + r.result.title + '」画像')
    await load()
  } catch (e) { toast(e.message) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<style scoped>
.axis-bar { position: relative; height: 6px; margin-top: 6px; border-radius: 999px; background: linear-gradient(90deg, #e8e2de, var(--t-accent-soft), #e8e2de); }
.axis-bar i { position: absolute; top: -4px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: var(--t-accent); border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
</style>
