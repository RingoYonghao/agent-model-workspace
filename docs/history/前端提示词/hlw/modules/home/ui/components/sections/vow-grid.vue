<script setup lang="ts">
/**
 * Hero 下方的三条承诺。
 *
 * 三条都必须对应真实能力，不是宣传语：
 * 算法在 packages/domain，推导过程可展开（盘面即推导），结果可导出则尚未实现，
 * 因此第三条只写「本地排列」，不承诺导出。
 */
const VOWS = [
  { title: '算法可查', desc: '干支、节气、五行全部由域层纯函数算出，源码里没有一份写死的盘。' },
  { title: '推导可展开', desc: '四柱来自儒略日与五虎遁、五鼠遁，月柱按节气换，每一步都能复算。' },
  { title: '结果本地排列', desc: '排盘在本机完成，生辰不上传、不留存；后续接解读服务时也不会默认上传。' },
] as const
</script>

<template>
  <ul class="vows">
    <li v-for="vow in VOWS" :key="vow.title" class="vows__item">
      <span class="vows__title">{{ vow.title }}</span>
      <span class="vows__desc">{{ vow.desc }}</span>
    </li>
  </ul>
</template>

<style scoped>
.vows {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 30px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.vows__item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-left: 12px;
  border-left: 1px solid var(--line);
}

.vows__title {
  font-family: var(--serif);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.3px;
}

.vows__desc {
  font-size: 11.5px;
  line-height: 1.75;
  color: var(--ink-3);
}

@media (width <= 960px) {
  .vows {
    grid-template-columns: 1fr;
    gap: 16px;
  }
}
</style>
