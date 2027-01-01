<template>
  <div class="ar-timeline">
    <div v-for="(l, i) in logs" :key="l.id || i" class="ar-node">
      <span class="ar-dot" :class="{ 'ar-dot-timeout': l.source === 'timeout' }"></span>
      <div class="ar-body">
        <div class="ar-head">
          <strong>{{ l.node_label || l.node }}</strong>
          <span v-if="l.actor_name" class="muted"> · {{ l.actor_name }}</span>
          <span v-if="l.source === 'timeout'" class="tag">超时兜底</span>
        </div>
        <div v-if="l.detail" class="muted ar-detail">{{ l.detail }}</div>
        <div class="muted ar-time">{{ (l.created_at || '').slice(0, 16).replace('T', ' ') }}</div>
      </div>
    </div>
    <div v-if="!logs.length" class="muted">暂无节点流水</div>
  </div>
</template>
<script setup>
defineProps({ logs: { type: Array, default: () => [] } })
</script>
<style scoped>
.ar-timeline { margin-top: 8px; padding: 8px 10px; background: rgba(0, 0, 0, 0.025); border-radius: 8px; }
.ar-node { position: relative; display: flex; gap: 8px; padding: 5px 0 5px 14px; }
.ar-node + .ar-node { border-top: 1px dashed var(--t-line); }
.ar-dot { position: absolute; left: 0; top: 11px; width: 8px; height: 8px; border-radius: 50%; background: var(--t-accent); }
.ar-dot-timeout { background: #d97706; }
.ar-body { flex: 1; min-width: 0; font-size: 13px; line-height: 1.5; }
.ar-head { font-size: 13px; }
.ar-detail, .ar-time { font-size: 12px; word-break: break-word; }
.ar-time { opacity: 0.75; }
</style>
