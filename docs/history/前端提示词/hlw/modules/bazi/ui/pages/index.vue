<script setup lang="ts">
import type { PillarMatch } from '@hlw/domain'
import { pillarRelations } from '@hlw/domain'

import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import type { ProfileDraft } from '@/ai/parse'
import { getArchive } from '@/archive/api'
import { aiConfig } from '@/env'
import { SHANGHAI_TZ } from '@/location/timezone'

import { buildArchivePayload, useArchiveSave } from '../../composables/use-archive-save'
import { useBaziPan } from '../../composables/use-bazi-pan'
import { compactColumn } from '../../lib/chart-column'
import { writeBaziChat } from '../../lib/chat-context'
import BaziForm from '../components/bazi-form.vue'
import BaziJieQi from '../components/bazi-jieqi.vue'
import BaziLuck from '../components/bazi-luck.vue'
import BaziPanMeta from '../components/bazi-pan-meta.vue'
import BaziPanTable from '../components/bazi-pan-table.vue'
import PillarReverse from '../components/pillar-reverse.vue'
import ProfileIntake from '../components/profile-intake.vue'

/**
 * 八字频道页。
 *
 * <p><b>盘面由排盘引擎算，页面只负责呈现</b>：干支、十神、藏干、纳音、星运、空亡、
 * 神煞、大运流年全部来自引擎返回的结构，与小程序同一套规则。前端不再保留第二份
 * 八字算法 —— 两份实现只会在闰月、交节、真太阳时这些边界上分叉，而用户看不出是谁错。</p>
 *
 * <p><b>为什么没有「吉凶」</b>：引擎给的是可复算的盘面（含神煞与运势），
 * 断语需要流派权重，不在这一页的判断范围里。</p>
 */
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const {
  form,
  result,
  error,
  loading,
  restoredFrom,
  castMoment,
  useNow,
  setPlace,
  setTimeZone,
  resetTimeZone,
  submit,
  restore,
} = useBaziPan()

/** 盘式明细默认收起：八个字先立住，纳音、星运、神煞按需展开 */
const panFolded = ref(true)

/** 已并进盘面的大运；null 表示盘面只有四柱 */
const selectedLuck = ref<number | null>(null)

/** 选中的大运 → 盘面追加列；再点同一格由子组件上报 null 取消 */
const luckColumns = computed(() => {
  const detail = result.value?.chart.detail
  if (detail === undefined) return []
  const step = detail.yun.daYun.find((item) => item.index === selectedLuck.value)
  if (step === undefined) return []
  return [compactColumn(t('bazi.luck'), step.ganZhi)]
})

/**
 * 原局内部的刑冲合害。
 *
 * <p>由 domain 的纯函数算，不等引擎返回：这段规则只读八个字，与时间无关；
 * 让后端再给一份，只会在引擎升级时多出一处与盘面不同步的副本。</p>
 */
const localRelations = computed(() => {
  if (result.value === null) return []
  return pillarRelations(result.value.chart.detail.pillars)
})

/* 换一张盘就清掉上一张盘选中的大运，否则追加列还挂着别人的一步运 */
watch(result, () => {
  selectedLuck.value = null
})

/**
 * 从档案回看。
 *
 * <p>档案页只传 id，盘面由这里按 id 取回并反序列化 —— 回看不是「重新排盘」，
 * 引擎升级后重排会得到一张略有不同却同样权威的盘，用户无法判断哪张才是自己存的。</p>
 *
 * <p>失败不抛：地址栏里的 id 可能是过期书签或别人的档案（后端返回空），
 * 抛异常会让整页白屏，而用户其实只想看排盘输入。</p>
 */
const restoreError = ref('')

onMounted(async () => {
  const archiveId = route.query.archive
  if (typeof archiveId !== 'string' || archiveId === '') return
  try {
    const profile = await getArchive(archiveId)
    restore(archiveId, profile.outputData)
    restoreError.value = ''
  } catch (cause) {
    restoreError.value =
      cause instanceof Error ? cause.message : t('bazi.archiveMissing')
  }
})

/**
 * 语音 / 拍照入口是否出现。
 *
 * <p>配置在部署后才可能改，所以这里读一次、不做响应式 —— 刷新页面就会重新读。
 * 两个智能体都没配时不渲染：开了 {@code enabled} 却没填智能体，点下去必然 404，
 * 与其给一个必然失败的入口，不如让它不存在。</p>
 */
const intakeConfig = aiConfig()
const intakeEnabled =
  intakeConfig.enabled && (intakeConfig.voiceAgentName !== '' || intakeConfig.imageAgentName !== '')

const intakeNotice = ref('')
const intakeTranscript = ref('')

/**
 * 识别结果回填表单。
 *
 * <p><b>不自动排盘</b>：识别一定有歧义（「十点」是上午还是晚上、说的是农历还是公历），
 * 直接出盘等于把猜测包装成结论。回填后让用户看一眼、按自己的判断改，再点排盘。</p>
 *
 * <p>没识别出时辰时按 12:00 预填并明确提示：时辰下拉不能为空，
 * 但静默填一个值会让用户以为那是识别出来的。</p>
 */
function applyProfileDraft(draft: ProfileDraft): void {
  if (draft.name !== undefined) form.name = draft.name
  if (draft.gender !== undefined) form.gender = draft.gender
  form.calendar = draft.calendar
  form.leapMonth = false
  form.year = draft.year
  form.month = draft.month
  form.day = draft.day
  if (draft.hour === undefined) {
    form.hour = 12
    form.minute = 0
    intakeNotice.value = t('bazi.intakeHourMissing')
  } else {
    form.hour = draft.hour
    form.minute = draft.minute ?? 0
    intakeNotice.value = t('bazi.intakeApplied')
  }
  intakeTranscript.value = draft.transcript ?? ''
}

/**
 * 四柱反查交给表单自己收纳。
 *
 * <p>它产出的是「一组出生日期」，和「用此刻试算」是同一类动作（都在填这一栏），
 * 所以入口在出生信息的标题行，面板在表单内部展开。</p>
 */

/**
 * 用反查出的候选日期排盘。
 *
 * <p><b>必须重置时区与 sect</b>：反查按东八区墙钟、默认晚子时口径算出的干支，
 * 保留用户之前选的国外时区会让这一刻整体平移，保留 sect=2 会让 23 点的日柱换一天 ——
 * 两种情况都会排出一张与候选干支不一致的盘，用户只会以为反查错了。</p>
 */
function applyPillarMatch(match: PillarMatch): void {
  form.calendar = 'solar'
  form.leapMonth = false
  form.year = match.year
  form.month = match.month
  form.day = match.day
  form.hour = match.hour
  form.minute = 0
  form.sect = 1
  form.tzId = SHANGHAI_TZ
  form.tzTouched = true
  void submit()
}

const eightChars = computed(() => {
  const chart = result.value?.chart.chart
  if (chart === undefined) return ''
  return chart.pillars.map((item) => `${item.gan}${item.zhi}`).join(' ')
})



const dayMaster = computed(() => {
  const detail = result.value?.chart.detail
  const dayPillar = detail?.pillars[2]
  return dayPillar === undefined ? '' : `${dayPillar.gan}${dayPillar.ganWuXing}`
})

const genderText = computed(() => (form.gender === 'female' ? t('bazi.female') : t('bazi.male')))

const engineText = computed(() => {
  const engine = result.value?.engine
  if (engine === undefined) return ''
  return `${engine.kind} ${engine.version} · ${result.value?.costMs ?? 0}ms`
})

/**
 * 保存到档案。
 *
 * <p>档案写入是「排盘之后」的动作，因此不放进表单 —— 表单提交是排盘，
 * 两个动作混在同一个按钮里，用户不知道自己点的是哪一个。</p>
 */
const { saving, savedId, error: saveError, canSave, save } = useArchiveSave(form, result)

/** 没填姓名时用统一占位，后端的 name 是必填项 */
const archiveName = computed(() => (form.name.trim() === '' ? t('bazi.anonymousName') : form.name.trim()))

/**
 * 回看模式下这条盘已经在档案里了，再点保存只会复制出一条一模一样的记录。
 * 用户改了任一条件重新排盘后，`restoredFrom` 自动清空，保存随之恢复可用。
 */
const isRestored = computed(() => restoredFrom.value !== null)

const saveLabel = computed(() => {
  if (isRestored.value) return t('bazi.saved')
  if (saving.value) return t('bazi.saving')
  if (savedId.value !== null) return t('bazi.saved')
  return t('bazi.saveArchive')
})

const saveDisabled = computed(
  () => !canSave.value || saving.value || savedId.value !== null || isRestored.value,
)

async function handleSave(): Promise<void> {
  await save(archiveName.value)
}

/** AI 解读进行中（起盘 + 写快照 + 跳转）：按钮据此禁用，避免连点发出两次 cast */
const aiLoading = ref(false)

/**
 * 「AI 解读」：确保有盘，再带着盘面跳到解读页。
 *
 * <p><b>为什么不能直接跳</b>：解读页读的是本地快照，没有盘就只剩一句「没有可解读的盘面」。
 * 用户点这个按钮的预期是「帮我解读」，不是「让我回去排一次再点」。所以没盘就先排。</p>
 *
 * <p><b>已有盘就不重排</b>：引擎版本、节气表都可能变，重排会得到一张略有不同却同样权威的盘，
 * 而用户刚盯着的那张才是他要解读的对象 —— 解读页必须说同一张盘上的事。</p>
 *
 * <p><b>顺手把「档案落库请求」一起存下来</b>：解读页的「保存解读」在还没建档时要先建档案，
 * 而那套墙钟还原 / 真太阳时偏移的换算只在排盘侧有一份。提前算好存进快照，
 * 解读页就不必再实现一遍（两份换算迟早对不上）。</p>
 */
async function handleAi(): Promise<void> {
  if (aiLoading.value || loading.value) return
  aiLoading.value = true
  try {
    if (result.value === null) {
      await submit()
    }
    const current = result.value
    if (current === null) {
      // 排盘失败：error 已由 submit 写进表单，界面上不要再叠一条 AI 的错误
      return
    }
    const longitude = Number(form.longitude)
    // 已保存过的档案 / 正在回看的档案，直接复用其 id，避免重复建档
    const existingId = savedId.value ?? restoredFrom.value
    writeBaziChat({
      chart: current.chart,
      saveRequest: buildArchivePayload(form, current, archiveName.value),
      ...(existingId === null ? {} : { profileId: existingId }),
      form: {
        ...(form.name.trim() === '' ? {} : { name: form.name.trim() }),
        gender: form.gender,
        ...(form.place === null ? {} : { birthPlace: form.place.name }),
        ...(Number.isFinite(longitude) ? { longitude } : {}),
        matter: '命运',
      },
      summary: `${eightChars.value} · ${current.chart.chart.lunarText} ${current.chart.chart.zhiShiText}`,
    })
    await router.push('/bazi/chat')
  } finally {
    aiLoading.value = false
  }
}
</script>

<template>
  <section class="ml">
    <header class="ml__head">
      <p class="ml__eyebrow">{{ t('bazi.eyebrow') }}</p>
      <h1 class="ml__title">{{ t('bazi.title') }}</h1>
      <p class="ml__lead">{{ t('bazi.lead') }}</p>
    </header>

    <div v-if="intakeEnabled" class="ml__intake">
      <ProfileIntake @parsed="applyProfileDraft" />
      <p v-if="intakeNotice !== ''" class="ml__intake-notice">{{ intakeNotice }}</p>
      <p v-if="intakeTranscript !== ''" class="ml__intake-transcript">{{ intakeTranscript }}</p>
    </div>

    <BaziForm
      v-model="form"
      :error="error"
      :loading="loading"
      :ai-loading="aiLoading"
      :moment="castMoment"
      @submit="submit"
      @ai="handleAi"
      @now="useNow"
      @place="setPlace"
      @tz="setTimeZone"
      @tz-reset="resetTimeZone"
    >
      <template #reverse>
        <PillarReverse @apply="applyPillarMatch" />
      </template>
    </BaziForm>
    <p v-if="restoreError !== ''" class="ml__restore-error">{{ restoreError }}</p>

    <template v-if="result !== null">
      <div class="ml__summary">
        <div class="ml__summary-main">
          <span class="ml__eight">{{ eightChars }}</span>
          <span class="ml__master">
            {{ t('bazi.dayMasterLabel') }} <b>{{ dayMaster }}</b>
          </span>
        </div>
        <div class="ml__summary-meta">
          <span>{{ genderText }} · {{ result.chart.chart.lunarText }}</span>
          <span v-if="result.chart.chart.animal !== ''">{{ t('bazi.zodiac') }}{{ result.chart.chart.animal }}</span>
          <span>{{ result.chart.chart.zhiShiText }}</span>
        </div>
        <div class="ml__save-box">
          <button class="ml__save" type="button" :disabled="saveDisabled" @click="handleSave">
            {{ saveLabel }}
          </button>
          <p v-if="isRestored" class="ml__save-hint">{{ t('bazi.viewingArchive') }}</p>
          <p v-else-if="!canSave" class="ml__save-hint">{{ t('bazi.saveNeedLogin') }}</p>
          <p v-else-if="saveError !== ''" class="ml__save-error">{{ saveError }}</p>
        </div>
      </div>

      <BaziPanMeta :chart="result.chart" />

      <BaziPanTable
        :pillars="result.chart.detail.pillars"
        :extras="luckColumns"
        :folded="panFolded"
        @toggle-fold="panFolded = !panFolded"
      />

      <!-- 原局刑冲合害紧贴盘面：读到某个字，能立刻回头对照它是哪一柱 -->
      <section class="ml__relations">
        <h2 class="ml__sub-title">{{ t('bazi.relations') }}</h2>
        <p v-if="localRelations.length === 0" class="ml__relations-none">
          {{ t('bazi.noRelations') }}
        </p>
        <ul v-else class="ml__relations-list">
          <li
            v-for="(item, index) in localRelations"
            :key="`${item.text}-${index}`"
            class="ml__relation"
            :class="`is-${item.tone}`"
          >
            <span class="ml__relation-text">{{ item.text }}</span>
            <span class="ml__relation-pos">{{ item.positions }}</span>
          </li>
        </ul>
      </section>

      <BaziLuck
        :yun="result.chart.detail.yun"
        :pillars="result.chart.detail.pillars"
        :selected-index="selectedLuck"
        @select="selectedLuck = $event"
      />

      <BaziJieQi :terms="result.chart.detail.jieQi" :used="result.chart.detail.trueSolar.usedSolar" />

      <section class="ml__notes">
        <h2 class="ml__notes-title">{{ t('bazi.caliber') }}</h2>
        <ol class="ml__notes-list">
          <li>{{ t('bazi.caliberEngine') }}</li>
          <li>{{ t('bazi.caliberLunar') }}</li>
          <li>{{ t('bazi.caliberTrueSolar') }}</li>
          <li>{{ t('bazi.caliberLuck') }}</li>
          <li>{{ t('bazi.caliberNotJudged') }}</li>
        </ol>
        <div class="ml__engine">
          <span>{{ t('bazi.engine') }} {{ engineText }}</span>
          <span v-if="result.warnings.length > 0" class="ml__warn">
            {{ t('bazi.warnings') }} {{ result.warnings.join('；') }}
          </span>
        </div>
      </section>
    </template>

    <p v-else class="ml__empty">{{ t('bazi.empty') }}</p>
  </section>
</template>

<style scoped>
.ml {
  display: flex;
  flex-direction: column;
  gap: 26px;
  max-width: 1040px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.ml__head {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.ml__eyebrow {
  margin: 0 0 10px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.18em;
}

.ml__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.06em;
}

.ml__lead {
  max-width: 640px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.ml__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
  align-items: baseline;
  justify-content: space-between;
  padding: 18px 22px;
  background: var(--gold-04, rgb(200 162 74 / 4%));
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
}

.ml__summary-main {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 20px;
  align-items: baseline;
}

.ml__eight {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 26px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.14em;
}

.ml__master {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.ml__master b {
  margin-left: 4px;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--vermilion, #c0453a);
}

.ml__summary-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ml__restore-error {
  margin: 12px 0 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

.ml__intake {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ml__intake-notice {
  margin: 0;
  font-size: 12px;
  color: var(--gold-ink, #8a6a1f);
}

.ml__intake-transcript {
  max-height: 96px;
  margin: 0;
  overflow-y: auto;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-3, #8a908c);
  white-space: pre-wrap;
}

.ml__save-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-end;
  align-self: center;
}

.ml__save {
  padding: 8px 18px;
  font: inherit;
  font-size: 12.5px;
  color: var(--ink-1, #2a2f2b);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--gold, #c8a24a);
  border-radius: 999px;
  transition: background 0.16s ease;
}

.ml__save:hover:not(:disabled) {
  background: var(--gold-06, rgb(200 162 74 / 8%));
}

.ml__save:disabled {
  color: var(--ink-3, #8a908c);
  cursor: not-allowed;
  border-color: var(--line, #e4e0d6);
}

.ml__save-hint,
.ml__save-error {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
}

.ml__save-hint {
  color: var(--ink-3, #8a908c);
}

.ml__save-error {
  max-width: 260px;
  color: var(--vermilion, #c0453a);
  text-align: right;
}

/* 结果区里的小节标题：与大运、节气卡同级，不复用页面标题的字号 */
.ml__sub-title {
  margin: 0 0 10px;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.04em;
}

.ml__relations {
  padding: 18px 0;
  border-top: 1px solid var(--line, #e4e0d6);
}

.ml__relations-none {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.ml__relations-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.ml__relation {
  display: flex;
  gap: 6px;
  align-items: baseline;
  padding: 3px 9px;
  font-size: 12.5px;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 4px;
}

.ml__relation-text {
  color: var(--ink, #0b0e0d);
}

.ml__relation-pos {
  font-size: 10.5px;
  color: var(--ink-3, #8a908c);
}

/* 合为顺、冲刑需留意、害破为弱干扰：只改左边一道线，不改整块底色 */
.ml__relation.is-he {
  border-left: 2px solid var(--jade, #4e8b79);
}

.ml__relation.is-chong,
.ml__relation.is-xing {
  border-left: 2px solid var(--vermilion, #c0453a);
}

.ml__relation.is-hai,
.ml__relation.is-po {
  border-left: 2px solid var(--line, #e4e0d6);
}

.ml__notes {
  padding: 20px 22px;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
}

.ml__notes-title {
  margin: 0 0 12px;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.04em;
}

.ml__notes-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-left: 18px;
  margin: 0;
  font-size: 12.5px;
  line-height: 1.8;
  color: var(--ink-2, #3d423f);
}

.ml__engine {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  padding-top: 12px;
  margin-top: 14px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  border-top: 1px solid var(--line, #e4e0d6);
}

.ml__warn {
  color: var(--vermilion, #c0453a);
}

.ml__empty {
  padding: 44px 24px;
  margin: 0;
  font-size: 13px;
  line-height: 1.9;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 10px;
}

@media (width <= 960px) {
  .ml {
    padding: 40px 16px 72px;
  }

  .ml__title {
    font-size: 24px;
  }
}
</style>
