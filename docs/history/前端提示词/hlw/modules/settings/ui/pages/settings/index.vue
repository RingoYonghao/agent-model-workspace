<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'

import {
  DEFAULT_LOCALE,
  LOCALE_META,
  SUPPORTED_LOCALES,
  applyLocale,
  localeLabel,
  matchLocale,
  type Locale,
} from '@/i18n'
import { usePreferenceSync } from '@/preferences/sync'
import { useAppTheme, type ThemeId, type ThemeMode } from '@/ui/composables/use-app-theme'

/**
 * 设置页。
 *
 * <p><b>三处设计取自 agent-miniapp 的「我的」页</b>：</p>
 * <ol>
 *   <li>语言是<b>下拉框</b>，选项用<b>该语言自己的写法</b>（漢語写「繁體中文」而不是
 *       "Traditional Chinese"）并附地区 —— 否则新加坡用户找不到 "English"；</li>
 *   <li>主题用色卡预览（左 2/3 页面底色 + 右 1/3 主色），比纯文字更直观；</li>
 *   <li>「跟随系统」与四套皮肤并列，但它是<b>模式</b>不是第五套皮肤，
 *       选中后真正的皮肤由 useAppTheme 解析。</li>
 * </ol>
 */

const { t, locale } = useI18n()
const { themeMode, resolvedTheme, modes, labelKeys, selectTheme, resetTheme } = useAppTheme()

/**
 * 同一页面挂在两个地址上：后台 `/settings` 与门户 `/account/settings`。
 *
 * <p>后台布局的 `.layout__main` 自带内边距，本页因此不设 padding；而门户的
 * `.portal-page__main` 不提供内边距（各页自己带）。所以在门户语境下要补上，
 * 并把标题对齐账户页的排版 —— 否则它比「我的档案」高出一截、标题小一号，
 * 用户会以为自己点错了地方。</p>
 */
const route = useRoute()
const isPortal = computed(() => route.meta.portal === true)

/** 色卡取值与 ui/styles/theme.css 对齐：改动主题时两处一起改 */
const SWATCH: Record<ThemeId, { bg: string; accent: string }> = {
  paper: { bg: '#faf9f6', accent: '#c0453a' },
  night: { bg: '#121514', accent: '#d8b35e' },
  gold: { bg: '#fbf6ea', accent: '#b08029' },
  jade: { bg: '#f4f8f7', accent: '#3f7d6c' },
}

const resetDone = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined

const currentLocale = computed<Locale>(() => matchLocale(locale.value))
const currentThemeName = computed(() =>
  themeMode.value === 'system' ? t('settings.themeSystem') : t(labelKeys[resolvedTheme.value]),
)

function modeLabel(mode: ThemeMode): string {
  return mode === 'system' ? t('settings.themeSystem') : t(labelKeys[mode])
}

function swatchStyle(mode: ThemeMode): Record<string, string> {
  if (mode === 'system') {
    // 「跟随系统」没有单一底色：用一半浅一半深表达"会变"
    return {
      background: `linear-gradient(105deg, ${SWATCH.paper.bg} 0 48%, ${SWATCH.night.bg} 52% 100%)`,
      '--swatch-accent': SWATCH.paper.accent,
    }
  }
  const { bg, accent } = SWATCH[mode]
  return { background: bg, '--swatch-accent': accent }
}

function pickTheme(mode: ThemeMode): void {
  selectTheme(mode)
}

function pickLocale(next: Locale): void {
  // 走 applyLocale 而不是直接改 i18n.global.locale：后者不会同步 <html lang/dir>
  applyLocale(next)
}

/** 下拉框的选项文案：语言用自身写法，附地区消歧（只说 English，英美新三地不知道是哪个） */
function localeOptionLabel(item: Locale): string {
  const meta = LOCALE_META[item]
  return `${meta.label} · ${meta.region}`
}

function handleLocaleChange(event: Event): void {
  pickLocale((event.target as HTMLSelectElement).value as Locale)
}

function handleReset(): void {
  resetTheme()
  // 与首访一致：恢复默认不是「恢复浏览器语言」，否则重置后界面语言又变了一个
  applyLocale(DEFAULT_LOCALE)
  resetDone.value = true
  if (resetTimer !== undefined) {
    clearTimeout(resetTimer)
  }
  resetTimer = setTimeout(() => {
    resetDone.value = false
  }, 2400)
}

/* ---------------------------------------------------------------------------
 * 账号偏好同步
 *
 * 拉取与回写由 `@/preferences/sync` 负责（启动期挂监听），本页只做两件事：
 * 展示当前同步状态、提供「立即拉取」与「重置账号偏好」两个显式动作。
 * 这样设置页不必知道偏好存在哪个后端的哪个表。
 * ------------------------------------------------------------------------- */
const {
  state: syncState,
  errorMessage: syncError,
  pull: pullPreference,
  resetRemote: resetRemotePreference,
} = usePreferenceSync()

const resetRemoteDone = ref(false)
let resetRemoteTimer: ReturnType<typeof setTimeout> | undefined

const syncStateLabel = computed(() => {
  switch (syncState.value) {
    case 'synced':
      return t('settings.syncSynced')
    case 'loading':
      return t('settings.syncLoading')
    case 'error':
      return t('settings.syncError')
    case 'disabled':
      return t('settings.syncDisabled')
    default:
      return t('settings.syncIdle')
  }
})

/** 同步按钮在「不可用」与「进行中」时都禁用：重复点击只会多打一次接口 */
const syncDisabled = computed(
  () => syncState.value === 'disabled' || syncState.value === 'loading',
)

async function handlePullPreference(): Promise<void> {
  await pullPreference()
}

async function handleResetRemote(): Promise<void> {
  await resetRemotePreference()
  resetRemoteDone.value = true
  if (resetRemoteTimer !== undefined) {
    clearTimeout(resetRemoteTimer)
  }
  resetRemoteTimer = setTimeout(() => {
    resetRemoteDone.value = false
  }, 2400)
}

const version = import.meta.env.VITE_PC_VERSION ?? 'dev'
</script>

<template>
  <section class="settings" :class="{ 'settings--portal': isPortal }">
    <header class="settings__head">
      <h1 class="settings__title">{{ t('settings.title') }}</h1>
      <p class="settings__subtitle">{{ t('settings.subtitle') }}</p>
    </header>

    <section class="settings__group">
      <h2 class="settings__group-title">{{ t('settings.groupAppearance') }}</h2>

      <div class="settings__field">
        <div class="settings__label">
          <span class="settings__label-main">{{ t('settings.theme') }}</span>
          <small class="settings__label-hint">{{ t('settings.themeHint') }}</small>
        </div>

        <div class="theme-grid">
          <button
            v-for="mode in modes"
            :key="mode"
            class="theme-card"
            :class="{ 'is-active': themeMode === mode }"
            type="button"
            :aria-pressed="themeMode === mode"
            @click="pickTheme(mode)"
          >
            <span class="theme-card__swatch" :style="swatchStyle(mode)" />
            <span class="theme-card__name">{{ modeLabel(mode) }}</span>
          </button>
        </div>
      </div>

      <p v-if="themeMode === 'system'" class="settings__hint">{{ t('settings.themeSystemHint') }}</p>
    </section>

    <section class="settings__group">
      <h2 class="settings__group-title">{{ t('settings.groupLanguage') }}</h2>
      <p class="settings__hint">{{ t('settings.languageHint') }}</p>

      <!--
        下拉框而不是 13 行列表：语言是单选，选中即生效，
        列表形态把「一个当前值」铺成了整屏选项，设置页被它撑得只剩滚动。
        选项保留「地区」后缀 —— 只说 English，英美新三地用户不知道是哪一个。
      -->
      <div class="settings__field">
        <label class="settings__label" for="settings-locale">
          <span class="settings__label-main">{{ t('settings.language') }}</span>
        </label>
        <select
          id="settings-locale"
          class="settings__select"
          :value="currentLocale"
          @change="handleLocaleChange"
        >
          <option v-for="item in SUPPORTED_LOCALES" :key="item" :value="item">
            {{ localeOptionLabel(item) }}
          </option>
        </select>
      </div>

      <p v-if="LOCALE_META[currentLocale].coverage === 'partial'" class="settings__hint">
        {{ t('settings.localePartial') }}
      </p>
    </section>

    <section class="settings__group">
      <h2 class="settings__group-title">{{ t('settings.groupData') }}</h2>

      <div class="settings__field">
        <div class="settings__label">
          <span class="settings__label-main">{{ t('settings.reset') }}</span>
          <small class="settings__label-hint">{{ t('settings.resetHint') }}</small>
        </div>
        <button class="settings__button" type="button" @click="handleReset">
          {{ t('common.reset') }}
        </button>
      </div>

      <p v-if="resetDone" class="settings__ok">{{ t('settings.resetDone') }}</p>
    </section>

    <section class="settings__group">
      <h2 class="settings__group-title">{{ t('settings.groupAccountPrefs') }}</h2>
      <p class="settings__hint">{{ t('settings.accountPrefsHint') }}</p>

      <div class="settings__field">
        <div class="settings__label">
          <span class="settings__label-main">{{ t('settings.syncState') }}</span>
          <small class="settings__label-hint">{{ t('settings.syncStateHint') }}</small>
        </div>
        <span class="settings__status">{{ syncStateLabel }}</span>
      </div>

      <p v-if="syncError !== ''" class="settings__error">{{ syncError }}</p>

      <div class="settings__actions">
        <button class="settings__button" type="button" :disabled="syncDisabled" @click="handlePullPreference">
          {{ t('settings.syncNow') }}
        </button>
        <button class="settings__button" type="button" :disabled="syncDisabled" @click="handleResetRemote">
          {{ t('settings.resetRemote') }}
        </button>
      </div>

      <p v-if="resetRemoteDone" class="settings__ok">{{ t('settings.resetRemoteDone') }}</p>
    </section>

    <section class="settings__group">
      <h2 class="settings__group-title">{{ t('settings.groupAbout') }}</h2>
      <dl class="settings__meta">
        <div class="settings__meta-row">
          <dt>{{ t('settings.version') }}</dt>
          <dd>{{ version }}</dd>
        </div>
        <div class="settings__meta-row">
          <dt>{{ t('settings.themeName') }}</dt>
          <dd>{{ currentThemeName }}</dd>
        </div>
        <div class="settings__meta-row">
          <dt>{{ t('settings.localeName') }}</dt>
          <dd>{{ localeLabel(currentLocale) }}</dd>
        </div>
      </dl>
    </section>
  </section>
</template>

<style scoped>
.settings {
  max-width: 760px;
  color: var(--ink);
}

.settings__head {
  margin-bottom: 28px;
}

.settings__title {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 600;
}

.settings__subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-2);
}

/*
 * 门户语境（/account/settings）：页边距与标题排版跟账户页保持一致。
 * 栏宽 900 与账户页其他栏目对齐，比后台布局的 760 略宽一档。
 */
.settings--portal {
  max-width: 900px;
  padding: 56px var(--gutter) 96px 32px;
}

.settings--portal .settings__head {
  padding-bottom: 28px;
  border-bottom: 1px solid var(--line);
}

.settings--portal .settings__title {
  font-family: var(--serif);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.01em;
}

.settings--portal .settings__subtitle {
  max-width: 560px;
  margin-top: 12px;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-3);
}

@media (width <= 960px) {
  .settings--portal {
    padding: 40px 16px 72px;
  }
}

.settings__group {
  padding-top: 20px;
  margin-bottom: 20px;
  border-top: 1px solid var(--line);
}

.settings__group-title {
  margin: 0 0 14px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ink-3);
}

.settings__field {
  display: flex;
  gap: 24px;
  align-items: flex-start;
  justify-content: space-between;
}

.settings__label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 180px;
}

.settings__label-main {
  font-size: 14px;
}

.settings__label-hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-3);
}

.settings__hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-3);
}

.settings__ok {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--jade);
}

.settings__error {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: #d93026;
}

/* 同步状态是一枚「值」，与左侧标签同一行基线对齐，因此不用按钮那套边框样式 */
.settings__status {
  font-size: 12.5px;
  color: var(--ink-2);
}

.settings__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}

/* ---------------- 主题色卡 ---------------- */
/*
 * 92 而不是 104：五张卡片在 760 栏宽（减去左侧标签）里正好排成一行。
 * 104 时最后一张「松石」会掉到第二行孤零零一个，看起来像漏了第六个主题。
 */
.theme-grid {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 10px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  font: inherit;
  color: var(--ink-2);
  text-align: left;
  cursor: pointer;
  background: var(--c-surface);
  border: 1px solid var(--line);
  border-radius: 8px;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.theme-card:hover {
  border-color: var(--gold-line);
}

.theme-card.is-active {
  color: var(--ink);
  border-color: var(--gold);
  box-shadow: 0 0 0 1px var(--gold) inset;
}

.theme-card__swatch {
  position: relative;
  display: block;
  height: 40px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 5px;
}

/* 右三分之一是主色：用户看的是"强调色长什么样"，不是一块纯色 */
.theme-card__swatch::after {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 34%;
  content: '';
  background: var(--swatch-accent);
}

.theme-card__name {
  font-size: 12.5px;
}

/* ---------------- 语言下拉 ---------------- */
.settings__select {
  min-width: 240px;
  max-width: 340px;
  padding: 7px 10px;
  font: inherit;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
  background: var(--c-surface);
  border: 1px solid var(--line);
  border-radius: 6px;
}

.settings__select:hover {
  border-color: var(--gold-line);
}

.settings__select:focus-visible {
  outline: 2px solid var(--gold-line);
  outline-offset: 1px;
}

/* ---------------- 本机数据 / 关于 ---------------- */
.settings__button {
  padding: 7px 16px;
  font: inherit;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
  background: var(--c-surface);
  border: 1px solid var(--line);
  border-radius: 6px;
}

.settings__button:hover {
  border-color: var(--gold-line);
  background: var(--c-hover);
}

.settings__meta {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
}

.settings__meta-row {
  display: flex;
  gap: 16px;
  font-size: 13px;
}

.settings__meta-row dt {
  min-width: 96px;
  color: var(--ink-3);
}

.settings__meta-row dd {
  margin: 0;
  color: var(--ink);
}

@media (width <= 720px) {
  .settings__field {
    flex-direction: column;
    gap: 12px;
  }

  .theme-grid {
    width: 100%;
  }
}
</style>
