<script setup lang="ts">
/**
 * 悬浮「问命师」。
 *
 * 对话服务尚未接入（后端没有对应的问命师接口），这里只保留视觉位置并置灰，
 * 不做一个点了弹「敬请期待」的假按钮。
 */
</script>

<template>
  <div class="fab" title="问命师尚未接入">✦<span>问命师</span></div>
</template>

<style scoped>
.fab {
  position: fixed;
  right: 26px;
  bottom: 26px;
  z-index: 30;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 14px 18px;
  font-family: var(--serif);
  font-size: 12.5px;
  color: var(--gold);
  letter-spacing: 0.5px;
  cursor: not-allowed;
  background: var(--surface);
  border: 1px solid color-mix(in srgb, var(--gold) 45%, transparent);
  border-radius: var(--r-pill);
  box-shadow: var(--shadow-float);
  opacity: 0.75;
}

@media (width <= 960px) {
  .fab {
    right: 14px;
    bottom: 14px;
    padding: 11px 14px;
  }
}
</style>
