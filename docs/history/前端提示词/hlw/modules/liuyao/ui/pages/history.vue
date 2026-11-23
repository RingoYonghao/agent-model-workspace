<script setup lang="ts">
/**
 * 六爻起卦历史（档案门类 5）。
 *
 * <p><b>只列已保存的案例</b>：小程序那边会连草稿一起列出（`draft: true`），
 * 因为它的「看一眼」也会建档；PC 端只有用户主动点「保存案例」才写档案，
 * 把 `draft` 传成 true 只会让列表混进一堆「没存过的盘」。</p>
 *
 * <p>点条目是「回看」而不是「重算」：把档案里的盘面原样还原到主页面 ——
 * 见 `lib/archive.ts` 的「存档即所见」。</p>
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { ArchiveProfile } from '@hlw/contracts'

import { listArchives } from '@/archive/api'

import { formatDate, parseArchivedCase } from '../../lib/archive'
import { writeLiuYaoResult, writeLiuYaoForm } from '../../lib/context'

const router = useRouter()

const items = ref<ArchiveProfile[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const notice = ref('')

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const page = await listArchives({ divinationType: 5, pageNo: 1, pageSize: 30 })
    items.value = page.list
    total.value = page.total
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取历史失败'
  } finally {
    loading.value = false
  }
}

function open(profile: ArchiveProfile): void {
  const restored = parseArchivedCase(profile)
  if (restored === null) {
    notice.value = '这条记录是旧版本存的，盘面结构已变化，无法回看。'
    return
  }
  writeLiuYaoForm(restored.form)
  writeLiuYaoResult(restored)
  void router.push('/liuyao')
}

onMounted(load)
</script>

<template>
  <section class="lh">
    <header class="lh__head">
      <div>
        <p class="lh__eyebrow">六爻 · 案例库</p>
        <h1 class="lh__title">起卦历史</h1>
        <p class="lh__sub">共 {{ total }} 例已保存的卦。点条目回看当时的盘面。</p>
      </div>
      <div class="lh__actions">
        <button class="lh__ghost" type="button" @click="router.push('/liuyao')">去起卦</button>
        <button class="lh__ghost" type="button" :disabled="loading" @click="load">刷新</button>
      </div>
    </header>

    <p v-if="error !== ''" class="lh__error">{{ error }}</p>
    <p v-if="notice !== ''" class="lh__notice">{{ notice }}</p>
    <p v-if="loading" class="lh__empty">读取中…</p>

    <ul v-else-if="items.length > 0" class="lh__list">
      <li v-for="item in items" :key="item.id" class="lh__item">
        <button class="lh__card" type="button" @click="open(item)">
          <span class="lh__name">{{ item.name || '未具名' }}</span>
          <span class="lh__matter">{{ item.matter || '未写所问' }}</span>
          <span class="lh__meta">
            {{ item.inputMethod || '手动' }} · {{ item.createTime ? formatDate(item.createTime) : '—' }}
          </span>
        </button>
      </li>
    </ul>

    <p v-else class="lh__empty">还没有保存过案例。排完盘后点「保存案例」即可留档。</p>
  </section>
</template>

<style scoped>
.lh {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 880px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.lh__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.lh__eyebrow {
  margin: 0 0 8px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.lh__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 26px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.lh__sub {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.lh__actions {
  display: flex;
  gap: 10px;
}

.lh__ghost {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.lh__ghost:hover {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.lh__list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.lh__card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 16px 20px;
  font-family: inherit;
  text-align: left;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
  cursor: pointer;
  transition: 0.16s;
}

.lh__card:hover {
  border-color: var(--gold, #c8a24a);
}

.lh__name {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.lh__matter {
  font-size: 13px;
  color: var(--ink-2, #5c6561);
}

.lh__meta {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.lh__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.lh__notice {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border-radius: 8px;
}

.lh__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .lh {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}
</style>
