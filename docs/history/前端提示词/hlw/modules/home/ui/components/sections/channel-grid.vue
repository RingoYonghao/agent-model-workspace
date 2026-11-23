<script setup lang="ts">
import { computed, defineAsyncComponent, type Component } from 'vue'

import { selectWidgets, type ResolvedWidget } from '@/ui/registry/module-registry'

/**
 * 「诸家经典」插槽宿主。
 *
 * 页面只知道这里有个叫 `home-channel` 的位置，不知道谁往里面放卡片：
 * 卡片由各模块的 manifest.widgets 声明，模块被下架时它的卡片自动消失。
 * 因此首页不需要 import 八字 / 紫微 / 占卜 任何一个域。
 *
 * 清单里的 component 是 `() => Promise<unknown>`（契约层不能依赖 vue），
 * 宿主负责把它包成异步组件；直接交给 `:is` 会被当成函数式组件渲染成
 * `[object Promise]`，这是这里必须包一层的原因。
 */
interface ChannelEntry {
  readonly widget: ResolvedWidget
  readonly render: Component
}

const channels = computed<readonly ChannelEntry[]>(() =>
  selectWidgets('home-channel').map((widget) => ({
    widget,
    render: defineAsyncComponent(widget.component as () => Promise<Component>),
  })),
)
</script>

<template>
  <section v-if="channels.length > 0" class="channels">
    <h2 class="channels__title">诸家经典。同一条古老传承。</h2>
    <p class="channels__sub">同一套干支历法与宫位体系，各有取径。按你此刻的问题挑一门即可。</p>

    <div class="channels__grid">
      <component
        :is="entry.render"
        v-for="entry in channels"
        :key="entry.widget.id"
        v-bind="entry.widget.props"
      />
    </div>
  </section>
</template>

<style scoped>
.channels {
  max-width: var(--wrap);
  padding: 44px var(--gutter) 8px;
  margin: 0 auto;
}

.channels__title {
  margin: 0;
  font-family: var(--serif);
  font-size: clamp(24px, 2.6vw, 33px);
  font-weight: 700;
  color: var(--ink);
  letter-spacing: 0.5px;
}

.channels__sub {
  margin: 10px 0 0;
  font-size: 12.5px;
  color: var(--ink-2);
}

.channels__grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 22px;
  margin-top: 30px;
}

/*
 * 五门术数是奇数张：最后一张铺满整行，否则 2 列网格右下角会空出一格。
 * 用 `:last-child:nth-child(odd)` 而不是写死第 5 个 —— 增删一门术数时这里不用改；
 * 窄屏切成单列后 `span 2` 会被网格自动收敛为 1 列，不需要额外断点。
 *
 * 横幅卡比窄卡宽一倍，插画与正文的尺寸一起放开，
 * 否则右侧就剩一个 104px 的小图标悬在大片留白里。
 */
.channels__grid > :last-child:nth-child(odd) {
  grid-column: span 2;

  --fcard-art: 260px;
  --fcard-art-size: 150px;
  --fcard-desc: 620px;
}

@media (width <= 960px) {
  .channels {
    padding: 32px 16px 8px;
  }

  .channels__grid {
    grid-template-columns: 1fr;
  }
}
</style>
