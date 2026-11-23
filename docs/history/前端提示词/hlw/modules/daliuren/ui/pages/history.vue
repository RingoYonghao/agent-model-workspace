<script setup lang="ts">
/**
 * 大六壬起课历史（档案门类 2）。
 *
 * <p>只列已保存的案例：PC 端没有「起局即建档」的草稿机制，用户不点保存就不写档案；
 * 传 `draft: true` 只会让列表混进一堆没存过的盘。</p>
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { ArchiveProfile } from '@hlw/contracts'

import { listArchives } from '@/archive/api'

import { parseArchivedDlr } from '../../lib/archive'
import { writeDlrForm, writeDlrResult } from '../../lib/context'

const router = useRouter()

const items = ref<ArchiveProfile[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const notice = ref('')

function formatTime(timestamp: number | undefined): string {
  if (timestamp === undefined) return '—'
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const page = await listArchives({ divinationType: 3, pageNo: 1, pageSize: 30 })
    items.value = page.list
    total.value = page.total
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取历史失败'
  } finally {
    loading.value = false
  }
}

function open(profile: ArchiveProfile): void {
  const restored = parseArchivedDlr(profile)
  if (restored === null) {
    notice.value = '这条记录是旧版本存的，盘面结构已变化，无法回看。'
    return
  }
  writeDlrForm(restored.form)
  writeDlrResult(restored)
  void router.push('/daliuren')
}

onMounted(load)
</script>

<template>
  <section class="dh">
    <header class="dh__head">
      <div>
        <p class="dh__eyebrow">大六壬 · 案例库</p>
        <h1 class="dh__title">起课历史</h1>
        <p class="dh__sub">共 {{ total }} 例已保存的课。点条目回看当时的盘面。</p>
      </div>
      <div class="dh__actions">
        <button class="dh__ghost" type="button" @click="router.push('/daliuren')">去起课</button>
        <button class="dh__ghost" type="button" :disabled="loading" @click="load">刷新</button>
      </div>
    </header>

    <p v-if="error !== ''" class="dh__error">{{ error }}</p>
    <p v-if="notice !== ''" class="dh__notice">{{ notice }}</p>
    <p v-if="loading" class="dh__empty">读取中…</p>

    <ul v-else-if="items.length > 0" class="dh__list">
      <li v-for="item in items" :key="item.id">
        <button class="dh__card" type="button" @click="open(item)">
          <span class="dh__name">{{ item.name || '未具名' }}</span>
          <span class="dh__matter">{{ item.matter || '未写所问' }}</span>
          <span class="dh__meta">
            {{ item.inputMethod || 'time' }} · {{ formatTime(item.createTime) }}
          </span>
        </button>
      </li>
    </ul>

    <p v-else class="dh__empty">还没有保存过案例。排完盘后点「保存案例」即可留档。</p>
  </section>
</template>

<style scoped>
.dh {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 880px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.dh__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.dh__eyebrow {
  margin: 0 0 8px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.dh__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 26px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.dh__sub {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.dh__actions {
  display: flex;
  gap: 10px;
}

.dh__ghost {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.dh__ghost:hover {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.dh__list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dh__card {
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

.dh__card:hover {
  border-color: var(--gold, #c8a24a);
}

.dh__name {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.dh__matter {
  font-size: 13px;
  color: var(--ink-2, #5c6561);
}

.dh__meta {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.dh__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.dh__notice {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border-radius: 8px;
}

.dh__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .dh {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}
</style>
