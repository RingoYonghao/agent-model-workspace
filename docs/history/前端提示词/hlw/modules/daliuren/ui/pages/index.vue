<script setup lang="ts">
/**
 * 大六壬主页面：起课表单（含四项口径）→ 课盘结果。
 *
 * <p>与奇门的口径面板不同，六壬只有 4 项纯口径开关（涉害取法/涉害寄宫/贵人/昼夜贵），
 * 且默认值全部对齐参考 App，所以面板默认展开、不折叠 —— 全部展开也只有四行，
 * 折叠反而让用户以为「没有口径可选」。</p>
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { ArchiveTag } from '@hlw/contracts'

import { getArchive, listArchiveTags } from '@/archive/api'
import ArchiveMetaDialog from '@/archive/meta-dialog.vue'

import DaliurenPanel from '../components/daliuren-panel.vue'
import { parseArchivedDlr, saveDlrCase } from '../../lib/archive'
import { castDaliuren } from '../../lib/cast'
import {
  DEFAULT_SETTINGS,
  GUIREN_OPTIONS,
  JIANG_NAME,
  SHEHAI_JIGONG_OPTIONS,
  SHEHAI_TAKE_OPTIONS,
  ZHOUYE_OPTIONS,
  ZHI,
  settingsSummary,
} from '../../lib/constants'
import {
  clearDlrResult,
  readDlrForm,
  readDlrResult,
  readDlrSettings,
  writeDlrForm,
  writeDlrResult,
  writeDlrSettings,
  type DlrForm,
  type DlrResult,
  patchDlrProfileId,
} from '../../lib/context'

const router = useRouter()
const route = useRoute()

/** 大六壬门类号 */
const DIVINATION_TYPE = 3

function nowText(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

const restored = readDlrResult()
const restoredForm = readDlrForm()
const savedSettings = readDlrSettings()

const form = reactive<DlrForm>(
  restoredForm ?? {
    name: '',
    gender: 'male',
    matter: '',
    matterType: '特殊杂占',
    date: nowText().replace('T', ' '),
    jiang: '',
    shi: '',
    birthYear: 0,
    trueSolar: false,
    settings: savedSettings ?? { ...DEFAULT_SETTINGS },
  },
)

const castAt = ref(form.date.replace(' ', 'T'))
const result = ref<DlrResult | null>(restored)
const error = ref('')
const loading = ref(false)

const savedId = ref('')
const saving = ref(false)
const saveError = ref('')

const metaOpen = ref(false)
const tagDictionary = ref<ArchiveTag[]>([])
const matterCategories = ref<string[]>([])
const matterSubTypes = ref<string[]>([])

const summary = computed(() => settingsSummary(form.settings))

/* ---------------- 标签字典 ---------------- */

function syncSubTypes(): void {
  const category = tagDictionary.value.find(
    (tag) => tag.scope === 1 && tag.type === 1 && tag.name === form.matterType,
  )
  if (category === undefined) {
    matterSubTypes.value = []
    form.matterSubType = ''
    return
  }
  const subs = tagDictionary.value
    .filter((tag) => tag.type === 2 && tag.parentId === category.id)
    .map((tag) => tag.name)
  matterSubTypes.value = subs
  form.matterSubType = subs[0] ?? ''
}

async function loadTagDictionary(): Promise<void> {
  try {
    const all = await listArchiveTags(DIVINATION_TYPE)
    tagDictionary.value = all
    const categories = all
      .filter((tag) => tag.scope === 1 && tag.type === 1 && tag.divinationType === DIVINATION_TYPE)
      .map((tag) => tag.name)
    if (categories.length > 0) {
      matterCategories.value = categories
      if (!categories.includes(form.matterType)) {
        form.matterType = categories[0] ?? form.matterType
      }
    }
    syncSubTypes()
  } catch {
    // 未登录/后端未启动：起课不依赖后端字典
  }
}

function applyMeta(value: { tagIds: string[]; tagNames: string[]; groupName: string; remark: string }): void {
  form.tagIds = value.tagIds
  form.tagNames = value.tagNames
  form.groupName = value.groupName
  form.remark = value.remark
  writeDlrForm({ ...form })
}

const metaSummary = computed(() => {
  const tags = form.tagNames?.length ?? 0
  if (tags === 0 && (form.groupName ?? '') === '' && (form.remark ?? '') === '') {
    return '标签 / 分组 / 备注（可选）'
  }
  return `标签 / 分组 / 备注（已选 ${tags} 个标签）`
})

/* ---------------- 起课 ---------------- */

async function submit(): Promise<void> {
  error.value = ''
  if (form.matter.trim() === '') {
    error.value = '请先写下所占之事'
    return
  }
  loading.value = true
  try {
    form.date = castAt.value.replace('T', ' ').slice(0, 16)
    writeDlrForm({ ...form })
    writeDlrSettings({ ...form.settings })

    const payload = await castDaliuren({ ...form })
    writeDlrResult(payload)
    result.value = payload
    savedId.value = ''
    saveError.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : '起课失败'
  } finally {
    loading.value = false
  }
}

function resetCast(): void {
  result.value = null
  savedId.value = ''
  saveError.value = ''
  clearDlrResult()
}

async function handleSave(): Promise<void> {
  if (result.value === null || saving.value || savedId.value !== '') return
  saving.value = true
  saveError.value = ''
  try {
    savedId.value = await saveDlrCase(result.value)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  void loadTagDictionary()
  const archiveId = route.query.archive
  if (typeof archiveId !== 'string' || archiveId === '') return
  try {
    const profile = await getArchive(archiveId)
    const restoredCase = parseArchivedDlr(profile)
    if (restoredCase === null) {
      error.value = '这条档案是旧版本存的，盘面结构已变化，无法回看。'
      return
    }
    writeDlrForm(restoredCase.form)
    writeDlrResult({ ...restoredCase, chart: restoredCase.chart })
    Object.assign(form, restoredCase.form)
    castAt.value = restoredCase.form.date.replace(' ', 'T')
    result.value = restoredCase
    savedId.value = profile.id
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取档案失败'
  }
})
</script>

<template>
  <section class="dl">
    <header class="dl__head">
      <p class="dl__eyebrow">大六壬 · 九宗门</p>
      <h1 class="dl__title">大六壬起课</h1>
      <p class="dl__lead">
        以月将加占时起天地盘，四课三传定事之初中末。涉害、贵人、昼夜三处口径各家有别，
        默认口径对齐参考 App，偏离时会在结果页给出提示。
      </p>
    </header>

    <form class="dl__form" @submit.prevent="submit">
      <fieldset class="dl__field">
        <legend class="dl__legend">求测人</legend>
        <div class="dl__row">
          <label class="dl__control dl__control--grow">
            <span>姓名（可留空）</span>
            <input v-model="form.name" type="text" maxlength="20" placeholder="如：张三" />
          </label>
          <div class="dl__control">
            <span>性别（行年顺逆：男顺女逆）</span>
            <div class="dl__seg">
              <button
                type="button"
                class="dl__seg-btn"
                :class="{ 'is-on': form.gender === 'male' }"
                @click="form.gender = 'male'"
              >
                男
              </button>
              <button
                type="button"
                class="dl__seg-btn"
                :class="{ 'is-on': form.gender === 'female' }"
                @click="form.gender = 'female'"
              >
                女
              </button>
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset class="dl__field">
        <legend class="dl__legend">所占之事</legend>
        <div class="dl__row">
          <label class="dl__control">
            <span>占事大类</span>
            <select v-model="form.matterType" class="dl__select" @change="syncSubTypes">
              <option v-for="item in matterCategories" :key="item" :value="item">{{ item }}</option>
              <option v-if="matterCategories.length === 0" value="特殊杂占">特殊杂占</option>
            </select>
          </label>
          <label v-if="matterSubTypes.length > 0" class="dl__control">
            <span>细分类</span>
            <select v-model="form.matterSubType" class="dl__select">
              <option v-for="item in matterSubTypes" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
        </div>
        <label class="dl__control">
          <span>具体所问（必填）</span>
          <textarea v-model="form.matter" rows="3" maxlength="200" placeholder="如：这份工作要不要接？" />
        </label>
        <p class="dl__hint">断课口径：日干为求测人、日支为事体；三传为事之初、中、末。</p>
        <div class="dl__meta">
          <button class="dl__meta-btn" type="button" @click="metaOpen = true">{{ metaSummary }}</button>
          <span v-if="form.groupName" class="dl__meta-chip">分组 · {{ form.groupName }}</span>
          <span v-for="name in form.tagNames ?? []" :key="name" class="dl__meta-chip">{{ name }}</span>
          <span v-if="form.remark" class="dl__meta-remark">{{ form.remark }}</span>
        </div>
      </fieldset>

      <fieldset class="dl__field">
        <legend class="dl__legend">起课时间</legend>
        <div class="dl__row">
          <label class="dl__control dl__control--time">
            <span>起课时刻（占时取时柱地支）</span>
            <input v-model="castAt" type="datetime-local" />
          </label>
          <button class="dl__now" type="button" @click="castAt = nowText()">此刻</button>
          <label class="dl__control">
            <span>月将</span>
            <select v-model="form.jiang" class="dl__select dl__select--short">
              <option value="">自动（按中气换将）</option>
              <option v-for="zhi in ZHI" :key="zhi" :value="zhi">{{ zhi }} · {{ JIANG_NAME[zhi] }}</option>
            </select>
          </label>
          <label class="dl__control dl__control--narrow">
            <span>本命出生年</span>
            <input v-model.number="form.birthYear" type="number" min="1900" max="2100" placeholder="可不填" />
          </label>
        </div>
        <div class="dl__row">
          <label class="dl__control dl__control--grow">
            <span>起课地点（启用真太阳时才参与换算）</span>
            <input v-model="form.place" type="text" maxlength="30" placeholder="如：杭州" />
          </label>
          <label class="dl__control dl__control--narrow">
            <span>经度（东经为正）</span>
            <input v-model.number="form.longitude" type="number" step="0.0001" min="-180" max="180" placeholder="120.15" />
          </label>
        </div>
        <label class="dl__check">
          <input v-model="form.trueSolar" type="checkbox" />
          <span>按地点经度换算真太阳时</span>
        </label>
      </fieldset>

      <fieldset class="dl__field">
        <legend class="dl__legend">
          起课口径
          <span class="dl__summary">{{ summary }}</span>
        </legend>

        <div class="dl__group">
          <p class="dl__group-label">涉害取法</p>
          <div class="dl__chips">
            <button
              v-for="option in SHEHAI_TAKE_OPTIONS"
              :key="option.value"
              type="button"
              class="dl__chip"
              :class="{ 'is-on': form.settings.shehaiTake === option.value }"
              :title="option.hint"
              @click="form.settings.shehaiTake = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="dl__group">
          <p class="dl__group-label">涉害寄宫</p>
          <div class="dl__chips">
            <button
              v-for="option in SHEHAI_JIGONG_OPTIONS"
              :key="option.value"
              type="button"
              class="dl__chip"
              :class="{ 'is-on': form.settings.shehaiJigong === option.value }"
              :title="option.hint"
              @click="form.settings.shehaiJigong = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="dl__group">
          <p class="dl__group-label">贵人选取</p>
          <div class="dl__chips">
            <button
              v-for="option in GUIREN_OPTIONS"
              :key="option.value"
              type="button"
              class="dl__chip"
              :class="{ 'is-on': form.settings.guiren === option.value }"
              :title="option.hint"
              @click="form.settings.guiren = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="dl__group">
          <p class="dl__group-label">昼夜贵</p>
          <div class="dl__chips">
            <button
              v-for="option in ZHOUYE_OPTIONS"
              :key="option.value"
              type="button"
              class="dl__chip"
              :class="{ 'is-on': form.settings.zhouYe === option.value }"
              @click="form.settings.zhouYe = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <button class="dl__reset-settings" type="button" @click="form.settings = { ...DEFAULT_SETTINGS }">
          恢复默认口径
        </button>
      </fieldset>

      <p v-if="error !== ''" class="dl__error">{{ error }}</p>

      <div class="dl__actions">
        <button class="dl__submit" type="submit" :disabled="loading">
          {{ loading ? '起课中…' : '起课' }}
        </button>
        <span class="dl__preview">{{ summary }}</span>
      </div>
    </form>

    <template v-if="result !== null">
      <div class="dl__result-head">
        <h2 class="dl__result-title">{{ result.chart.keti }} · 第 {{ result.chart.ju }} 局</h2>
        <div class="dl__result-actions">
          <!--
          跳转前把档案 id 写进快照：解读页的「保存解读」靠它挂到同一条档案上。
          savedId 为空（还没保存）时写空串 —— 顺带覆盖上一次的 id，
          否则新课会被存进上一课的档案里。
        -->
        <button
          class="dl__ghost"
          type="button"
          @click="
            patchDlrProfileId(savedId);
            router.push('/daliuren/chat')
          "
        >
          AI 断课
        </button>
          <button class="dl__ghost" type="button" :disabled="saving || savedId !== ''" @click="handleSave">
            {{ savedId !== '' ? '已保存' : saving ? '保存中…' : '保存案例' }}
          </button>
          <button class="dl__ghost" type="button" @click="router.push('/daliuren/history')">起课历史</button>
          <button class="dl__ghost" type="button" @click="resetCast">重新起课</button>
        </div>
      </div>
      <p v-if="saveError !== ''" class="dl__error">{{ saveError }}</p>
      <p v-for="warning in result.warnings" :key="warning" class="dl__warning">{{ warning }}</p>

      <DaliurenPanel :chart="result.chart" />

      <section class="dl__matter">
        <h3 class="dl__matter-title">所问</h3>
        <p class="dl__matter-text">{{ result.form.matter }}</p>
        <p class="dl__matter-meta">
          {{ result.form.name || '未具名' }} · {{ result.form.gender === 'male' ? '男' : '女' }} ·
          {{ result.form.date }} · 口径 {{ settingsSummary(result.form.settings) }}
        </p>
      </section>
    </template>

    <p v-else class="dl__empty">尚未起课。填好所问之事与起课时刻，点「起课」。</p>

    <ArchiveMetaDialog
      v-if="metaOpen"
      :divination-type="DIVINATION_TYPE"
      :initial-tag-ids="form.tagIds ?? []"
      :initial-group-name="form.groupName ?? ''"
      :initial-remark="form.remark ?? ''"
      @confirm="applyMeta"
      @close="metaOpen = false"
    />
  </section>
</template>

<style scoped>
.dl {
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 1080px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.dl__head {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.dl__eyebrow {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.dl__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.dl__lead {
  max-width: 720px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.dl__form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.dl__field {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 18px 20px 20px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.dl__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 0 6px;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.dl__summary {
  font-size: 11.5px;
  letter-spacing: 0;
  color: var(--ink-3, #8a908c);
}

.dl__row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
}

.dl__control {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.dl__control--grow {
  flex: 1 1 200px;
}

.dl__control--narrow {
  flex: 0 1 150px;
}

.dl__control--time {
  flex: 0 1 240px;
}

.dl__control input,
.dl__control textarea,
.dl__select {
  padding: 9px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.dl__control textarea {
  resize: vertical;
  line-height: 1.7;
}

.dl__control input:focus,
.dl__control textarea:focus,
.dl__select:focus {
  border-color: var(--gold, #c8a24a);
}

.dl__select--short {
  max-width: 190px;
}

.dl__seg {
  display: flex;
  gap: 6px;
}

.dl__seg-btn {
  min-width: 64px;
  padding: 9px 14px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
}

.dl__seg-btn.is-on {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.dl__now {
  padding: 9px 16px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: color-mix(in srgb, var(--gold, #c8a24a) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 40%, transparent);
  border-radius: 8px;
  cursor: pointer;
}

.dl__check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
}

.dl__hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.dl__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dl__group-label {
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.1em;
  color: var(--ink-2, #5c6561);
}

.dl__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.dl__chip {
  padding: 5px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
  transition: 0.16s;
}

.dl__chip:hover {
  border-color: var(--gold, #c8a24a);
}

.dl__chip.is-on {
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.dl__reset-settings {
  align-self: flex-start;
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  background: none;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
}

.dl__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.dl__meta-btn {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: none;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.dl__meta-btn:hover {
  color: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.dl__meta-chip {
  padding: 3px 11px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-radius: 999px;
}

.dl__meta-remark {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.dl__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.dl__warning {
  margin: 0;
  padding: 8px 14px;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border-radius: 8px;
}

.dl__actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.dl__submit {
  padding: 12px 34px;
  font-family: inherit;
  font-size: 14px;
  letter-spacing: 0.1em;
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 10px;
  cursor: pointer;
}

.dl__submit:disabled {
  opacity: 0.6;
  cursor: default;
}

.dl__preview {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.dl__result-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 24px;
  border-top: 1px solid var(--line, #e4e0d6);
}

.dl__result-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 21px;
  letter-spacing: 0.08em;
  color: var(--gold, #c8a24a);
}

.dl__result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.dl__ghost {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
  transition: 0.16s;
}

.dl__ghost:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.dl__ghost:disabled {
  opacity: 0.55;
  cursor: default;
}

.dl__matter {
  padding: 18px 22px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.dl__matter-title {
  margin: 0 0 8px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.dl__matter-text {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.8;
  color: var(--ink, #0b0e0d);
}

.dl__matter-meta {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.dl__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .dl {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}
</style>
