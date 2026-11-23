<script setup lang="ts">
import AskFab from '../../components/sections/ask-fab.vue'
import ChannelGrid from '../../components/sections/channel-grid.vue'
import ChartHero from '../../components/sections/chart-hero.vue'
import ExplainList from '../../components/sections/explain-list.vue'
import StepFlow from '../../components/sections/step-flow.vue'
import VowGrid from '../../components/sections/vow-grid.vue'

/**
 * 站点首页（C 端门户）内容。
 *
 * 报头历法条、频道导航、页脚与登录弹窗都由应用级门户壳
 * （`ui/components/portal/portal-shell.vue`）提供，本页只负责首页自己的区块：
 * 因此新增或下架一个频道，这里一行都不用改。
 *
 * 频道卡片仍由 registry 的 `home-channel` 插槽填充（ChannelGrid），
 * 新增一门术数也只需在对应模块的 manifest 里登记。
 */
</script>

<template>
  <div>
    <!-- id 供门户壳的「免费排盘」锚点定位，壳不持有页面组件实例 -->
    <section id="chart-hero" class="hero-section">
      <ChartHero />
      <VowGrid class="hero-section__vows" />
      <StepFlow />
    </section>

    <ChannelGrid />
    <ExplainList />
    <AskFab />
  </div>
</template>

<style scoped>
/* 令牌（--paper / --gold-06 / --wrap 等）由门户壳的 .portal 容器提供，这里只写版面 */
.hero-section {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(880px 420px at 80% 6%, var(--gold-06), transparent 70%),
    radial-gradient(640px 340px at 4% 0%, var(--gold-05), transparent 70%);
  border-bottom: 1px solid var(--line);
}

.hero-section__vows {
  max-width: var(--wrap);
  padding: 0 var(--gutter) 30px;
  margin: 0 auto;
}

@media (width <= 960px) {
  .hero-section__vows {
    padding-bottom: 24px;
  }
}
</style>
