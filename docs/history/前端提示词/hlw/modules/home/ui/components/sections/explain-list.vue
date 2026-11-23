<script setup lang="ts">
/**
 * 排盘说明。
 *
 * 每条都对应本工程真正实现（或明确未实现）的能力，避免把「十二宫」「十神」
 * 写成已经能算的。第 Ⅲ 条直说未实现，比含糊其辞更省用户时间。
 */
const ARTICLES = [
  {
    mark: 'Ⅰ',
    title: '一张命盘是怎么排出来的',
    text: '年柱以立春换年，月柱以交节换月，日柱由儒略日取模得出，时柱由五鼠遁从日干推得。四步都不依赖查表，换任何一天都能当场复算。',
  },
  {
    mark: 'Ⅱ',
    title: '四柱、十神与五行强弱',
    text: '当前已实现四柱与五行计数：五行来自天干地支的本气统计。十神、藏干、旺衰与用神尚未实现，页面上也不声称有。',
  },
  {
    mark: 'Ⅲ',
    title: '十二宫与星曜位置',
    text: '属于紫微斗数体系，需要单独的安星规则与星曜表，本工程尚未实现，频道入口因此置灰。',
  },
  {
    mark: 'Ⅳ',
    title: '怎么读一份解读',
    text: '先看日主（日干）与它所代表的五行，再看五行分布是否偏枯，最后才谈格局与取用。前两步可以自己核对，第三步依赖解读服务。',
  },
] as const
</script>

<template>
  <section class="explain">
    <h2 class="explain__title">排盘说明：四柱、五行与推演过程</h2>
    <dl class="explain__list">
      <div v-for="article in ARTICLES" :key="article.mark" class="explain__item">
        <dt class="explain__mark">{{ article.mark }}</dt>
        <dd class="explain__body">
          <span class="explain__head">{{ article.title }}</span>
          <span class="explain__text">{{ article.text }}</span>
        </dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.explain {
  max-width: var(--wrap);
  padding: 34px var(--gutter) 44px;
  margin: 0 auto;
  border-top: 1px solid var(--line);
}

.explain__title {
  margin: 0 0 20px;
  font-family: var(--serif);
  font-size: 21px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.4px;
}

.explain__list {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20px 44px;
  margin: 0;
}

.explain__item {
  display: grid;
  grid-template-columns: 26px 1fr;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.explain__mark {
  font-family: var(--serif);
  font-size: 13px;
  color: var(--gold);
}

.explain__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.explain__head {
  font-family: var(--serif);
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink);
}

.explain__text {
  font-size: 12px;
  line-height: 1.85;
  color: var(--ink-2);
}

@media (width <= 960px) {
  .explain {
    padding: 26px 16px 34px;
  }

  .explain__list {
    grid-template-columns: 1fr;
  }
}
</style>
