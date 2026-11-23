<script setup lang="ts">
import type { ArchiveGroup, ArchiveNote, ArchiveProfile, ArchiveTag } from '@hlw/contracts'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AccountEmpty from '../../components/account-empty.vue'
import AccountPage from '../../components/account-page.vue'
import {
  deleteArchive,
  deleteArchives,
  exportInsight,
  fetchExportCapabilities,
  listArchiveGroups,
  listArchiveNotes,
  listArchiveTags,
  listArchives,
  type ExportFormat,
} from '@/archive/api'
import { findDivination, selectDivinations } from '@/ui/registry/module-registry'

/**
 * 档案列表：两个口径共用一个组件。
 *
 * <h3>为什么一个组件、两条路由</h3>
 * <p>「我的档案」与「排盘记录」查的是同一张表，差别只有 `draft` 与排序：
 * 前者是用户主动存下的，后者是起盘时自动留下的。做成两个组件会立刻出现
 * 两份分页、两份空态、两份详情展开，改一处忘一处。因此口径收进 `meta.scope`，
 * 侧栏仍是两个独立入口 —— 用户不必先进一个页面再找 tab。</p>
 *
 * <h3>门类筛选为什么不再写死</h3>
 * <p>改由注册表提供：模块在 manifest 里登记 `divination`，这里只问「现在有哪些门类」。
 * 于是新增一门术数不用改本页，下架一门也不会留下筛不出东西的死选项。</p>
 *
 * <h3>为什么不解析完整盘面</h3>
 * <p>`outputData` 的结构由排盘引擎与小程序消费方共同定义，PC 端若按猜测反序列化，
 * 引擎一改字段就会静默显示半张盘。因此只读稳定字段，原始 JSON 折叠展示 ——
 * 宁可少显示，也不显示错的。回看交给对应门类的页面自己解析。</p>
 */
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const PAGE_SIZE = 10

type Scope = 'archive' | 'record'

/** 口径来自路由 meta；直接访问未知值时按「我的档案」处理，避免空白页 */
const scope = computed<Scope>(() => (route.meta.scope === 'record' ? 'record' : 'archive'))

const divinations = computed(() => selectDivinations())

const items = ref<ArchiveProfile[]>([])
const total = ref(0)
const pageNo = ref(1)
const typeFilter = ref(0)
/** 空串 = 全部分组；其余为 groupId */
const groupFilter = ref('')
const groups = ref<ArchiveGroup[]>([])
const keyword = ref('')
const loading = ref(false)
const errorMessage = ref('')
/** 已展开的档案 id；同时只展开一条，避免长列表里多张盘互相挤 */
const expandedId = ref<string | null>(null)
const notes = ref<ArchiveNote[]>([])
const notesLoading = ref(false)
const deletingId = ref<string | null>(null)
/** 批量选择：跨页不保留，翻页即清空 —— 用户看不到第一页还勾着什么 */
const selected = ref<Set<string>>(new Set())
const bulkDeleting = ref(false)

const title = computed(() => (scope.value === 'record' ? t('account.history') : t('account.records')))
const lead = computed(() =>
  scope.value === 'record' ? t('account.historyLead') : t('account.recordsLead'),
)
const emptyTitle = computed(() =>
  scope.value === 'record' ? t('account.historyEmpty') : t('account.recordsEmpty'),
)
const emptyHint = computed(() =>
  scope.value === 'record' ? t('account.historyHint') : t('account.recordsHint'),
)

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const isEmpty = computed(() => !loading.value && errorMessage.value === '' && items.value.length === 0)
const allSelected = computed(
  () => items.value.length > 0 && items.value.every((item) => selected.value.has(item.id)),
)

async function load(): Promise<void> {
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await listArchives({
      pageNo: pageNo.value,
      pageSize: PAGE_SIZE,
      ...(typeFilter.value === 0 ? {} : { divinationType: typeFilter.value }),
      ...(groupFilter.value === '' ? {} : { groupId: groupFilter.value }),
      keyword: keyword.value.trim(),
      // 档案 = 用户存过的（draft:false）按起盘时间；记录 = 未保存的起盘（draft:true）按创建时间
      draft: scope.value === 'record',
      orderBy: scope.value === 'record' ? 'create_time' : 'event_time',
    })
    items.value = result.list ?? []
    total.value = result.total ?? 0
    selected.value = new Set()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('account.loadFailed')
    items.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function search(): void {
  pageNo.value = 1
  expandedId.value = null
  void load()
}

function changeType(value: number): void {
  typeFilter.value = value
  search()
}

function changeGroup(value: string): void {
  groupFilter.value = value
  search()
}

/**
 * 分组下拉的数据源。
 *
 * <p>拉取失败不阻断列表：分组只是筛选维度，看不到下拉的用户仍然可以按门类与关键字找，
 * 而把整页变成错误态等于为了一个筛选项牺牲全部内容。</p>
 */
async function loadGroups(): Promise<void> {
  try {
    groups.value = await listArchiveGroups()
  } catch {
    groups.value = []
  }
}

/** 分组名：档案里只存 groupId，列表接口不回传名称 */
function groupName(id: string | null | undefined): string {
  if (id === undefined || id === null || id === '') return t('account.groupNone')
  return groups.value.find((group) => group.id === id)?.name ?? t('account.groupUnknown')
}

function changePage(delta: number): void {
  const next = pageNo.value + delta
  if (next < 1 || next > totalPages.value) return
  pageNo.value = next
  expandedId.value = null
  void load()
}

/** 门类名来自模块自己的登记；查不到说明该门类已下架，历史档案仍要能显示 */
function typeLabel(type: number | undefined): string {
  if (type === undefined) return t('account.typeUnknown')
  return findDivination(type)?.label ?? t('account.typeUnknown')
}

function formatTime(value: number | null | undefined): string {
  if (value === undefined || value === null) return t('account.timeUnknown')
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

/**
 * 备注正文的展示文本。
 *
 * <p>按后端返回的 `contentFormat` 分派，不再靠「首字符是不是 `{`」猜：那条规则在导出侧
 * 还有一份实现（trim 后判断、且认 `raw` 字段），两边已经开始分叉，会出现
 * 「导出正常、档案页却显示一整段 JSON」。</p>
 *
 * <p>`contentFormat` 缺失时按 Markdown 处理 —— 新数据一律是 1，缺失只可能来自旧接口。</p>
 */
/**
 * 已展开全文的解读记录 id。
 *
 * <p>AI 解读通常两三千字，一条就够铺满整屏。全部展开会让「这条档案是什么盘」的信息
 * 被顶到视口之外 —— 回看时先看到档案、再决定要不要读长文，才是合理的顺序。</p>
 */
const openNoteIds = ref<Set<string>>(new Set())

/** 超过这个字数才折叠：短备注（「已验证」这类）折起来反而多点一次 */
const NOTE_COLLAPSE_CHARS = 260

function isNoteLong(content?: string): boolean {
  return (content ?? '').length > NOTE_COLLAPSE_CHARS
}

function isNoteOpen(id: string): boolean {
  return openNoteIds.value.has(id)
}

function toggleNote(id: string): void {
  const next = new Set(openNoteIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  openNoteIds.value = next
}

/**
 * 导出进行中的按钮标识（`noteId-format`）。
 *
 * <p>同时只允许一个导出：后端有并发闸门（信号量 2），界面上再连点只会让两个请求
 * 争抢同一个名额，失败的那个还会覆盖成功提示。</p>
 */
const exporting = ref('')

/**
 * PDF 是否可用。
 *
 * <p>PDF 依赖服务端引擎（Aspose 授权 / 兜底渲染器），前端判断不了；探测失败时按可用处理，
 * 让用户点一次拿到真实错误，而不是因为一次网络抖动把按钮永久置灰。</p>
 */
const pdfAvailable = ref(true)
fetchExportCapabilities()
  .then((capabilities) => {
    pdfAvailable.value = capabilities.pdfAvailable
  })
  .catch(() => {
    pdfAvailable.value = true
  })

/**
 * PDF 按钮文案。
 *
 * <p>不可用时直接把原因写在按钮上，而不是只挂 {@code title} —— 列表里每行都有这个按钮，
 * 逐个弹 tooltip 既啰嗦又不可靠（disabled 元素在部分浏览器不触发 tooltip，触屏更拿不到）。</p>
 */
function pdfLabel(noteId: string): string {
  if (!pdfAvailable.value) {
    return t('account.exportPdfShort')
  }
  return exporting.value === `${noteId}-pdf` ? t('account.exporting') : t('account.exportPdf')
}

/**
 * 导出某条解读为 Word / PDF。
 *
 * <p>用 Blob + 临时 a 标签触发下载，而不是 `window.open`：后者会把 token 暴露在 URL 上，
 * 且 POST 请求无法用 window.open 发出。</p>
 */
async function handleExport(note: ArchiveNote, format: ExportFormat): Promise<void> {
  if (exporting.value !== '') {
    return
  }
  exporting.value = `${note.id}-${format}`
  errorMessage.value = ''
  try {
    const { blob, fileName } = await exportInsight(note.id, format)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    // 优先服务端建议名（doc-header.yaml 配置），否则沿用档案标题
    link.download = fileName === '' ? `${note.title ?? '解读'}.${format}` : fileName
    link.click()
    URL.revokeObjectURL(url)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('account.exportFailed')
  } finally {
    exporting.value = ''
  }
}

function noteText(note: ArchiveNote): string {
  const raw = note.content ?? ''
  // 1（或缺失）= Markdown，直接显示；只有明确标了 2 才按 JSON 信封解析
  if (note.contentFormat !== 2) {
    return raw
  }
  try {
    const parsed = JSON.parse(raw) as { text?: unknown; raw?: unknown }
    if (typeof parsed.text === 'string') return parsed.text
    if (typeof parsed.raw === 'string') return parsed.raw
    return raw
  } catch {
    return raw
  }
}

/**
 * 回看目标：门类模块自己声明怎么从档案跳回它的页面。
 *
 * 档案页因此不需要知道「八字页的路径」或「八字怎么还原」——
 * 那是八字模块的知识，模块下架后这里自然没有回看入口。
 */
function canReview(profile: ArchiveProfile): boolean {
  return findDivination(profile.divinationType)?.review !== undefined
}

function review(profile: ArchiveProfile): void {
  const target = findDivination(profile.divinationType)?.review?.(profile)
  if (target === null || target === undefined) return
  void router.push({ path: target.path, query: target.query })
}

/** 标签名缓存，按门类分桶：系统标签是按门类下发的，八字的标签不该出现在六爻档案上 */
const tagCache = ref<Record<number, ArchiveTag[]>>({})

async function ensureTags(type: number | undefined): Promise<void> {
  if (type === undefined || tagCache.value[type] !== undefined) return
  try {
    const list = await listArchiveTags(type)
    tagCache.value = { ...tagCache.value, [type]: list ?? [] }
  } catch {
    // 标签是附加信息，拉不到就不显示 chips，不影响档案本身
    tagCache.value = { ...tagCache.value, [type]: [] }
  }
}

/** 档案里只存 tagId；查不到名字（标签已被删）的 id 直接不显示，不拿 id 凑数 */
function tagNames(profile: ArchiveProfile): string[] {
  const ids = profile.tagIds ?? []
  if (ids.length === 0) return []
  const known = tagCache.value[profile.divinationType] ?? []
  return ids
    .map((id) => known.find((tag) => tag.id === id)?.name)
    .filter((name): name is string => name !== undefined)
}

async function toggle(profile: ArchiveProfile): Promise<void> {
  if (expandedId.value === profile.id) {
    expandedId.value = null
    notes.value = []
    return
  }
  expandedId.value = profile.id
  notes.value = []
  notesLoading.value = true
  void ensureTags(profile.divinationType)
  try {
    notes.value = await listArchiveNotes(profile.id)
  } catch {
    // 备注是附加信息，拉不到不影响看档案本体
    notes.value = []
  } finally {
    notesLoading.value = false
  }
}

function toggleSelect(id: string): void {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function toggleSelectAll(): void {
  if (allSelected.value) {
    selected.value = new Set()
    return
  }
  selected.value = new Set(items.value.map((item) => item.id))
}

async function remove(profile: ArchiveProfile): Promise<void> {
  if (!window.confirm(t('account.deleteConfirm', { name: profile.name ?? t('account.noName') }))) {
    return
  }
  deletingId.value = profile.id
  try {
    await deleteArchive(profile.id)
    if (expandedId.value === profile.id) expandedId.value = null
    // 删掉当前页最后一条时回退一页，避免停在空页
    if (items.value.length === 1 && pageNo.value > 1) pageNo.value -= 1
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('account.deleteFailed')
  } finally {
    deletingId.value = null
  }
}

/**
 * 批量删除。
 *
 * <p>后端会跳过不属于当前账号的 id 并返回实际删除条数，因此不能假定「都删了」：
 * 数量对不上时如实说明，否则用户会以为剩下的几条还在别处。</p>
 */
async function removeSelected(): Promise<void> {
  const ids = [...selected.value]
  if (ids.length === 0) return
  if (!window.confirm(t('account.deleteSelectedConfirm', { count: ids.length }))) return

  bulkDeleting.value = true
  errorMessage.value = ''
  try {
    const done = await deleteArchives(ids)
    if (done < ids.length) {
      errorMessage.value = t('account.deletePartial', { done, asked: ids.length })
    }
    selected.value = new Set()
    if (expandedId.value !== null && ids.includes(expandedId.value)) expandedId.value = null
    if (items.value.length === ids.length && pageNo.value > 1) pageNo.value -= 1
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('account.deleteFailed')
  } finally {
    bulkDeleting.value = false
  }
}

onMounted(() => {
  void loadGroups()
  void load()
})

// 两条路由共用一个组件实例，切路由不会重新挂载 —— 不监听就会停在上一口径的数据上
watch(scope, () => {
  typeFilter.value = 0
  groupFilter.value = ''
  keyword.value = ''
  expandedId.value = null
  pageNo.value = 1
  void load()
})
</script>

<template>
  <AccountPage :title="title" :lead="lead">
    <div class="ar__filters">
      <div class="ar__types">
        <button
          type="button"
          class="ar__type"
          :class="{ 'is-active': typeFilter === 0 }"
          @click="changeType(0)"
        >
          {{ t('account.typeAll') }}
        </button>
        <button
          v-for="item in divinations"
          :key="item.type"
          type="button"
          class="ar__type"
          :class="{ 'is-active': typeFilter === item.type }"
          @click="changeType(item.type)"
        >
          {{ item.label }}
        </button>
      </div>

      <!--
        分组紧邻门类 chips：两者都是「缩小范围」的条件，读起来是「全部门类 + 某分组」
        一句话。原先它夹在搜索框与搜索按钮之间，看起来像搜索的一个参数，
        而它其实与关键字无关 —— 改分组会重新查询，但不读关键字。
        只有在建过分组之后才出现：没有分组却给一个「全部分组」的下拉，是纯噪音。
      -->
      <select
        v-if="groups.length > 0"
        class="ar__group"
        :value="groupFilter"
        :aria-label="t('account.group')"
        @change="changeGroup(($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ t('account.groupAll') }}</option>
        <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option>
      </select>

      <form class="ar__search" @submit.prevent="search">
        <input
          v-model="keyword"
          class="ar__input"
          type="search"
          :placeholder="t('account.searchPlaceholder')"
        />
        <button class="ar__search-btn" type="submit">{{ t('account.search') }}</button>
      </form>
    </div>

    <p v-if="errorMessage !== ''" class="ar__error">{{ errorMessage }}</p>

    <div v-if="selected.size > 0" class="ar__bulk">
      <span class="ar__bulk-count">{{ t('account.selectedCount', { count: selected.size }) }}</span>
      <button class="ar__bulk-btn" type="button" :disabled="bulkDeleting" @click="removeSelected">
        {{ t('account.deleteSelected') }}
      </button>
      <button class="ar__bulk-cancel" type="button" @click="selected = new Set()">
        {{ t('common.cancel') }}
      </button>
    </div>

    <p v-if="loading" class="ar__loading">{{ t('account.loading') }}</p>

    <AccountEmpty
      v-else-if="isEmpty"
      :title="emptyTitle"
      :hint="emptyHint"
      :cta-text="t('account.goChart')"
      cta-to="/bazi"
    />

    <template v-else>
      <div class="ar__count-row">
        <p class="ar__count">{{ t('account.totalCount', { total }) }}</p>
        <button class="ar__select-all" type="button" @click="toggleSelectAll">
          {{ t('account.selectAll') }}
        </button>
      </div>

      <ul class="ar__list">
        <li v-for="profile in items" :key="profile.id" class="ar__item">
          <div class="ar__row">
            <input
              class="ar__check"
              type="checkbox"
              :checked="selected.has(profile.id)"
              :aria-label="profile.name ?? t('account.noName')"
              @change="toggleSelect(profile.id)"
            />
            <button class="ar__main" type="button" @click="toggle(profile)">
              <span class="ar__name">{{ profile.name ?? t('account.noName') }}</span>
              <span class="ar__tag">{{ typeLabel(profile.divinationType) }}</span>
              <span class="ar__time">{{ formatTime(profile.eventTime) }}</span>
            </button>

            <button v-if="canReview(profile)" class="ar__review" type="button" @click="review(profile)">
              {{ t('account.review') }}
            </button>

            <button
              class="ar__delete"
              type="button"
              :disabled="deletingId === profile.id"
              @click="remove(profile)"
            >
              {{ t('account.delete') }}
            </button>
          </div>

          <div v-if="expandedId === profile.id" class="ar__detail">
            <dl class="ar__meta">
              <!-- createTime 是建档时间（落库那一刻），草稿与已保存档案都有；
                   仍保留 v-if，兼容尚未升级的后端版本（字段缺失时不渲染空行） -->
              <div v-if="profile.createTime" class="ar__field">
                <dt>{{ t('account.savedAt') }}</dt>
                <dd>{{ formatTime(profile.createTime) }}</dd>
              </div>
              <div class="ar__field">
                <dt>{{ t('account.eventTime') }}</dt>
                <dd>{{ formatTime(profile.eventTime) }}</dd>
              </div>
              <div v-if="profile.birthPlace" class="ar__field">
                <dt>{{ t('account.birthPlace') }}</dt>
                <dd>{{ profile.birthPlace }}</dd>
              </div>
              <div class="ar__field">
                <dt>{{ t('account.group') }}</dt>
                <dd>{{ groupName(profile.groupId) }}</dd>
              </div>
              <div v-if="tagNames(profile).length > 0" class="ar__field">
                <dt>{{ t('account.tags') }}</dt>
                <dd class="ar__chips">
                  <span v-for="name in tagNames(profile)" :key="name" class="ar__chip">{{ name }}</span>
                </dd>
              </div>
              <div v-if="profile.inputGanzhi" class="ar__field">
                <dt>{{ t('account.inputGanzhi') }}</dt>
                <dd>{{ profile.inputGanzhi }}</dd>
              </div>
              <div v-if="profile.matter" class="ar__field">
                <dt>{{ t('account.matter') }}</dt>
                <dd>{{ profile.matter }}</dd>
              </div>
            </dl>

            <p v-if="profile.remark" class="ar__remark">{{ profile.remark }}</p>

            <details v-if="profile.outputData" class="ar__raw">
              <summary>{{ t('account.rawOutput') }}</summary>
              <pre>{{ profile.outputData }}</pre>
            </details>

            <div class="ar__notes">
              <h3 class="ar__notes-title">{{ t('account.notes') }}</h3>
              <p v-if="notesLoading" class="ar__notes-hint">{{ t('account.loading') }}</p>
              <p v-else-if="notes.length === 0" class="ar__notes-hint">{{ t('account.notesEmpty') }}</p>
              <ul v-else class="ar__note-list">
                <li v-for="note in notes" :key="note.id" class="ar__note">
                  <p class="ar__note-head">
                    <span>
                      <!-- type=3 是 AI 解读，人工笔记是 1/2；不标出来两种记录分不清 -->
                      <em v-if="note.type === 3" class="ar__note-tag">{{ t('account.noteAi') }}</em>
                      <!--
                        genTruncated 是数据库生成列派生的三态：1=确认截断 0=完整 缺省=未知。
                        只在 === 1 时出声 —— 历史数据（缺省）不能被打成「不完整」，
                        否则整页老记录都挂上角标，真截断的反而被淹没。
                      -->
                      <em
                        v-if="note.genTruncated === 1"
                        class="ar__note-tag is-warn"
                        :title="t('account.noteTruncatedHint')"
                      >
                        {{ t('account.noteTruncated') }}
                      </em>
                      {{ note.title ?? t('account.noteUntitled') }}
                    </span>
                    <time>{{ formatTime(note.createTime) }}</time>
                  </p>
                  <p
                    class="ar__note-body"
                    :class="{ 'is-collapsed': isNoteLong(note.content) && !isNoteOpen(note.id) }"
                  >
                    {{ noteText(note) }}
                  </p>
                  <div class="ar__note-actions">
                    <button
                      v-if="isNoteLong(note.content)"
                      class="ar__note-toggle"
                      type="button"
                      @click="toggleNote(note.id)"
                    >
                      {{ isNoteOpen(note.id) ? t('account.noteCollapse') : t('account.noteExpand') }}
                    </button>
                    <!--
                      只在 type=3（AI 解读）上给导出：笔记/日记是用户手写的短文本，
                      导出成 Word 意义不大，反而让每条记录都多两个按钮。
                    -->
                    <span v-if="note.type === 3" class="ar__note-export">
                      <button
                        type="button"
                        :disabled="exporting !== ''"
                        @click="handleExport(note, 'docx')"
                      >
                        {{ exporting === `${note.id}-docx` ? t('account.exporting') : t('account.exportWord') }}
                      </button>
                      <button
                        type="button"
                        :disabled="exporting !== '' || !pdfAvailable"
                        :title="pdfAvailable ? '' : t('account.exportPdfUnavailable')"
                        @click="handleExport(note, 'pdf')"
                      >
                        {{ pdfLabel(note.id) }}
                      </button>
                    </span>
                  </div>
                </li>
              </ul>
            </div>
          </div>
        </li>
      </ul>

      <div v-if="totalPages > 1" class="ar__pager">
        <button type="button" :disabled="pageNo <= 1" @click="changePage(-1)">
          {{ t('account.prevPage') }}
        </button>
        <span class="ar__pager-text">{{ pageNo }} / {{ totalPages }}</span>
        <button type="button" :disabled="pageNo >= totalPages" @click="changePage(1)">
          {{ t('account.nextPage') }}
        </button>
      </div>
    </template>
  </AccountPage>
</template>

<style scoped>
.ar__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  /* 不再 space-between：三段（门类 / 分组 / 搜索）会被均分成「左中右」，
     而分组应当紧贴门类。改为整体靠左 + 搜索自己 margin-left:auto 顶到右边 */
  justify-content: flex-start;
  padding: 20px 0 16px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.ar__types {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ar__type {
  padding: 5px 12px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: none;
  border: 1px solid transparent;
  border-radius: 999px;
}

.ar__type.is-active {
  color: var(--vermilion, #a8372a);
  border-color: var(--line, #e4e0d6);
  background: var(--surface, #fff);
}

.ar__search {
  display: flex;
  gap: 8px;
  /* 搜索是独立维度，靠右独立成组 */
  margin-left: auto;
}

.ar__input {
  width: 180px;
  padding: 7px 11px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink, #0b0e0d);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 5px;
  outline: none;
}

.ar__search-btn {
  padding: 7px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 5px;
}

.ar__group {
  max-width: 140px;
  padding: 7px 9px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 5px;
  outline: none;
}

.ar__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ar__chip {
  padding: 1px 8px;
  font-size: 11.5px;
  color: #7a5c12;
  background: var(--gold-12, rgb(200 162 74 / 12%));
  border-radius: 999px;
}

.ar__bulk {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  padding: 10px 14px;
  margin-top: 14px;
  background: rgb(168 55 42 / 6%);
  border-radius: 5px;
}

.ar__bulk-count {
  font-size: 12.5px;
  color: var(--vermilion, #a8372a);
}

.ar__bulk-btn {
  padding: 5px 12px;
  font-family: inherit;
  font-size: 12.5px;
  color: #d93026;
  cursor: pointer;
  background: var(--surface, #fff);
  border: 1px solid rgb(217 48 38 / 35%);
  border-radius: 999px;
}

.ar__bulk-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.ar__bulk-cancel {
  padding: 5px 10px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: none;
  border: none;
}

.ar__error {
  margin: 20px 0 0;
  font-size: 13px;
  color: #d93026;
}

.ar__loading,
.ar__count {
  margin: 20px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.ar__count-row {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: space-between;
}

.ar__select-all {
  margin-top: 20px;
  padding: 4px 10px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: none;
  border: none;
}

.ar__list {
  padding: 0;
  margin: 8px 0 0;
  list-style: none;
}

.ar__item {
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.ar__row {
  display: flex;
  gap: 12px;
  align-items: center;
}

.ar__check {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  accent-color: var(--vermilion, #a8372a);
  cursor: pointer;
}

.ar__main {
  display: flex;
  flex: 1;
  gap: 12px;
  align-items: center;
  padding: 15px 0;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: none;
}

.ar__name {
  flex: 1;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.ar__tag {
  padding: 2px 8px;
  font-size: 11.5px;
  color: var(--vermilion, #a8372a);
  background: rgb(168 55 42 / 6%);
  border-radius: 3px;
}

.ar__time {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ar__review {
  padding: 5px 12px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.ar__review:hover {
  color: var(--vermilion, #a8372a);
  border-color: var(--vermilion, #a8372a);
}

.ar__delete {
  padding: 5px 10px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: none;
  border: none;
}

.ar__delete:hover:enabled {
  color: #d93026;
}

.ar__delete:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.ar__detail {
  padding: 4px 0 22px;
}

.ar__meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px 24px;
  margin: 0 0 14px;
}

.ar__field {
  display: flex;
  gap: 8px;
  font-size: 12.5px;
}

.ar__field dt {
  flex: 0 0 auto;
  color: var(--ink-3, #8a908c);
}

.ar__field dd {
  margin: 0;
  color: var(--ink, #0b0e0d);
}

.ar__remark {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--ink-2, #4a514d);
}

.ar__raw {
  margin-bottom: 16px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.ar__raw pre {
  max-height: 260px;
  padding: 12px;
  overflow: auto;
  font-size: 11.5px;
  line-height: 1.6;
  background: var(--paper, #f7f5ef);
  border-radius: 5px;
}

.ar__notes-title {
  margin: 0 0 8px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.ar__notes-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.ar__note-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.ar__note {
  padding: 10px 0;
  border-top: 1px dashed var(--line, #e4e0d6);
}

.ar__note-head {
  display: flex;
  justify-content: space-between;
  margin: 0 0 4px;
  font-size: 12.5px;
  color: var(--ink-2, #4a514d);
}

.ar__note-head time {
  color: var(--ink-3, #8a908c);
}

.ar__note-body {
  margin: 0;
  font-size: 13px;
  line-height: 1.8;
  color: var(--ink, #0b0e0d);
  white-space: pre-wrap;
}

/* 折叠态：约 6 行，末尾用渐变暗示「还有下文」，避免看起来像被截断的 bug */
.ar__note-body.is-collapsed {
  max-height: 10.8em;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(#000 70%, transparent);
  mask-image: linear-gradient(#000 70%, transparent);
}

.ar__note-tag {
  padding: 0 6px;
  margin-right: 6px;
  font-size: 11px;
  font-style: normal;
  color: #7a5c12;
  background: var(--gold-12, rgb(200 162 74 / 12%));
  border-radius: 999px;
}

/* 完整性问题用告警色而不是金色：它说的是「这份内容不可全信」，与「这是 AI 生成」不是一回事 */
.ar__note-tag.is-warn {
  color: var(--danger, #b4553f);
  background: rgb(180 85 63 / 10%);
  cursor: help;
}

.ar__note-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-top: 6px;
}

.ar__note-toggle {
  padding: 0;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--gold, #c8a24a);
  cursor: pointer;
  background: transparent;
  border: 0;
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* 导出按钮靠右：与「展开全部」分开，避免读成同一个动作的两个状态 */
.ar__note-export {
  display: inline-flex;
  gap: 6px;
  margin-left: auto;
}

.ar__note-export button {
  padding: 3px 10px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.ar__note-export button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.ar__pager {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: center;
  padding: 24px 0 0;
}

.ar__pager button {
  padding: 6px 14px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink-2, #4a514d);
  cursor: pointer;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 5px;
}

.ar__pager button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.ar__pager-text {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

@media (width <= 720px) {
  .ar__search {
    width: 100%;
  }

  .ar__input {
    flex: 1;
    width: auto;
  }
}
</style>
