<script setup lang="ts">
/**
 * 六爻主页面：起卦（表单 + 方式面板）→ 装卦结果。
 *
 * <p><b>为什么起卦与结果同页</b>：小程序那边是「起卦页 → 结果页」两个页面，
 * 靠 storage 传 3KB 快照；PC 端同页切换可以让用户起完立刻看到盘、不满意直接改一爻再看，
 * 少一次页面跳转。AI 对话与历史仍是独立路由 —— 它们需要整屏空间。</p>
 *
 * <p>左侧菜单由布局壳（PortalShell）提供，本页只管内容区，与八字频道保持同一版心。</p>
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { ArchiveTag } from '@hlw/contracts'

import { getArchive, listArchiveTags } from '@/archive/api'
import ArchiveMetaDialog from '@/archive/meta-dialog.vue'

import { parseArchivedCase, saveLiuYaoCase } from '../../lib/archive'
import { buildLiuYaoChart, MATTER_TYPES, pickYongShen } from '../../lib/chart'
import {
  clearLiuYaoResult,
  readLiuYaoForm,
  readLiuYaoResult,
  writeLiuYaoForm,
  writeLiuYaoResult,
  type LiuYaoForm,
  type LiuYaoResult,
  patchProfileId,
} from '../../lib/context'
import { qiguaDaily } from '../../lib/qigua'
import { YAO, isYang, type QiGuaMethod, type YaoState } from '../../lib/types'
import { BA_GUA, findGua } from '../../lib/gua64'
import LiuYaoPan from '../components/liuyao-pan.vue'
import LiuYaoSummary from '../components/liuyao-summary.vue'
import QiguaPanel from '../components/qigua-panel.vue'

const router = useRouter()
const route = useRoute()

const METHOD_OPTIONS: ReadonlyArray<{ value: QiGuaMethod; label: string; desc: string }> = [
  { value: 'manual', label: '手工指定', desc: '已知六爻阴阳，逐爻选择' },
  { value: 'coins', label: '铜钱摇卦', desc: '三枚铜钱摇六次，最正统' },
  { value: 'time', label: '时间起卦', desc: '以年月日时取数成卦' },
  { value: 'number', label: '数理起卦', desc: '报三个数定动爻' },
]

function nowText(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

/** `YYYY-MM-DDTHH:mm` → `YYYY-MM-DD HH:mm`（装卦的历法解析只认后者） */
function toCastDate(local: string): string {
  return local.replace('T', ' ').slice(0, 16)
}

const restored = readLiuYaoResult()
const restoredForm = readLiuYaoForm()

const form = reactive<LiuYaoForm>(
  restoredForm ?? {
    name: '',
    gender: 'male',
    matter: '',
    matterType: '特殊杂占',
    method: 'manual',
    date: toCastDate(nowText()),
  },
)

const castAt = ref(nowText())
const yaos = ref<YaoState[]>([
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
])
const detail = ref<string[]>([])
const result = ref<LiuYaoResult | null>(restored)

const error = ref('')
const loading = ref(false)
/** 保存案例：成功记 id，按钮据此变成「已保存」（重复点只会多写一条重复档案） */
const savedId = ref('')
const saving = ref(false)
const saveError = ref('')

/**
 * 占事大类/小类：优先用后端标签字典（门类 5），取不到再回退内置五项。
 *
 * <p>字典是运营维护的（`archive_tag`，六爻的 id 前缀 `ly-`），随时可能增删改名；
 * 写死五项会在字典变更后让用户选不到新类目。回退存在的意义是「后端没起来 /
 * 没登录也能起卦」—— 起卦本身不依赖后端。</p>
 */
const matterCategories = ref<string[]>([...MATTER_TYPES])
const matterSubTypes = ref<string[]>([])
const tagDictionary = ref<ArchiveTag[]>([])
const metaOpen = ref(false)

/** 当前大类对应的小类（接口已按 sort 排好，不重排） */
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
  // 小程序的口径是「选了大类就默认选第一个小类」，避免出现「大类有值、小类空」的半选态
  form.matterSubType = subs[0] ?? ''
}

async function loadTagDictionary(): Promise<void> {
  try {
    const all = await listArchiveTags(5)
    tagDictionary.value = all
    const categories = all
      .filter((tag) => tag.scope === 1 && tag.type === 1 && tag.divinationType === 5)
      .map((tag) => tag.name)
    if (categories.length > 0) {
      matterCategories.value = categories
      // 当前值不在新选项里时落到第一项，否则下拉会显示空白
      if (!categories.includes(form.matterType)) {
        form.matterType = categories[0] ?? form.matterType
      }
    }
    syncSubTypes()
  } catch {
    // 未登录或后端未启动：保留内置五项，起卦功能不受影响
  }
}

/** 标签弹层确认：只改档案维度，不触发重装（用神看大类，不看标签） */
function applyMeta(value: {
  tagIds: string[]
  tagNames: string[]
  groupName: string
  remark: string
}): void {
  form.tagIds = value.tagIds
  form.tagNames = value.tagNames
  form.groupName = value.groupName
  form.remark = value.remark
  writeLiuYaoForm({ ...form })
}

/** 每日一卦：与用户何时打开无关，固定当天 00:00 起卦 */
const dailyPreview = computed(() => {
  const gua = qiguaDaily(new Date())
  const found = findGua(gua.yaos.map(isYang))
  return found?.name ?? ''
})

/** 实时卦名（起卦面板已算过，这里只用于主按钮上的一句确认） */
const currentGuaName = computed(() => {
  const gua = findGua(yaos.value.map(isYang))
  if (!gua) return ''
  const moving = yaos.value.filter((y) => y === YAO.LAO_YIN || y === YAO.LAO_YANG).length
  return `${BA_GUA[gua.upper].name}上 ${BA_GUA[gua.lower].name}下 · ${gua.name}${moving > 0 ? `（${moving} 动）` : '（静卦）'}`
})

/** 用神提示：与装卦用的是同一个函数，避免「提示说妻财、盘面写官鬼」 */
const yongShenHint = computed(() => pickYongShen(form.matterType, form.gender))

/** 档案维度入口的一句摘要（没填就提示去填） */
const metaSummary = computed(() => {
  const tags = form.tagNames?.length ?? 0
  if (tags === 0 && (form.groupName ?? '') === '' && (form.remark ?? '') === '') {
    return '标签 / 分组 / 备注（可选）'
  }
  return `标签 / 分组 / 备注（已选 ${tags} 个标签）`
})

/** 摇卦未摇满就点排盘会得到一张「半静卦」，必须在入口拦住 */
const coinsIncomplete = computed(() => form.method === 'coins' && detail.value[0]?.startsWith('已摇') === true && !detail.value[0].includes('6 爻'))

function submit(): void {
  error.value = ''
  if (form.matter.trim() === '') {
    error.value = '请先写下所占之事'
    return
  }
  if (coinsIncomplete.value) {
    error.value = '铜钱摇卦需要摇满六爻'
    return
  }
  loading.value = true
  try {
    const castDate = toCastDate(castAt.value)
    form.date = castDate
    writeLiuYaoForm({ ...form })

    const chart = buildLiuYaoChart(
      yaos.value,
      form.method,
      castDate,
      form.matterType,
      form.gender,
    )
    const payload: LiuYaoResult = {
      chart,
      form: { ...form },
      yaos: [...yaos.value],
      detail: [...detail.value],
    }
    writeLiuYaoResult(payload)
    result.value = payload
  } catch (e) {
    error.value = e instanceof Error ? e.message : '排盘失败'
  } finally {
    loading.value = false
  }
}

/** 改选占事类型：用同一组爻重装，不重新起卦 */
function changeMatterType(value: string): void {
  if (result.value === null) return
  form.matterType = value
  try {
    const chart = buildLiuYaoChart(
      result.value.yaos,
      result.value.form.method,
      result.value.form.date,
      value,
      result.value.form.gender,
    )
    const payload: LiuYaoResult = { ...result.value, chart, form: { ...result.value.form, matterType: value } }
    writeLiuYaoResult(payload)
    result.value = payload
  } catch (e) {
    error.value = e instanceof Error ? e.message : '重排失败'
  }
}

/** 用每日一卦直接排盘：填好爻与方式后走同一条提交路径 */
function useDaily(): void {
  const gua = qiguaDaily(new Date())
  form.method = 'daily'
  form.matterType = form.matterType || '特殊杂占'
  yaos.value = gua.yaos
  detail.value = gua.detail
  castAt.value = nowText()
  if (form.matter.trim() === '') form.matter = '今日运势'
  submit()
}

function resetCast(): void {
  result.value = null
  savedId.value = ''
  saveError.value = ''
  writeLiuYaoForm({ ...form })
  clearLiuYaoResult()
}

/** 存案例：走应用级档案接口，门类 5（六爻） */
async function handleSave(): Promise<void> {
  if (result.value === null || saving.value || savedId.value !== '') return
  saving.value = true
  saveError.value = ''
  try {
    savedId.value = await saveLiuYaoCase(result.value)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

function goChat(): void {
  // 把档案 id 写进快照：解读页的「保存解读」靠它挂到同一条档案上。
  // 未保存时写空串，顺带覆盖上一次的 id，避免新卦存进上一卦的档案
  patchProfileId(savedId.value)
  void router.push('/liuyao/chat')
}

function goHistory(): void {
  void router.push('/liuyao/history')
}

/**
 * 档案页「回看」跳进来（`?archive=<id>`）：按存档原样还原，不重新装卦。
 *
 * <p>失败只提示不跳走 —— 用户是从档案页点进来的，直接踢回列表会让人不知道发生了什么。</p>
 */
onMounted(async () => {
  void loadTagDictionary()
  const archiveId = route.query.archive
  if (typeof archiveId !== 'string' || archiveId === '') return
  try {
    const profile = await getArchive(archiveId)
    const restoredCase = parseArchivedCase(profile)
    if (restoredCase === null) {
      error.value = '这条档案是旧版本存的，盘面结构已变化，无法回看。'
      return
    }
    writeLiuYaoForm(restoredCase.form)
    writeLiuYaoResult(restoredCase)
    Object.assign(form, restoredCase.form)
    castAt.value = restoredCase.form.date.replace(' ', 'T')
    yaos.value = [...restoredCase.yaos]
    detail.value = [...(restoredCase.detail ?? [])]
    result.value = restoredCase
    savedId.value = profile.id
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取档案失败'
  }
})
</script>

<template>
  <section class="ly">
    <header class="ly__head">
      <p class="ly__eyebrow">六爻 · 纳甲筮法</p>
      <h1 class="ly__title">六爻起卦</h1>
      <p class="ly__lead">
        一卦六爻，以用神与动爻断当下之事的吉凶与应期。装卦（纳甲、六亲、六神、世应、伏神）在前端完成，
        四柱与农历取公共历法，与小程序同源。
      </p>
    </header>

    <div class="ly__daily">
      <div>
        <p class="ly__daily-label">每日一卦</p>
        <p class="ly__daily-name">{{ dailyPreview }}</p>
      </div>
      <button class="ly__daily-btn" type="button" @click="useDaily">以此卦排盘 ›</button>
    </div>

    <form class="ly__form" @submit.prevent="submit">
      <fieldset class="ly__field">
        <legend class="ly__legend">问卦人</legend>
        <div class="ly__row">
          <label class="ly__control ly__control--grow">
            <span>姓名（可留空）</span>
            <input v-model="form.name" type="text" maxlength="20" placeholder="如：张三" />
          </label>
          <div class="ly__control">
            <span>性别（决定情感婚恋的用神）</span>
            <div class="ly__seg">
              <button
                type="button"
                class="ly__seg-btn"
                :class="{ 'is-on': form.gender === 'male' }"
                @click="form.gender = 'male'"
              >
                男
              </button>
              <button
                type="button"
                class="ly__seg-btn"
                :class="{ 'is-on': form.gender === 'female' }"
                @click="form.gender = 'female'"
              >
                女
              </button>
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset class="ly__field">
        <legend class="ly__legend">所占之事</legend>
        <div class="ly__row">
          <label class="ly__control">
            <span>占事大类（决定用神）</span>
            <select v-model="form.matterType" class="ly__select" @change="syncSubTypes">
              <option v-for="item in matterCategories" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
          <label v-if="matterSubTypes.length > 0" class="ly__control">
            <span>细分类</span>
            <select v-model="form.matterSubType" class="ly__select">
              <option v-for="item in matterSubTypes" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
        </div>
        <label class="ly__control">
          <span>具体所问（必填，写得越具体，解读越有针对性）</span>
          <textarea
            v-model="form.matter"
            rows="3"
            maxlength="200"
            placeholder="如：本月能否谈成这笔合作？"
          />
        </label>
        <p class="ly__hint">用神：{{ yongShenHint }}（改大类即时生效，不必重新起卦）</p>

        <div class="ly__meta">
          <button class="ly__meta-btn" type="button" @click="metaOpen = true">{{ metaSummary }}</button>
          <span v-if="form.groupName" class="ly__meta-chip">分组 · {{ form.groupName }}</span>
          <span v-for="name in form.tagNames ?? []" :key="name" class="ly__meta-chip">{{ name }}</span>
          <span v-if="form.remark" class="ly__meta-remark">{{ form.remark }}</span>
        </div>
      </fieldset>

      <fieldset class="ly__field">
        <legend class="ly__legend">起卦方式</legend>
        <div class="ly__methods">
          <button
            v-for="option in METHOD_OPTIONS"
            :key="option.value"
            type="button"
            class="ly__method"
            :class="{ 'is-on': form.method === option.value }"
            @click="form.method = option.value"
          >
            <b>{{ option.label }}</b>
            <span>{{ option.desc }}</span>
          </button>
        </div>

        <QiguaPanel v-model:yaos="yaos" v-model:detail="detail" :method="form.method" />

        <label class="ly__control ly__control--time">
          <span>起卦时刻（决定日建、六神与旬空）</span>
          <input v-model="castAt" type="datetime-local" />
        </label>
      </fieldset>

      <p v-if="error !== ''" class="ly__error">{{ error }}</p>

      <div class="ly__actions">
        <button class="ly__submit" type="submit" :disabled="loading">
          {{ loading ? '排盘中…' : '排盘' }}
        </button>
        <span class="ly__preview">{{ currentGuaName }}</span>
      </div>
    </form>

    <template v-if="result !== null">
      <div class="ly__result-head">
        <h2 class="ly__result-title">排盘结果</h2>
        <div class="ly__result-actions">
          <button class="ly__ghost" type="button" @click="goChat">AI 解卦</button>
          <button class="ly__ghost" type="button" :disabled="saving || savedId !== ''" @click="handleSave">
            {{ savedId !== '' ? '已保存' : saving ? '保存中…' : '保存案例' }}
          </button>
          <button class="ly__ghost" type="button" @click="goHistory">起卦历史</button>
          <button class="ly__ghost" type="button" @click="resetCast">重新起卦</button>
        </div>
      </div>
      <p v-if="saveError !== ''" class="ly__error">{{ saveError }}</p>

      <LiuYaoSummary
        :chart="result.chart"
        :matter-type="result.form.matterType"
        :gender="result.form.gender"
        @change-matter-type="changeMatterType"
      />

      <LiuYaoPan :chart="result.chart" />

      <section class="ly__matter">
        <h3 class="ly__matter-title">所问</h3>
        <p class="ly__matter-text">{{ result.form.matter }}</p>
        <p class="ly__matter-meta">
          {{ result.form.name || '未具名' }} · {{ result.form.gender === 'male' ? '男' : '女' }} ·
          {{ result.form.date }} · 方式 {{ METHOD_OPTIONS.find((m) => m.value === result?.form.method)?.label ?? result.form.method }}
        </p>
        <ul v-if="(result.detail ?? []).length > 0" class="ly__detail">
          <li v-for="(line, index) in result.detail ?? []" :key="index">{{ line }}</li>
        </ul>
      </section>
    </template>

    <p v-else class="ly__empty">尚未排盘。填好所问之事，选一种起卦方式，点「排盘」。</p>

    <ArchiveMetaDialog
      v-if="metaOpen"
      :divination-type="5"
      :initial-tag-ids="form.tagIds ?? []"
      :initial-group-name="form.groupName ?? ''"
      :initial-remark="form.remark ?? ''"
      @confirm="applyMeta"
      @close="metaOpen = false"
    />
  </section>
</template>

<style scoped>
.ly {
  display: flex;
  flex-direction: column;
  gap: 26px;
  max-width: 1040px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.ly__head {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.ly__eyebrow {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.ly__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.ly__lead {
  max-width: 680px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.ly__daily {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 26%, transparent);
  border-radius: 12px;
}

.ly__daily-label {
  margin: 0 0 2px;
  font-size: 11.5px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.ly__daily-name {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.ly__daily-btn {
  padding: 7px 16px;
  font-size: 12.5px;
  color: var(--gold, #c8a24a);
  background: none;
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 45%, transparent);
  border-radius: 999px;
  cursor: pointer;
}

.ly__form {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.ly__field {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 18px 20px 20px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.ly__legend {
  padding: 0 6px;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.ly__row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.ly__control {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ly__control--grow {
  flex: 1 1 240px;
}

.ly__control--time {
  max-width: 300px;
}

.ly__control input,
.ly__control textarea,
.ly__select {
  padding: 9px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.ly__control textarea {
  resize: vertical;
  line-height: 1.7;
}

.ly__control input:focus,
.ly__control textarea:focus,
.ly__select:focus {
  border-color: var(--gold, #c8a24a);
}

.ly__seg {
  display: flex;
  gap: 6px;
}

.ly__seg-btn {
  min-width: 64px;
  padding: 9px 14px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
}

.ly__seg-btn.is-on {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.ly__hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ly__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
}

.ly__meta-btn {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: none;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
  transition: 0.16s;
}

.ly__meta-btn:hover {
  color: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.ly__meta-chip {
  padding: 3px 11px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-radius: 999px;
}

.ly__meta-remark {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.ly__methods {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 10px;
}

.ly__method {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  text-align: left;
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
  cursor: pointer;
  transition: 0.16s;
}

.ly__method b {
  font-size: 13.5px;
  color: var(--ink, #0b0e0d);
}

.ly__method span {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.ly__method.is-on {
  border-color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
}

.ly__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.ly__actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.ly__submit {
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

.ly__submit:disabled {
  opacity: 0.6;
  cursor: default;
}

.ly__preview {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.ly__result-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 26px;
  border-top: 1px solid var(--line, #e4e0d6);
}

.ly__result-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 20px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.ly__result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.ly__ghost {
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

.ly__ghost:hover {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.ly__matter {
  padding: 20px 24px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.ly__matter-title {
  margin: 0 0 8px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  letter-spacing: 0.08em;
}

.ly__matter-text {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.8;
  color: var(--ink, #0b0e0d);
}

.ly__matter-meta {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ly__detail {
  margin: 12px 0 0;
  padding-left: 1.1em;
  font-size: 12px;
  line-height: 1.9;
  color: var(--ink-2, #5c6561);
}

.ly__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .ly {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}

@media (width <= 640px) {
  .ly__methods {
    grid-template-columns: 1fr;
  }

  .ly__daily {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
