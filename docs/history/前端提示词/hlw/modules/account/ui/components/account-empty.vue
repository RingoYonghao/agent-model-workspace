<script setup lang="ts">
import { RouterLink } from 'vue-router'

/**
 * 账户页的空状态。
 *
 * <p><b>为什么不写成「页面建设中」</b>：排盘记录与收藏的<b>页面</b>已经做完了，
 * 没做的是它们背后的数据源。对用户来说正确的说法是「这里现在还没有东西」，
 * 并告诉他怎么才会有 —— 而不是一句笼统的免责声明。</p>
 *
 * <p>图形是纯装饰（aria-hidden）：一块实心色块会造成「这里有内容」的误读，
 * 所以用空心圆环，暗示「盘子还在，只是还没盛东西」。</p>
 */
defineProps<{
  title: string
  hint: string
  ctaText: string
  ctaTo: string
}>()
</script>

<template>
  <div class="es">
    <span class="es__mark" aria-hidden="true" />
    <p class="es__title">{{ title }}</p>
    <p class="es__hint">{{ hint }}</p>
    <RouterLink class="es__cta" :to="ctaTo">{{ ctaText }}</RouterLink>
  </div>
</template>

<style scoped>
.es {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  /* 头部有 28 的 padding-bottom，这里再给 40，空状态才不会贴着分隔线 */
  padding-top: 40px;
}

.es__mark {
  display: block;
  width: 44px;
  height: 44px;
  margin-bottom: 20px;
  /* 圆环用边框画：金色太亮会像「加载中」，用分隔线色 + 稍粗一点才看得出形状 */
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 50%;
  box-shadow: inset 0 0 0 6px var(--paper, #faf9f6);
}

.es__title {
  margin: 0 0 10px;
  font-size: 15px;
  color: var(--ink, #0b0e0d);
}

.es__hint {
  max-width: 460px;
  margin: 0 0 24px;
  font-size: 13px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.es__cta {
  display: inline-flex;
  align-items: center;
  padding: 9px 22px;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  text-decoration: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  transition:
    border-color 0.15s ease,
    color 0.15s ease;
}

.es__cta:hover {
  color: var(--vermilion, #c0453a);
  border-color: var(--gold, #c8a24a);
}
</style>
