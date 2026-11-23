<script setup lang="ts">
/**
 * 奇门主页面：起局表单（含口径面板）→ 九宫盘结果。
 *
 * <p><b>口径面板是奇门与其它术数最大的差别</b>：起局单位（时/刻/分/年/日家）× 盘式（转/飞）×
 * 定局法（拆补/茅山/置闰）× 阴阳遁 × 局数，组合上百，且互相牵制。面板默认折叠，
 * 标题右侧只显示「偏离默认」的项 —— 全展开时用户会被十几个开关淹没，
 * 而绝大多数人只用默认口径。</p>
 *
 * <p>左侧菜单由布局壳提供，与八字、六爻同一版心。</p>
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { ArchiveTag } from '@hlw/contracts'

import { getArchive, listArchiveTags } from '@/archive/api'
import ArchiveMetaDialog from '@/archive/meta-dialog.vue'

import { parseArchivedQimen, saveQimenCase } from '../../lib/archive'
import { castQimen } from '../../lib/cast'
import {
  DEFAULT_SETTINGS,
  DINGJU_OPTIONS,
  DUN_OPTIONS,
  JIA_OPTIONS,
  PAN_OPTIONS,
  RI_SCHOOL_OPTIONS,
  dingJuSelectable,
  feiPanSelectable,
  normalizeSettings,
  settingsSummary,
} from '../../lib/constants'
import {
  clearQimenResult,
  readQimenForm,
  readQimenResult,
  readQimenSettings,
  writeQimenForm,
  writeQimenResult,
  writeQimenSettings,
  type QimenForm,
  type QimenResult,
  patchQimenProfileId,
} from '../../lib/context'
import QimenPanel from '../components/qimen-panel.vue'

const router = useRouter()
const route = useRoute()

/** 奇门门类号 */
const DIVINATION_TYPE = 2

function nowText(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

const restored = readQimenResult()
const restoredForm = readQimenForm()
const savedSettings = readQimenSettings()

const form = reactive<QimenForm>(
  restoredForm ?? {
    name: '',
    gender: 'male',
    matter: '',
    matterType: '特殊杂占',
    date: nowText().replace('T', ' '),
    trueSolar: false,
    settings: savedSettings ?? { ...DEFAULT_SETTINGS },
  },
)

const castAt = ref(form.date.replace(' ', 'T'))
const result = ref<QimenResult | null>(restored)
const error = ref('')
const loading = ref(false)
const settingsOpen = ref(false)

const savedId = ref('')
const saving = ref(false)
const saveError = ref('')

const metaOpen = ref(false)
const tagDictionary = ref<ArchiveTag[]>([])
const matterCategories = ref<string[]>([])
const matterSubTypes = ref<string[]>([])

/* ---------------- 口径设置 ---------------- */

/** 折叠时的摘要：只列偏离默认的项 */
const summary = computed(() => settingsSummary(form.settings))

function resetSettings(): void {
  form.settings = { ...DEFAULT_SETTINGS }
}

/** 起局类型切换后立刻归一化，避免界面上停留在一个非法组合 */
function onJiaChange(): void {
  const { settings } = normalizeSettings(form.settings)
  form.settings = settings
}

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
    // 未登录/后端未启动：保留手工输入，起局不受影响
  }
}

function applyMeta(value: { tagIds: string[]; tagNames: string[]; groupName: string; remark: string }): void {
  form.tagIds = value.tagIds
  form.tagNames = value.tagNames
  form.groupName = value.groupName
  form.remark = value.remark
  writeQimenForm({ ...form })
}

const metaSummary = computed(() => {
  const tags = form.tagNames?.length ?? 0
  if (tags === 0 && (form.groupName ?? '') === '' && (form.remark ?? '') === '') {
    return '标签 / 分组 / 备注（可选）'
  }
  return `标签 / 分组 / 备注（已选 ${tags} 个标签）`
})

/* ---------------- 起局 ---------------- */

async function submit(): Promise<void> {
  error.value = ''
  if (form.matter.trim() === '') {
    error.value = '请先写下所占之事'
    return
  }
  loading.value = true
  try {
    form.date = castAt.value.replace('T', ' ').slice(0, 16)
    const { settings } = normalizeSettings(form.settings)
    form.settings = settings
    writeQimenForm({ ...form })
    writeQimenSettings(settings)

    const payload = await castQimen({ ...form })
    writeQimenResult(payload)
    result.value = payload
    savedId.value = ''
    saveError.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : '起局失败'
  } finally {
    loading.value = false
  }
}

function useNow(): void {
  castAt.value = nowText()
}

function resetCast(): void {
  result.value = null
  savedId.value = ''
  saveError.value = ''
  clearQimenResult()
}

async function handleSave(): Promise<void> {
  if (result.value === null || saving.value || savedId.value !== '') return
  saving.value = true
  saveError.value = ''
  try {
    savedId.value = await saveQimenCase(result.value)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

/* ---------------- 结果展示 ---------------- */

/** 盘式文案：阴盘/阳盘/飞盘三种，必须标出才不歧义 */
const panText = computed(() => {
  const chart = result.value?.chart
  if (chart === undefined) return ''
  if (chart.pan === 'fei') return '阳盘 · 飞盘'
  return chart.panType === 'yang' ? '阳盘 · 转盘' : '阴盘 · 转盘'
})

const jiaText = computed(() => {
  const jia = result.value?.chart.jia ?? 'shi'
  return JIA_OPTIONS.find((option) => option.value === jia)?.label ?? '时家'
})

/** 日干落宫（求测人）/ 时干落宫（所问之事） */
function gongOfGan(gan: string): string {
  const chart = result.value?.chart
  if (chart === undefined) return '—'
  const gong = chart.gongs.find((item) => item.diGan === gan)
  return gong === undefined ? '—' : `${gong.gongName}${gong.gong}`
}

const fourPillars = computed(() =>
  (result.value?.chart.pillars ?? []).map((p) => p.gan + p.zhi).join(' '),
)

onMounted(async () => {
  void loadTagDictionary()
  const archiveId = route.query.archive
  if (typeof archiveId !== 'string' || archiveId === '') return
  try {
    const profile = await getArchive(archiveId)
    const restoredCase = parseArchivedQimen(profile)
    if (restoredCase === null) {
      error.value = '这条档案是旧版本存的，盘面结构已变化，无法回看。'
      return
    }
    writeQimenForm(restoredCase.form)
    writeQimenResult(restoredCase)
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
  <section class="qm-page">
    <header class="qm-page__head">
      <p class="qm-page__eyebrow">奇门 · 遁甲排局</p>
      <h1 class="qm-page__title">奇门起局</h1>
      <p class="qm-page__lead">
        九宫排局，以八门与三奇六仪定时空之中的方位取舍。时家 / 刻家 / 分家 / 年家 / 日家五种起局单位，
        转盘与飞盘两套布盘体系，盘面由排盘引擎统一计算。
      </p>
    </header>

    <form class="qm-page__form" @submit.prevent="submit">
      <fieldset class="qm-page__field">
        <legend class="qm-page__legend">求测人</legend>
        <div class="qm-page__row">
          <label class="qm-page__control qm-page__control--grow">
            <span>姓名（可留空）</span>
            <input v-model="form.name" type="text" maxlength="20" placeholder="如：张三" />
          </label>
          <div class="qm-page__control">
            <span>性别</span>
            <div class="qm-page__seg">
              <button
                type="button"
                class="qm-page__seg-btn"
                :class="{ 'is-on': form.gender === 'male' }"
                @click="form.gender = 'male'"
              >
                男
              </button>
              <button
                type="button"
                class="qm-page__seg-btn"
                :class="{ 'is-on': form.gender === 'female' }"
                @click="form.gender = 'female'"
              >
                女
              </button>
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset class="qm-page__field">
        <legend class="qm-page__legend">所占之事</legend>
        <div class="qm-page__row">
          <label class="qm-page__control">
            <span>占事大类</span>
            <select v-model="form.matterType" class="qm-page__select" @change="syncSubTypes">
              <option v-for="item in matterCategories" :key="item" :value="item">{{ item }}</option>
              <option v-if="matterCategories.length === 0" value="特殊杂占">特殊杂占</option>
            </select>
          </label>
          <label v-if="matterSubTypes.length > 0" class="qm-page__control">
            <span>细分类</span>
            <select v-model="form.matterSubType" class="qm-page__select">
              <option v-for="item in matterSubTypes" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
        </div>
        <label class="qm-page__control">
          <span>具体所问（必填）</span>
          <textarea v-model="form.matter" rows="3" maxlength="200" placeholder="如：这笔款项何时能到账？" />
        </label>
        <p class="qm-page__hint">断局口径：日干为求测人、时干为所问之事。</p>
        <div class="qm-page__meta">
          <button class="qm-page__meta-btn" type="button" @click="metaOpen = true">{{ metaSummary }}</button>
          <span v-if="form.groupName" class="qm-page__meta-chip">分组 · {{ form.groupName }}</span>
          <span v-for="name in form.tagNames ?? []" :key="name" class="qm-page__meta-chip">{{ name }}</span>
          <span v-if="form.remark" class="qm-page__meta-remark">{{ form.remark }}</span>
        </div>
      </fieldset>

      <fieldset class="qm-page__field">
        <legend class="qm-page__legend">起局时间</legend>
        <div class="qm-page__row">
          <label class="qm-page__control qm-page__control--time">
            <span>起局时刻</span>
            <input v-model="castAt" type="datetime-local" />
          </label>
          <button class="qm-page__now" type="button" @click="useNow">此刻</button>
        </div>
        <div class="qm-page__row">
          <label class="qm-page__control qm-page__control--grow">
            <span>地点（启用真太阳时才会参与换算）</span>
            <input v-model="form.place" type="text" maxlength="30" placeholder="如：杭州" />
          </label>
          <label class="qm-page__control qm-page__control--narrow">
            <span>经度（东经为正）</span>
            <input v-model.number="form.longitude" type="number" step="0.0001" min="-180" max="180" placeholder="120.15" />
          </label>
        </div>
        <label class="qm-page__check">
          <input v-model="form.trueSolar" type="checkbox" />
          <span>按出生地经度换算真太阳时</span>
        </label>
      </fieldset>

      <fieldset class="qm-page__field">
        <legend class="qm-page__legend">
          起局设置
          <button class="qm-page__toggle" type="button" @click="settingsOpen = !settingsOpen">
            {{ settingsOpen ? '收起' : '展开' }}
          </button>
          <span class="qm-page__summary">{{ summary }}</span>
        </legend>

        <div v-if="settingsOpen" class="qm-page__settings">
          <div class="qm-page__group">
            <p class="qm-page__group-label">起局类型</p>
            <div class="qm-page__chips">
              <button
                v-for="option in JIA_OPTIONS"
                :key="option.value"
                type="button"
                class="qm-page__chip"
                :class="{ 'is-on': form.settings.jia === option.value }"
                :title="option.hint"
                @click="form.settings.jia = option.value; onJiaChange()"
              >
                {{ option.label }}
              </button>
            </div>
            <p class="qm-page__group-hint">
              {{ JIA_OPTIONS.find((o) => o.value === form.settings.jia)?.hint }}
            </p>
          </div>

          <div class="qm-page__group">
            <p class="qm-page__group-label">盘式</p>
            <div class="qm-page__chips">
              <button
                v-for="option in PAN_OPTIONS"
                :key="option.value"
                type="button"
                class="qm-page__chip"
                :class="{ 'is-on': form.settings.pan === option.value }"
                :disabled="option.value === 'fei' && !feiPanSelectable(form.settings)"
                :title="option.hint"
                @click="form.settings.pan = option.value"
              >
                {{ option.label }}
              </button>
            </div>
            <p v-if="!feiPanSelectable(form.settings)" class="qm-page__group-hint">飞盘仅支持时家</p>
          </div>

          <div class="qm-page__group">
            <p class="qm-page__group-label">阴阳遁</p>
            <div class="qm-page__chips">
              <button
                v-for="option in DUN_OPTIONS"
                :key="option.value"
                type="button"
                class="qm-page__chip"
                :class="{ 'is-on': form.settings.dun === option.value }"
                :disabled="
                  (form.settings.jia === 'ke' && option.value === 'yang') ||
                  (['fen', 'nian', 'ri'].includes(form.settings.jia) && option.value === 'yin')
                "
                @click="form.settings.dun = option.value"
              >
                {{ option.label }}
              </button>
            </div>
            <p class="qm-page__group-hint">
              刻家固定阴遁；分家 / 年家 / 日家固定阳遁，由引擎按口径判定
            </p>
          </div>

          <div class="qm-page__group">
            <p class="qm-page__group-label">局数</p>
            <select v-model.number="form.settings.ju" class="qm-page__select qm-page__select--short">
              <option :value="0">自动（按节气定局）</option>
              <option v-for="n in 9" :key="n" :value="n">{{ n }} 局</option>
            </select>
          </div>

          <div class="qm-page__group">
            <p class="qm-page__group-label">定局法</p>
            <div class="qm-page__chips">
              <button
                v-for="option in DINGJU_OPTIONS"
                :key="option.value"
                type="button"
                class="qm-page__chip"
                :class="{ 'is-on': form.settings.dingJuFa === option.value }"
                :disabled="!dingJuSelectable(form.settings)"
                :title="option.hint"
                @click="form.settings.dingJuFa = option.value"
              >
                {{ option.label }}
              </button>
            </div>
            <p v-if="!dingJuSelectable(form.settings)" class="qm-page__group-hint">
              仅阳遁时家可选定局法，其余口径由引擎固定
            </p>
          </div>

          <div v-if="form.settings.jia === 'ri'" class="qm-page__group">
            <p class="qm-page__group-label">日家流派</p>
            <div class="qm-page__chips">
              <button
                v-for="option in RI_SCHOOL_OPTIONS"
                :key="option.value"
                type="button"
                class="qm-page__chip"
                :class="{ 'is-on': form.settings.riSchool === option.value }"
                @click="form.settings.riSchool = option.value"
              >
                {{ option.label }}
              </button>
            </div>
          </div>

          <button class="qm-page__reset-settings" type="button" @click="resetSettings">恢复默认口径</button>
        </div>
      </fieldset>

      <p v-if="error !== ''" class="qm-page__error">{{ error }}</p>

      <div class="qm-page__actions">
        <button class="qm-page__submit" type="submit" :disabled="loading">
          {{ loading ? '起局中…' : '起局' }}
        </button>
        <span class="qm-page__preview">{{ summary }}</span>
      </div>
    </form>

    <template v-if="result !== null">
      <div class="qm-page__result-head">
        <h2 class="qm-page__result-title">{{ result.chart.juText }}</h2>
        <div class="qm-page__result-actions">
          <!--
          跳转前把档案 id 写进快照：解读页的「保存解读」靠它挂到同一条档案上。
          savedId 为空（还没保存）时写空串 —— 顺带覆盖上一次的 id，
          否则新局会被存进上一局盘的档案里。
        -->
        <button
          class="qm-page__ghost"
          type="button"
          @click="
            patchQimenProfileId(savedId);
            router.push('/qimen/chat')
          "
        >
          AI 断局
        </button>
          <button class="qm-page__ghost" type="button" :disabled="saving || savedId !== ''" @click="handleSave">
            {{ savedId !== '' ? '已保存' : saving ? '保存中…' : '保存案例' }}
          </button>
          <button class="qm-page__ghost" type="button" @click="router.push('/qimen/history')">起局历史</button>
          <button class="qm-page__ghost" type="button" @click="resetCast">重新起局</button>
        </div>
      </div>
      <p v-if="saveError !== ''" class="qm-page__error">{{ saveError }}</p>
      <p v-for="note in result.notes" :key="note" class="qm-page__note">{{ note }}</p>

      <section class="qm-page__info">
        <p class="qm-page__info-line">
          <b>{{ jiaText }}</b>
          <span class="qm-page__tag">{{ panText }}</span>
          <span v-for="badge in result.chart.badges" :key="badge.key" class="qm-page__tag qm-page__tag--badge">
            {{ badge.text }}
          </span>
          <span v-if="result.chart.riJia" class="qm-page__tag">
            {{ result.chart.riJia.school === 'numberSum' ? '数余法' : '三日一局' }}
          </span>
        </p>
        <p class="qm-page__info-line">{{ result.chart.solarText }} · {{ result.chart.lunarText }}</p>
        <p class="qm-page__info-line">{{ fourPillars }}</p>
        <p v-if="result.chart.keInfo" class="qm-page__info-line">
          刻干支 {{ result.chart.keInfo.ganZhi }} · 第 {{ result.chart.keInfo.index }} 刻
        </p>
        <p v-if="result.chart.fenInfo" class="qm-page__info-line">
          分干支 {{ result.chart.fenInfo.ganZhi }} · 第 {{ result.chart.fenInfo.index }} 分
        </p>
        <p v-if="result.chart.dingJuDetail" class="qm-page__info-line">定局 {{ result.chart.dingJuDetail }}</p>
        <p v-if="result.chart.riJia" class="qm-page__info-line">
          三吉方
          <span v-for="g in result.chart.riJia.jiFang" :key="g" class="qm-page__tag">{{ g }} 宫</span>
        </p>
        <p v-if="result.chart.trueSolarOffset" class="qm-page__info-line">
          真太阳时 {{ result.chart.trueSolarOffset > 0 ? '+' : '' }}{{ result.chart.trueSolarOffset }} 分钟
          <template v-if="result.form.place"> · {{ result.form.place }}</template>
        </p>
        <p class="qm-page__info-line">
          旬首 {{ result.chart.xunShou }}（{{ result.chart.xunShouYi }}）
          <template v-if="!result.chart.riJia">
            · 值符 {{ result.chart.zhiFuXing }} 落 {{ result.chart.zhiFuGong }} 宫 · 值使
            {{ result.chart.zhiShiMen }} 落 {{ result.chart.zhiShiGong }} 宫
          </template>
        </p>
        <p class="qm-page__info-line qm-page__info-line--muted">
          日空 {{ result.chart.riKong }} · 时空 {{ result.chart.shiKong }} · 日马 {{ result.chart.riMa }} · 时马
          {{ result.chart.shiMa }}
        </p>
      </section>

      <QimenPanel :chart="result.chart" />

      <section class="qm-page__summary-card">
        <h3 class="qm-page__summary-title">局象概要</h3>
        <dl class="qm-page__summary-grid">
          <div>
            <dt>日干落宫（我）</dt>
            <dd>{{ gongOfGan(result.chart.riGan) }}</dd>
          </div>
          <div>
            <dt>时干落宫（事）</dt>
            <dd>{{ gongOfGan(result.chart.shiGan) }}</dd>
          </div>
          <div>
            <dt>所问</dt>
            <dd>{{ result.form.matter }}</dd>
          </div>
          <div>
            <dt>求测人</dt>
            <dd>{{ result.form.name || '未具名' }} · {{ result.form.gender === 'male' ? '男' : '女' }}</dd>
          </div>
        </dl>
      </section>
    </template>

    <p v-else class="qm-page__empty">尚未起局。填好所问之事与起局时刻，点「起局」。</p>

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
.qm-page {
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 1080px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.qm-page__head {
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.qm-page__eyebrow {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.qm-page__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.qm-page__lead {
  max-width: 720px;
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.qm-page__form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.qm-page__field {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 18px 20px 20px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.qm-page__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 0 6px;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.qm-page__toggle {
  padding: 2px 10px;
  font-family: inherit;
  font-size: 11.5px;
  letter-spacing: 0;
  color: var(--gold, #c8a24a);
  background: none;
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 45%, transparent);
  border-radius: 999px;
  cursor: pointer;
}

.qm-page__summary {
  font-size: 11.5px;
  letter-spacing: 0;
  color: var(--ink-3, #8a908c);
}

.qm-page__row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
}

.qm-page__control {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qm-page__control--grow {
  flex: 1 1 220px;
}

.qm-page__control--narrow {
  flex: 0 1 160px;
}

.qm-page__control--time {
  flex: 0 1 240px;
}

.qm-page__control input,
.qm-page__control textarea,
.qm-page__select {
  padding: 9px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.qm-page__control textarea {
  resize: vertical;
  line-height: 1.7;
}

.qm-page__control input:focus,
.qm-page__control textarea:focus,
.qm-page__select:focus {
  border-color: var(--gold, #c8a24a);
}

.qm-page__select--short {
  max-width: 200px;
}

.qm-page__seg {
  display: flex;
  gap: 6px;
}

.qm-page__seg-btn {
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

.qm-page__seg-btn.is-on {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.qm-page__now {
  padding: 9px 16px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: color-mix(in srgb, var(--gold, #c8a24a) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 40%, transparent);
  border-radius: 8px;
  cursor: pointer;
}

.qm-page__check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
}

.qm-page__hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qm-page__settings {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 14px 16px;
  background: color-mix(in srgb, var(--gold, #c8a24a) 4%, transparent);
  border-radius: 10px;
}

.qm-page__group-label {
  margin: 0 0 8px;
  font-size: 12px;
  letter-spacing: 0.1em;
  color: var(--ink-2, #5c6561);
}

.qm-page__group-hint {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.qm-page__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.qm-page__chip {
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

.qm-page__chip:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
}

.qm-page__chip.is-on {
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.qm-page__chip:disabled {
  opacity: 0.4;
  cursor: default;
}

.qm-page__reset-settings {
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

.qm-page__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.qm-page__meta-btn {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: none;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.qm-page__meta-btn:hover {
  color: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.qm-page__meta-chip {
  padding: 3px 11px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-radius: 999px;
}

.qm-page__meta-remark {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.qm-page__error {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 7%, transparent);
  border-radius: 8px;
}

.qm-page__note {
  margin: 0;
  padding: 8px 14px;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 8%, transparent);
  border-radius: 8px;
}

.qm-page__actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.qm-page__submit {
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

.qm-page__submit:disabled {
  opacity: 0.6;
  cursor: default;
}

.qm-page__preview {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.qm-page__result-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 24px;
  border-top: 1px solid var(--line, #e4e0d6);
}

.qm-page__result-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 21px;
  letter-spacing: 0.08em;
  color: var(--gold, #c8a24a);
}

.qm-page__result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.qm-page__ghost {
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

.qm-page__ghost:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.qm-page__ghost:disabled {
  opacity: 0.55;
  cursor: default;
}

.qm-page__info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 18px 22px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.qm-page__info-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 13px;
  line-height: 1.8;
  color: var(--ink, #0b0e0d);
}

.qm-page__info-line--muted {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.qm-page__tag {
  padding: 1px 9px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: color-mix(in srgb, var(--gold, #c8a24a) 10%, transparent);
  border-radius: 999px;
}

.qm-page__tag--badge {
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 10%, transparent);
}

.qm-page__summary-card {
  padding: 18px 22px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.qm-page__summary-title {
  margin: 0 0 14px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.qm-page__summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px 20px;
  margin: 0;
}

.qm-page__summary-grid dt {
  margin: 0 0 4px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--ink-3, #8a908c);
}

.qm-page__summary-grid dd {
  margin: 0;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.qm-page__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .qm-page {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }
}
</style>
