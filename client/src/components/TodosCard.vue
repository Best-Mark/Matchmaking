<template>
  <div class="card todo-card">
    <div class="row-between">
      <h3 class="title" style="font-size:16px">{{ title }}</h3>
      <span v-if="todos.length" class="todo-badge">{{ todos.length }} 项待办</span>
    </div>
    <div v-if="todos.length" class="muted todo-sub">{{ subtitle }}</div>
    <router-link v-for="t in todos" :key="t.key" :to="t.link" class="todo-item" :class="{ 'todo-high': t.level === 'high' }">
      <span class="todo-dot"></span>
      <div class="todo-body">
        <div class="todo-label">
          <strong>{{ t.label }}</strong>
          <span v-if="t.count > 1" class="todo-count">{{ t.count }}</span>
        </div>
        <div class="muted todo-detail">{{ t.detail }}</div>
      </div>
      <span class="todo-cta">{{ t.cta }} ›</span>
    </router-link>
    <div v-if="!todos.length" class="todo-done">✓ {{ emptyText }}</div>
  </div>
</template>
<script setup>
defineProps({
  todos: { type: Array, default: () => [] },
  title: { type: String, default: '今日待办' },
  subtitle: { type: String, default: '按紧急程度排序，点选即可处理' },
  emptyText: { type: String, default: '当前没有待办事项，一切井井有条' }
})
</script>
<style scoped>
.todo-badge { background: var(--t-accent); color: #fff; border-radius: 999px; padding: 2px 10px; font-size: 12px; }
.todo-sub { font-size: 12px; margin-top: 2px; }
.todo-item { display: flex; align-items: center; gap: 10px; padding: 11px 2px; border-top: 1px solid var(--t-line); color: inherit; text-decoration: none; }
.todo-item:first-of-type { margin-top: 8px; }
.todo-dot { width: 8px; height: 8px; border-radius: 50%; background: #9aa0a6; flex: 0 0 auto; }
.todo-high .todo-dot { background: var(--t-accent); }
.todo-body { flex: 1; min-width: 0; }
.todo-label { font-size: 14px; display: flex; align-items: center; gap: 6px; }
.todo-count { font-size: 11px; color: var(--t-accent); background: rgba(166, 43, 43, 0.08); border-radius: 999px; padding: 1px 7px; }
.todo-detail { font-size: 12px; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.todo-cta { font-size: 12px; color: var(--t-accent); white-space: nowrap; }
.todo-done { margin-top: 10px; padding: 14px 8px; text-align: center; color: #6b7280; font-size: 13px; background: rgba(0, 0, 0, 0.025); border-radius: 8px; }
</style>
