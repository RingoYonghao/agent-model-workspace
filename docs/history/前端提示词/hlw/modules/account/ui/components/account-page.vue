<script setup lang="ts">
/**
 * 账户页的内容容器：标题 + 一句话说明 + 正文插槽。
 *
 * <p><b>为什么抽出来</b>：三个账户页（档案 / 记录 / 收藏）的头部完全一样，
 * 各写一遍的话，标题字号、左右内边距、与侧栏的对齐迟早会各说各话。
 * 这里把「账户页长什么样」定死一处，页面只填内容。</p>
 *
 * <p>内边距与频道占位页（`.uc`）对齐：左侧只留 32，因为容器与侧栏之间
 * 已经有 32 的 gap；右侧留 gutter，作为正文到视口边缘的呼吸位。</p>
 */
defineProps<{
  title: string
  /** 标题下的一句话说明；不传则不占位 */
  lead?: string
}>()
</script>

<template>
  <section class="ap">
    <header class="ap__head">
      <h1 class="ap__title">{{ title }}</h1>
      <p v-if="lead !== undefined && lead !== ''" class="ap__lead">{{ lead }}</p>
    </header>

    <slot />
  </section>
</template>

<style scoped>
.ap {
  /* 与频道页同一档阅读宽度：再宽一行字就太长，账户页也不需要更宽的表单 */
  max-width: 900px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.ap__head {
  padding-bottom: 28px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.ap__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.01em;
}

.ap__lead {
  max-width: 560px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

@media (width <= 960px) {
  .ap {
    padding: 40px 16px 72px;
  }

  .ap__title {
    font-size: 24px;
  }
}
</style>
