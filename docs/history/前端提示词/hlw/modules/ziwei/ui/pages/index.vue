<script setup lang="ts">
/**
 * 紫微主页面：起盘表单（生辰 + 口径）→ 十二宫盘。
 *
 * <p>紫微的表单重心与其它术数不同：它不看「起盘时刻」，而看<b>出生时刻</b>，
 * 且出生日期分公历/农历、闰月单独一位、晚子时另有流派。所以时间区比别的模块长。</p>
 *
 * <p>口径四项（闰月法/虚岁/小限/庚干四化）会影响整盘（局不同则十四主星全不同），
 * 必须显式展示、并随档案一起存 —— 回看才能复现同一张盘。</p>
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { ArchiveTag } from '@hlw/contracts'

import { getArchive, listArchiveTags } from '@/archive/api'
import ArchiveMetaDialog from '@/archive/meta-dialog.vue'

import { parseArchivedZiwei, saveZiweiCase } from '../../lib/archive'
import { castZiwei } from '../../lib/cast'
import {
  AGE_BASIS_OPTIONS,
  DEFAULT_SETTINGS,
  GENG_SIHUA_OPTIONS,
  LATE_ZISHI_OPTIONS,
  LEAP_RULE_OPTIONS,
  MINOR_AGE_OPTIONS,
  MUTAGEN_CLASS,
  settingsSummary,
} from '../../lib/constants'
import {
  clearZiweiResult,
  readZiweiForm,
  readZiweiResult,
  readZiweiSettings,
  writeZiweiForm,
  writeZiweiResult,
  writeZiweiSettings,
  type ZiweiForm,
  type ZiweiResult,
  patchZiweiProfileId,
} from '../../lib/context'
import { decadesOf, mutagenMap } from '../../lib/derive'
import {
  SCOPE_STEPS,
  fetchHoroscope,
  toEngineForm,
  type ZiweiHoroscope,
  type ZiweiScopeStep,
} from '../../lib/horoscope'
import type { ZiweiCalendar, ZiweiGender } from '../../lib/types'
import ZiweiPanel from '../components/ziwei-panel.vue'

const router = useRouter()
const route = useRoute()

/** 紫微门类号 */
const DIVINATION_TYPE = 4

const restored = readZiweiResult()
const restoredForm = readZiweiForm()
const savedSettings = readZiweiSettings()

const form = reactive<ZiweiForm>(
  restoredForm ?? {
    name: '',
    gender: '男',
    calendar: 'solar',
    date: '1990-1-1',
    leapMonth: false,
    time: '12:00',
    trueSolar: false,
    matter: '',
    settings: savedSettings ?? { ...DEFAULT_SETTINGS },
  },
)

const result = ref<ZiweiResult | null>(restored)
const error = ref('')
const loading = ref(false)

/** 视图与密度（与小程序一致：默认三合简模式） */
const view = ref<'sanhe' | 'sihua' | 'feixing'>('sanhe')
const density = ref<'simple' | 'full'>('simple')

/* ---------------- 运限（引擎按目标日期现算） ---------------- */

function todayText(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 时辰序号（0=早子、1=丑…11=亥、12=晚子），只影响流时层 */
const TIME_INDEX_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: '早子时' }, { value: 1, label: '丑时' }, { value: 2, label: '寅时' },
  { value: 3, label: '卯时' }, { value: 4, label: '辰时' }, { value: 5, label: '巳时' },
  { value: 6, label: '午时' }, { value: 7, label: '未时' }, { value: 8, label: '申时' },
  { value: 9, label: '酉时' }, { value: 10, label: '戌时' }, { value: 11, label: '亥时' },
  { value: 12, label: '晚子时' },
]

/** 当前时辰 → iztro 的 timeIndex（0=早子、1=丑…11=亥、12=晚子） */
function currentTimeIndex(): number {
  const hour = new Date().getHours()
  // 23 点属晚子（12）；其余按「子时 23-1、丑 1-3…」每两小时一档
  return hour === 23 ? 12 : Math.floor((hour + 1) / 2)
}

const horoDate = ref(todayText())
const horoTimeIndex = ref(currentTimeIndex())
const horoscope = ref<ZiweiHoroscope | null>(null)
const horoLoading = ref(false)
const horoError = ref('')
/** 当前下钻到哪一层（主链不含小限，见 SCOPE_STEPS 注释） */
const activeScope = ref<ZiweiScopeStep>('decadal')

/** 选中层（大限/小限/流年/流月/流日/流时） */
const activeLayer = computed(() => {
  const horo = horoscope.value
  if (horo === null) return undefined
  return horo[activeScope.value]
})

const activeStepLabel = computed(
  () => SCOPE_STEPS.find((step) => step.scope === activeScope.value)?.label ?? '',
)

/** 该层命宫落在哪个本命宫（下标 → 宫名） */
const activeLayerPalace = computed(() => {
  const layer = activeLayer.value
  const chart = result.value?.chart
  if (layer === undefined || chart === undefined) return '—'
  return chart.palaces[layer.index]?.name ?? '—'
})

const activeLayerGz = computed(() => {
  const layer = activeLayer.value
  return layer === undefined ? '' : `${layer.heavenlyStem}${layer.earthlyBranch}`
})

/* ---------------- 小限（与流年并行的另一条年体系） ---------------- */

const ageLayer = computed(() => horoscope.value?.age)

/** 小限落宫（本命宫） */
const agePalace = computed(() => {
  const age = ageLayer.value
  const chart = result.value?.chart
  if (age === undefined || chart === undefined) return undefined
  return chart.palaces[age.index]
})

const agePalaceName = computed(() => agePalace.value?.name ?? '—')

/** 该宫主星（带庙旺），小限看「落宫有什么」比看宫名更有用 */
const agePalaceStars = computed(() => {
  const palace = agePalace.value
  if (palace === undefined) return ''
  if (palace.majorStars.length === 0) return '空宫（借对宫看）'
  return palace.majorStars
    .map((star) => `${star.name}${star.brightness === '' ? '' : `（${star.brightness}）`}`)
    .join('、')
})

/** 流年落宫（用于与小限并列对比） */
const yearlyPalaceName = computed(() => {
  const yearly = horoscope.value?.yearly
  const chart = result.value?.chart
  if (yearly === undefined || chart === undefined) return '—'
  return chart.palaces[yearly.index]?.name ?? '—'
})

async function loadHoroscope(): Promise<void> {
  if (result.value === null) return
  horoLoading.value = true
  horoError.value = ''
  try {
    horoscope.value = await fetchHoroscope(
      toEngineForm(result.value.form),
      horoDate.value,
      horoTimeIndex.value,
    )
  } catch (e) {
    horoscope.value = null
    horoError.value = e instanceof Error ? e.message : '运限计算失败'
  } finally {
    horoLoading.value = false
  }
}

const savedId = ref('')
const saving = ref(false)
const saveError = ref('')

const metaOpen = ref(false)
const tagDictionary = ref<ArchiveTag[]>([])

const summary = computed(() => settingsSummary(form.settings))

const decades = computed(() => (result.value === null ? [] : decadesOf(result.value.chart)))
const mutagens = computed(() => (result.value === null ? [] : mutagenMap(result.value.chart)))

/** 农历才显示闰月与「按农历录入」提示 */
const isLunar = computed(() => form.calendar === 'lunar')

function setCalendar(value: ZiweiCalendar): void {
  if (form.calendar === value) return
  form.calendar = value
  if (value === 'solar') form.leapMonth = false
}

async function loadTagDictionary(): Promise<void> {
  try {
    tagDictionary.value = await listArchiveTags(DIVINATION_TYPE)
  } catch {
    // 未登录/后端未启动：起盘不依赖标签字典
  }
}

function applyMeta(value: { tagIds: string[]; tagNames: string[]; groupName: string; remark: string }): void {
  form.tagIds = value.tagIds
  form.tagNames = value.tagNames
  form.groupName = value.groupName
  form.remark = value.remark
  writeZiweiForm({ ...form })
}

const metaSummary = computed(() => {
  const tags = form.tagNames?.length ?? 0
  if (tags === 0 && (form.groupName ?? '') === '' && (form.remark ?? '') === '') {
    return '标签 / 分组 / 备注（可选）'
  }
  return `标签 / 分组 / 备注（已选 ${tags} 个标签）`
})

async function submit(): Promise<void> {
  error.value = ''
  if (form.date.trim() === '' || form.time.trim() === '') {
    error.value = '请填写出生日期与时间'
    return
  }
  loading.value = true
  try {
    writeZiweiForm({ ...form })
    writeZiweiSettings({ ...form.settings })
    const payload = await castZiwei({ ...form })
    writeZiweiResult(payload)
    result.value = payload
    savedId.value = ''
    saveError.value = ''
    // 运限是「按目标日期现算」的派生视图，起盘后拉一次当天的六层
    await loadHoroscope()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '起盘失败'
  } finally {
    loading.value = false
  }
}

function resetCast(): void {
  result.value = null
  horoscope.value = null
  horoError.value = ''
  savedId.value = ''
  saveError.value = ''
  clearZiweiResult()
}

async function handleSave(): Promise<void> {
  if (result.value === null || saving.value || savedId.value !== '') return
  saving.value = true
  saveError.value = ''
  try {
    savedId.value = await saveZiweiCase(result.value)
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
    const restoredCase = parseArchivedZiwei(profile)
    if (restoredCase === null) {
      error.value = '这条档案是旧版本存的，盘面结构已变化，无法回看。'
      return
    }
    writeZiweiForm(restoredCase.form)
    writeZiweiResult(restoredCase)
    Object.assign(form, restoredCase.form)
    result.value = restoredCase
    savedId.value = profile.id
    // 回看：本命盘用快照、运限按今天重算（运限本来就不落库）
    await loadHoroscope()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取档案失败'
  }
})
</script>

<template>
  <section class="zw-page">
    <header class="zw-page__head">
      <p class="zw-page__eyebrow">紫微斗数 · 十二宫</p>
      <h1 class="zw-page__title">紫微排盘</h1>
      <p class="zw-page__lead">
        以出生时刻定命身宫与五行局，十四主星布十二宫，生年四化定吉凶走向。
        闰月法、虚岁口径、小限取法、庚干四化四处各家有别，默认对齐主流排盘软件。
      </p>
    </header>

    <form class="zw-page__form" @submit.prevent="submit">
      <fieldset class="zw-page__field">
        <legend class="zw-page__legend">命主</legend>
        <div class="zw-page__row">
          <label class="zw-page__control zw-page__control--grow">
            <span>姓名（可留空）</span>
            <input v-model="form.name" type="text" maxlength="20" placeholder="如：张三" />
          </label>
          <div class="zw-page__control">
            <span>性别（定大限顺逆）</span>
            <div class="zw-page__seg">
              <button
                type="button"
                class="zw-page__seg-btn"
                :class="{ 'is-on': form.gender === '男' }"
                @click="form.gender = '男' as ZiweiGender"
              >
                男
              </button>
              <button
                type="button"
                class="zw-page__seg-btn"
                :class="{ 'is-on': form.gender === '女' }"
                @click="form.gender = '女' as ZiweiGender"
              >
                女
              </button>
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset class="zw-page__field">
        <legend class="zw-page__legend">生辰</legend>
        <div class="zw-page__row">
          <div class="zw-page__control">
            <span>历法</span>
            <div class="zw-page__seg">
              <button
                type="button"
                class="zw-page__seg-btn"
                :class="{ 'is-on': form.calendar === 'solar' }"
                @click="setCalendar('solar')"
              >
                公历
              </button>
              <button
                type="button"
                class="zw-page__seg-btn"
                :class="{ 'is-on': form.calendar === 'lunar' }"
                @click="setCalendar('lunar')"
              >
                农历
              </button>
            </div>
          </div>
          <label class="zw-page__control">
            <span>{{ isLunar ? '农历日期（年-月-日）' : '公历日期' }}</span>
            <input v-model="form.date" type="text" placeholder="1990-5-20" />
          </label>
          <label v-if="isLunar" class="zw-page__check">
            <input v-model="form.leapMonth" type="checkbox" />
            <span>闰月</span>
          </label>
          <label class="zw-page__control zw-page__control--narrow">
            <span>出生时间</span>
            <input v-model="form.time" type="time" />
          </label>
        </div>
        <div class="zw-page__row">
          <label class="zw-page__control zw-page__control--grow">
            <span>出生地（启用真太阳时才参与换算）</span>
            <input v-model="form.birthPlace" type="text" maxlength="30" placeholder="如：杭州" />
          </label>
          <label class="zw-page__control zw-page__control--narrow">
            <span>经度（东经为正）</span>
            <input
              v-model.number="form.longitude"
              type="number"
              step="0.0001"
              min="-180"
              max="180"
              placeholder="120.15"
            />
          </label>
        </div>
        <label class="zw-page__check">
          <input v-model="form.trueSolar" type="checkbox" />
          <span>按出生地经度换算真太阳时</span>
        </label>
        <p class="zw-page__hint">
          日期请按「1990-5-20」填写（月日不补零）。农历请切换历法并单独勾选闰月。
        </p>
      </fieldset>

      <fieldset class="zw-page__field">
        <legend class="zw-page__legend">所问之事（可选）</legend>
        <label class="zw-page__control">
          <span>想问的方向（AI 断局会以此为重点）</span>
          <textarea v-model="form.matter" rows="2" maxlength="200" placeholder="如：今年适合换工作吗？" />
        </label>
        <div class="zw-page__meta">
          <button class="zw-page__meta-btn" type="button" @click="metaOpen = true">{{ metaSummary }}</button>
          <span v-if="form.groupName" class="zw-page__meta-chip">分组 · {{ form.groupName }}</span>
          <span v-for="name in form.tagNames ?? []" :key="name" class="zw-page__meta-chip">{{ name }}</span>
          <span v-if="form.remark" class="zw-page__meta-remark">{{ form.remark }}</span>
        </div>
      </fieldset>

      <fieldset class="zw-page__field">
        <legend class="zw-page__legend">
          排盘口径
          <span class="zw-page__summary">{{ summary }}</span>
        </legend>

        <div class="zw-page__group">
          <p class="zw-page__group-label">闰月法</p>
          <div class="zw-page__chips">
            <button
              v-for="option in LEAP_RULE_OPTIONS"
              :key="option.value"
              type="button"
              class="zw-page__chip"
              :class="{ 'is-on': form.settings.leapRule === option.value }"
              :title="option.hint"
              @click="form.settings.leapRule = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="zw-page__group">
          <p class="zw-page__group-label">换限口径（大限按什么换）</p>
          <div class="zw-page__chips">
            <button
              v-for="option in AGE_BASIS_OPTIONS"
              :key="option.value"
              type="button"
              class="zw-page__chip"
              :class="{ 'is-on': form.settings.ageBasis === option.value }"
              :title="option.hint"
              @click="form.settings.ageBasis = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="zw-page__group">
          <p class="zw-page__group-label">小限取法</p>
          <div class="zw-page__chips">
            <button
              v-for="option in MINOR_AGE_OPTIONS"
              :key="option.value"
              type="button"
              class="zw-page__chip"
              :class="{ 'is-on': form.settings.minorAgeBasis === option.value }"
              :title="option.hint"
              @click="form.settings.minorAgeBasis = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="zw-page__group">
          <p class="zw-page__group-label">庚干四化（十干中唯一有分歧的一干）</p>
          <div class="zw-page__chips">
            <button
              v-for="option in GENG_SIHUA_OPTIONS"
              :key="option.value"
              type="button"
              class="zw-page__chip"
              :class="{ 'is-on': form.settings.gengSihua === option.value }"
              :title="option.hint"
              @click="form.settings.gengSihua = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="zw-page__group">
          <p class="zw-page__group-label">晚子时</p>
          <div class="zw-page__chips">
            <button
              v-for="option in LATE_ZISHI_OPTIONS"
              :key="option.value"
              type="button"
              class="zw-page__chip"
              :class="{ 'is-on': form.settings.lateZishi === option.value }"
              @click="form.settings.lateZishi = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <label class="zw-page__check">
          <input v-model="form.settings.applyDst" type="checkbox" />
          <span>按夏令时换算标准时间（1986–1991 中国大陆，钟表时间减 1 小时）</span>
        </label>

        <button class="zw-page__reset-settings" type="button" @click="form.settings = { ...DEFAULT_SETTINGS }">
          恢复默认口径
        </button>
      </fieldset>

      <p v-if="error !== ''" class="zw-page__error">{{ error }}</p>

      <div class="zw-page__actions">
        <button class="zw-page__submit" type="submit" :disabled="loading">
          {{ loading ? '排盘中…' : '排盘' }}
        </button>
        <span class="zw-page__preview">{{ summary }}</span>
      </div>
    </form>

    <template v-if="result !== null">
      <div class="zw-page__result-head">
        <div class="zw-page__view-bar">
          <div class="zw-page__tabs">
            <button
              type="button"
              class="zw-page__tab"
              :class="{ 'is-on': view === 'sanhe' }"
              @click="view = 'sanhe'"
            >
              三合
            </button>
            <button
              type="button"
              class="zw-page__tab"
              :class="{ 'is-on': view === 'sihua' }"
              @click="view = 'sihua'"
            >
              四化
            </button>
            <button
              type="button"
              class="zw-page__tab"
              :class="{ 'is-on': view === 'feixing' }"
              @click="view = 'feixing'"
            >
              飞星
            </button>
          </div>
          <button
            type="button"
            class="zw-page__density"
            @click="density = density === 'simple' ? 'full' : 'simple'"
          >
            {{ density === 'simple' ? '简（杂曜折叠）' : '全（展开杂曜）' }}
          </button>
        </div>
        <div class="zw-page__result-actions">
          <!--
          跳转前把档案 id 写进快照：解读页的「保存解读」靠它挂到同一条档案上。
          savedId 为空（还没保存）时写空串 —— 顺带覆盖上一次的 id，
          否则新盘会被存进上一张盘的档案里。
        -->
        <button
          class="zw-page__ghost"
          type="button"
          @click="
            patchZiweiProfileId(savedId);
            router.push('/ziwei/chat')
          "
        >
          AI 断局
        </button>
          <button class="zw-page__ghost" type="button" :disabled="saving || savedId !== ''" @click="handleSave">
            {{ savedId !== '' ? '已保存' : saving ? '保存中…' : '保存案例' }}
          </button>
          <button class="zw-page__ghost" type="button" @click="router.push('/ziwei/history')">命例库</button>
          <button class="zw-page__ghost" type="button" @click="resetCast">重新排盘</button>
        </div>
      </div>
      <p v-if="saveError !== ''" class="zw-page__error">{{ saveError }}</p>
      <p v-for="warning in result.warnings" :key="warning" class="zw-page__warning">{{ warning }}</p>
      <p v-if="result.degraded === true" class="zw-page__warning">
        这份档案没有记录排盘口径（旧版本存的），已按默认口径显示；若要精确还原当年那张盘，请核对口径后重新排盘。
      </p>

      <ZiweiPanel
        :chart="result.chart"
        :name="result.form.name"
        :view="view"
        :density="density"
        :geng-sihua="result.form.settings.gengSihua"
        :layer="activeLayer"
        :secondary-index="horoscope?.age.index"
        :show-flow="view !== 'feixing'"
      />

      <!-- 运限时间轴：大限 → 小限 → 流年 → 流月 → 流日 → 流时 -->
      <section class="zw-page__card">
        <header class="zw-page__card-head">
          <h3 class="zw-page__card-title">运限时间轴</h3>
          <div class="zw-page__horo-controls">
            <input v-model="horoDate" type="date" class="zw-page__horo-date" @change="loadHoroscope" />
            <select v-model.number="horoTimeIndex" class="zw-page__horo-time" @change="loadHoroscope">
              <option v-for="option in TIME_INDEX_OPTIONS" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <button class="zw-page__ghost" type="button" :disabled="horoLoading" @click="loadHoroscope">
              {{ horoLoading ? '计算中…' : '按此日期重算' }}
            </button>
          </div>
        </header>

        <p v-if="horoError !== ''" class="zw-page__error">{{ horoError }}</p>
        <p v-else-if="horoscope === null" class="zw-page__hint">
          运限由引擎按目标日期现算（不落库）；选好日期后点「按此日期重算」。
        </p>

        <template v-else>
          <div class="zw-page__scopes">
            <button
              v-for="step in SCOPE_STEPS"
              :key="step.scope"
              type="button"
              class="zw-page__scope"
              :class="{ 'is-on': activeScope === step.scope }"
              :title="step.hint"
              @click="activeScope = step.scope"
            >
              <span class="zw-page__scope-label">{{ step.label }}</span>
              <span class="zw-page__scope-gz">
                {{ horoscope[step.scope].heavenlyStem }}{{ horoscope[step.scope].earthlyBranch }}
              </span>
            </button>
          </div>

          <dl class="zw-page__horo-info">
            <div>
              <dt>{{ activeStepLabel }}落宫</dt>
              <dd>{{ activeLayerPalace }}（{{ activeLayerGz }}）</dd>
            </div>
            <div>
              <dt>{{ activeStepLabel }}四化</dt>
              <dd>
                <span
                  v-for="(star, index) in activeLayer?.mutagen ?? []"
                  :key="`${star}-${index}`"
                  class="zw-page__horo-mut"
                >
                  {{ ['禄', '权', '科', '忌'][index] ?? '' }} {{ star }}
                </span>
                <span v-if="(activeLayer?.mutagen ?? []).length === 0" class="zw-page__horo-empty">—</span>
              </dd>
            </div>
            <div>
              <dt>小限虚岁</dt>
              <dd>{{ horoscope.age.nominalAge }}</dd>
            </div>
            <div>
              <dt>目标日 · 时辰</dt>
              <dd>{{ horoscope.targetDate }} · {{ TIME_INDEX_OPTIONS[horoscope.timeIndex]?.label ?? '' }}</dd>
            </div>
          </dl>
          <p class="zw-page__hint">
            上方十二宫已叠加「{{ activeStepLabel }}」的宫名与流耀；小限落宫用虚线框标出（不参与叠加）。
          </p>
        </template>
      </section>

      <!-- 小限：与流年并行的另一条年体系，不放进主链 -->
      <section v-if="horoscope !== null" class="zw-page__card">
        <h3 class="zw-page__card-title">
          小限
          <span class="zw-page__card-note">与流年并行，参照看</span>
        </h3>
        <dl class="zw-page__horo-info">
          <div>
            <dt>虚岁</dt>
            <dd>{{ horoscope.age.nominalAge }}</dd>
          </div>
          <div>
            <dt>小限干支</dt>
            <dd>{{ horoscope.age.heavenlyStem }}{{ horoscope.age.earthlyBranch }}</dd>
          </div>
          <div>
            <dt>小限落宫</dt>
            <dd>{{ agePalaceName }}</dd>
          </div>
          <div>
            <dt>该宫主星</dt>
            <dd>{{ agePalaceStars }}</dd>
          </div>
          <div>
            <dt>今年</dt>
            <dd>流年 {{ yearlyPalaceName }} · 小限 {{ agePalaceName }}</dd>
          </div>
        </dl>
      </section>

      <section class="zw-page__card">
        <h3 class="zw-page__card-title">大限</h3>
        <div class="zw-page__decades">
          <div v-for="decade in decades" :key="decade.index" class="zw-page__decade">
            <span class="zw-page__decade-range">{{ decade.range }}</span>
            <span class="zw-page__decade-gz">{{ decade.stemBranch }}</span>
            <span class="zw-page__decade-palace">{{ decade.palaceName }}</span>
          </div>
        </div>
      </section>

      <section v-if="mutagens.length > 0" class="zw-page__card">
        <h3 class="zw-page__card-title">生年四化</h3>
        <div class="zw-page__mutagens">
          <span v-for="item in mutagens" :key="`${item.star}-${item.mutagen}`" class="zw-page__mutagen">
            <b>{{ item.star }}</b>
            <em :class="MUTAGEN_CLASS[item.mutagen]">{{ item.mutagen }}</em>
            <span class="zw-page__mutagen-palace">入 {{ item.palace }}</span>
          </span>
        </div>
      </section>

      <p class="zw-page__note">
        本命盘是「存档即所见」（回看用快照，不重算）；运限六层由引擎按目标日期现算、不落库，
        所以换日期看流年不会改动这份存档。
      </p>
    </template>

    <p v-else class="zw-page__empty">尚未排盘。填好生辰与口径，点「排盘」。</p>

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
.zw-page {
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 1120px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.zw-page__head {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.zw-page__eyebrow {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.zw-page__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.zw-page__lead {
  max-width: 760px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.zw-page__form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.zw-page__field {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 18px 20px 20px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.zw-page__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 0 6px;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.zw-page__summary {
  font-size: 11.5px;
  letter-spacing: 0;
  color: var(--ink-3, #8a908c);
}

.zw-page__row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
}

.zw-page__control {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.zw-page__control--grow {
  flex: 1 1 200px;
}

.zw-page__control--narrow {
  flex: 0 1 150px;
}

.zw-page__control input,
.zw-page__control textarea {
  padding: 9px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.zw-page__control textarea {
  resize: vertical;
  line-height: 1.7;
}

.zw-page__control input:focus,
.zw-page__control textarea:focus {
  border-color: var(--gold, #c8a24a);
}

.zw-page__seg {
  display: flex;
  gap: 6px;
}

.zw-page__seg-btn {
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

.zw-page__seg-btn.is-on {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.zw-page__check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
}

.zw-page__hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.zw-page__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.zw-page__group-label {
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.1em;
  color: var(--ink-2, #5c6561);
}

.zw-page__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.zw-page__chip {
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

.zw-page__chip:hover {
  border-color: var(--gold, #c8a24a);
}

.zw-page__chip.is-on {
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.zw-page__reset-settings {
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

.zw-page__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.zw-page__meta-btn {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: none;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.zw-page__meta-btn:hover {
  color: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.zw-page__meta-chip {
  padding: 3px 11px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-radius: 999px;
}

.zw-page__meta-remark {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw-page__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.zw-page__warning {
  margin: 0;
  padding: 8px 14px;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border-radius: 8px;
}

.zw-page__actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.zw-page__submit {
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

.zw-page__submit:disabled {
  opacity: 0.6;
  cursor: default;
}

.zw-page__preview {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.zw-page__result-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 24px;
  border-top: 1px solid var(--line, #e4e0d6);
}

.zw-page__view-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.zw-page__tabs {
  display: flex;
  padding: 2px;
  background: color-mix(in srgb, var(--ink, #0b0e0d) 5%, transparent);
  border-radius: 999px;
}

.zw-page__tab {
  padding: 6px 18px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: none;
  border: 0;
  border-radius: 999px;
  cursor: pointer;
}

.zw-page__tab.is-on {
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
}

.zw-page__density {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.zw-page__result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.zw-page__ghost {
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

.zw-page__ghost:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.zw-page__ghost:disabled {
  opacity: 0.55;
  cursor: default;
}

.zw-page__card {
  padding: 18px 22px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.zw-page__card-title {
  margin: 0 0 14px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.zw-page__card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.zw-page__card-note {
  margin-left: 8px;
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0;
  color: var(--ink-3, #8a908c);
}

.zw-page__card-head .zw-page__card-title {
  margin: 0;
}

.zw-page__horo-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.zw-page__horo-date,
.zw-page__horo-time {
  padding: 7px 11px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.zw-page__scopes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}

.zw-page__scope {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 76px;
  padding: 8px 12px;
  font-family: inherit;
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
  transition: 0.16s;
}

.zw-page__scope:hover {
  border-color: var(--gold, #c8a24a);
}

.zw-page__scope.is-on {
  border-color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 10%, transparent);
}

.zw-page__scope-label {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw-page__scope.is-on .zw-page__scope-label {
  color: var(--gold, #c8a24a);
}

.zw-page__scope-gz {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.zw-page__horo-info {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px 20px;
  margin: 0;
  padding: 14px 16px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 50%, transparent);
  border-radius: 10px;
}

.zw-page__horo-info dt {
  margin: 0 0 4px;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--ink-3, #8a908c);
}

.zw-page__horo-info dd {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  font-size: 13.5px;
  color: var(--ink, #0b0e0d);
}

.zw-page__horo-mut {
  padding: 1px 8px;
  font-size: 12px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--ink, #0b0e0d) 5%, transparent);
  border-radius: 4px;
}

.zw-page__horo-empty {
  color: var(--ink-3, #8a908c);
}

.zw-page__decades {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.zw-page__decade {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 74px;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.zw-page__decade-range {
  font-size: 12px;
  color: var(--gold, #c8a24a);
}

.zw-page__decade-gz {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.zw-page__decade-palace {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.zw-page__mutagens {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.zw-page__mutagen {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 12px;
  font-size: 13px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border-radius: 8px;
}

.zw-page__mutagen b {
  font-family: var(--serif, 'Songti SC', serif);
  color: var(--ink, #0b0e0d);
}

.zw-page__mutagen em {
  padding: 0 5px;
  font-size: 11px;
  font-style: normal;
  color: #fff;
  border-radius: 3px;
}

.mu-lu { background: #3f7a5e; }
.mu-quan { background: #7a5f8c; }
.mu-ke { background: #2f5c92; }
.mu-ji { background: #b8453a; }

.zw-page__mutagen-palace {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw-page__note {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw-page__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .zw-page {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}
</style>
