<script setup lang="ts">
/**
 * 三步流程：填时间 → 排四柱 → 读解读。
 *
 * 第三步「解读」目前只有四柱与五行，十神、旺衰尚未实现，
 * 因此文案限定在「看得懂的部分」，不承诺还没算出来的内容。
 */
const STEPS = [
  { index: '01', title: '填出生时间', desc: '公历日期与时辰，两栏就够' },
  { index: '02', title: '排出一张四柱盘', desc: '年、月、日、时四柱与五行分布当场算出' },
  { index: '03', title: '读得懂的部分', desc: '先看日主与五行多寡，解读能力仍在接入' },
] as const
</script>

<template>
  <ol class="flow">
    <li v-for="step in STEPS" :key="step.index" class="flow__step">
      <span class="flow__index">{{ step.index }}</span>
      <span class="flow__body">
        <span class="flow__title">{{ step.title }}</span>
        <span class="flow__desc">{{ step.desc }}</span>
      </span>
    </li>
  </ol>
</template>

<style scoped>
.flow {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  max-width: var(--wrap);
  padding: 22px var(--gutter);
  margin: 0 auto;
  list-style: none;
  border-top: 1px solid var(--line);
}

.flow__step {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding-right: 24px;
  border-right: 1px solid var(--line);
}

.flow__step:last-child {
  border-right: none;
}

.flow__step + .flow__step {
  padding-left: 24px;
}

.flow__index {
  font-family: var(--serif);
  font-size: 12px;
  color: var(--gold);
  letter-spacing: 0.5px;
}

.flow__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.flow__title {
  font-family: var(--serif);
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.flow__desc {
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-3);
}

@media (width <= 960px) {
  .flow {
    grid-template-columns: 1fr;
    gap: 16px;
    padding: 18px 16px;
  }

  .flow__step {
    padding-right: 0;
    border-right: none;
  }

  .flow__step + .flow__step {
    padding-left: 0;
  }
}
</style>
