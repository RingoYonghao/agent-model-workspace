<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ArchiveGroup, ArchiveTag } from '@hlw/contracts'

import {
  createArchiveGroup,
  createArchiveTag,
  deleteArchiveGroup,
  listArchiveGroups,
  listArchiveTags,
  sortArchiveGroups,
  updateArchiveGroup,
} from '@/archive/api'

import type { ArchiveMetaState } from '../../composables/use-bazi-pan'

/**
 * 「归档信息」弹层：分组、标签、备注一次改完。
 *
 * <p><b>为什么三分合一而不是学小程序拆成两个弹层</b>：小程序受屏幕高度限制，
 * 分组和标签分开能少一次滚动；PC 上却变成「改个分组要开一个弹层、加个标签再开一个」，
 * 三次点击才回到原处。三者都是「存进去以后怎么找」的元信息，一次改完更贴近意图。</p>
 *
 * <p><b>为什么改的是草稿而不是直接改表单</b>：用户可能只是点开看看。
 * 直接写回表单会让「取消」变成假的 —— 取消了，标签却已经变了。</p>
 *
 * <p><b>为什么新建分组/标签要立刻发请求</b>：后端按名字幂等，同名直接返回已有记录。
 * 先建再选能保证「选中的 id」一定落库存在；攒到确定时再建，中途失败就丢一条。</p>
 */
const props = defineProps<{
  open: boolean
  modelValue: ArchiveMetaState
  /** 只取该门类的系统标签；分组与门类无关 */
  divinationType: number
}>()

const emit = defineEmits<{
  close: []
  'update:modelValue': [ArchiveMetaState]
}>()

const { t } = useI18n()

const REMARK_MAX = 500

const draft = reactive<ArchiveMetaState>({ groupName: '', tagIds: [], remark: '' })

const groups = ref<ArchiveGroup[]>([])
const tags = ref<ArchiveTag[]>([])
const loading = ref(false)
const loadError = ref('')
const newGroupName = ref('')
const newTagName = ref('')
const creatingGroup = ref(false)
const creatingTag = ref(false)
const createError = ref('')

/** 正在重命名的分组 id；null = 不在重命名态 */
const renameId = ref<string | null>(null)
const renameName = ref('')
/** 正在等待服务端返回的分组操作，用于禁用按钮防连点 */
const groupBusy = ref(false)

const groupOptions = computed(() => groups.value)
const selectedTags = computed(() => new Set(draft.tagIds))

/**
 * 可管理的分组 = 自建组。
 *
 * <p>内置组（`type=1`，如「未分组」「收藏」）是系统给的，改名或删除都会让
 * {@code resolveGroupId} 的语义漂移，后端也会直接拒绝 —— 前端不给入口，
 * 免得用户点完才看到报错。</p>
 */
const customGroups = computed(() => groups.value.filter((group) => group.type !== 1))

/** 当前选中的分组：只有它才显示「改名 / 删除 / 排序」这排操作 */
const activeGroup = computed<ArchiveGroup | null>(() => {
  if (draft.groupName === '') return null
  return customGroups.value.find((group) => group.name === draft.groupName) ?? null
})

const activeIndex = computed(() => {
  const current = activeGroup.value
  return current === null ? -1 : customGroups.value.findIndex((group) => group.id === current.id)
})

/**
 * 标签按「分类 → 标签」归拢。
 *
 * <p>系统标签有明确的分类（性格、运势…），自建标签没有分类，统一放进「我的标签」。
 * 判定用 `parentId` 是否指向一个存在的分类，而不是只看 `scope` ——
 * 系统里也可能有挂在根上的散标签。</p>
 */
const tagGroups = computed<{ key: string; title: string; items: ArchiveTag[] }[]>(() => {
  const categories = tags.value.filter((tag) => tag.type === 1)
  const categoryIds = new Set(categories.map((tag) => tag.id))
  const result: { key: string; title: string; items: ArchiveTag[] }[] = []

  for (const category of categories) {
    const items = tags.value.filter((tag) => tag.type === 2 && tag.parentId === category.id)
    if (items.length > 0) result.push({ key: category.id, title: category.name, items })
  }

  const loose = tags.value.filter(
    (tag) =>
      tag.type !== 1 &&
      (tag.parentId === undefined || tag.parentId === '' || !categoryIds.has(tag.parentId)),
  )
  if (loose.length > 0) result.push({ key: '__custom', title: t('bazi.tagCustom'), items: loose })

  return result
})

function resetDraft(): void {
  draft.groupName = props.modelValue.groupName
  draft.tagIds = [...props.modelValue.tagIds]
  draft.remark = props.modelValue.remark
  newGroupName.value = ''
  newTagName.value = ''
  createError.value = ''
  cancelRename()
}

async function loadMeta(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    // 两个接口互不依赖，并行发；任一失败都要让用户知道是哪一类没能加载
    const [groupList, tagList] = await Promise.all([
      listArchiveGroups(),
      listArchiveTags(props.divinationType),
    ])
    groups.value = groupList ?? []
    tags.value = tagList ?? []
  } catch (cause) {
    loadError.value = cause instanceof Error ? cause.message : t('bazi.metaLoadFailed')
  } finally {
    loading.value = false
  }
}

function toggleTag(id: string): void {
  draft.tagIds = draft.tagIds.includes(id)
    ? draft.tagIds.filter((item) => item !== id)
    : [...draft.tagIds, id]
}

function pickGroup(name: string): void {
  // 再点一次已选分组 = 取消选择，回到「未分组」
  draft.groupName = draft.groupName === name ? '' : name
}

async function addGroup(): Promise<void> {
  const name = newGroupName.value.trim()
  if (name === '' || creatingGroup.value) return
  creatingGroup.value = true
  createError.value = ''
  try {
    const group = await createArchiveGroup(name)
    if (!groups.value.some((item) => item.id === group.id)) groups.value = [...groups.value, group]
    draft.groupName = group.name
    newGroupName.value = ''
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : t('bazi.groupCreateFailed')
  } finally {
    creatingGroup.value = false
  }
}

/** 进入重命名态：把当前选中组的名字预填进去，用户改完回车提交 */
function startRename(): void {
  const current = activeGroup.value
  if (current === null) return
  renameId.value = current.id
  renameName.value = current.name
}

function cancelRename(): void {
  renameId.value = null
  renameName.value = ''
}

/**
 * 提交重命名。
 *
 * <p>名字没变就不发请求：后端的「同名（自己）直接返回」虽然不会出错，
 * 但多一次往返没有意义。</p>
 *
 * <p><b>草稿里的 groupName 必须跟着改</b>：它存的是名字而不是 id，
 * 改名后不改草稿，点「确定」时会拿旧名字回后端反查，查不到就落回「未分组」——
 * 用户会以为改名把分组弄丢了。</p>
 */
async function commitRename(): Promise<void> {
  const id = renameId.value
  const current = activeGroup.value
  if (id === null || current === null || groupBusy.value) return
  const name = renameName.value.trim()
  if (name === '' || name === current.name) {
    cancelRename()
    return
  }
  const oldName = current.name
  groupBusy.value = true
  createError.value = ''
  try {
    const updated = await updateArchiveGroup(id, name)
    groups.value = groups.value.map((group) =>
      group.id === updated.id ? { ...group, name: updated.name } : group,
    )
    if (draft.groupName === oldName) draft.groupName = updated.name
    cancelRename()
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : t('bazi.groupRenameFailed')
  } finally {
    groupBusy.value = false
  }
}

/**
 * 上移 / 下移当前分组。
 *
 * <p><b>先改本地顺序再发请求</b>：等一次往返再动界面，点击到画面响应之间会有明显停顿；
 * 失败则整体回滚到操作前的顺序，不留下一个「看起来排好了、实际没存」的列表。</p>
 */
async function moveActive(delta: number): Promise<void> {
  const current = activeGroup.value
  if (current === null || groupBusy.value) return
  const list = [...customGroups.value]
  const from = list.findIndex((group) => group.id === current.id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= list.length) return
  const [moved] = list.splice(from, 1)
  if (moved === undefined) return
  list.splice(to, 0, moved)

  const builtin = groups.value.filter((group) => group.type === 1)
  const previous = groups.value
  groups.value = [...builtin, ...list]
  groupBusy.value = true
  createError.value = ''
  try {
    await sortArchiveGroups(list.map((group) => group.id))
  } catch (cause) {
    groups.value = previous
    createError.value = cause instanceof Error ? cause.message : t('bazi.groupSortFailed')
  } finally {
    groupBusy.value = false
  }
}

/**
 * 删除当前分组。
 *
 * <p>后端把组内档案退回「未分组」而不是连带删除，所以确认文案必须写清这一点 ——
 * 否则用户会因为「怕删掉里面的记录」而不敢整理分组。</p>
 */
async function removeActive(): Promise<void> {
  const current = activeGroup.value
  if (current === null || groupBusy.value) return
  if (!window.confirm(t('bazi.groupDeleteConfirm', { name: current.name }))) return
  groupBusy.value = true
  createError.value = ''
  try {
    await deleteArchiveGroup(current.id)
    groups.value = groups.value.filter((group) => group.id !== current.id)
    if (draft.groupName === current.name) draft.groupName = ''
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : t('bazi.groupDeleteFailed')
  } finally {
    groupBusy.value = false
  }
}

async function addTag(): Promise<void> {
  const name = newTagName.value.trim()
  if (name === '' || creatingTag.value) return
  creatingTag.value = true
  createError.value = ''
  try {
    const tag = await createArchiveTag(name)
    if (!tags.value.some((item) => item.id === tag.id)) tags.value = [...tags.value, tag]
    if (!draft.tagIds.includes(tag.id)) draft.tagIds = [...draft.tagIds, tag.id]
    newTagName.value = ''
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : t('bazi.tagCreateFailed')
  } finally {
    creatingTag.value = false
  }
}

function confirm(): void {
  emit('update:modelValue', {
    groupName: draft.groupName,
    tagIds: [...draft.tagIds],
    remark: draft.remark,
  })
  emit('close')
}

function cancel(): void {
  emit('close')
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  // 重命名态先退出重命名：整层关闭会把用户刚输入的名字和没提交的草稿一起丢掉
  if (renameId.value !== null) {
    cancelRename()
    return
  }
  cancel()
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      document.removeEventListener('keydown', handleKeydown)
      return
    }
    resetDraft()
    document.addEventListener('keydown', handleKeydown)
    void loadMeta()
  },
  { immediate: true },
)
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="amd" role="dialog" aria-modal="true" :aria-label="t('bazi.metaTitle')">
      <div class="amd__mask" @click="cancel" />

      <div class="amd__panel">
        <header class="amd__head">
          <h2 class="amd__title">{{ t('bazi.metaTitle') }}</h2>
          <button class="amd__close" type="button" :aria-label="t('common.cancel')" @click="cancel">×</button>
        </header>

        <div class="amd__scroll">
        <p v-if="loading" class="amd__hint">{{ t('common.loading') }}</p>

        <div v-else-if="loadError !== ''" class="amd__error">
          <span>{{ loadError }}</span>
          <button class="amd__link" type="button" @click="loadMeta">{{ t('bazi.metaRetry') }}</button>
        </div>

        <template v-else>
          <section class="amd__section">
            <h3 class="amd__label">{{ t('bazi.group') }}</h3>
            <div class="amd__chips">
              <button
                :class="['amd__chip', { 'is-on': draft.groupName === '' }]"
                type="button"
                @click="draft.groupName = ''"
              >
                {{ t('bazi.groupNone') }}
              </button>
              <button
                v-for="group in groupOptions"
                :key="group.id"
                :class="['amd__chip', { 'is-on': draft.groupName === group.name }]"
                type="button"
                @click="pickGroup(group.name)"
              >
                {{ group.name }}
              </button>
            </div>
            <div class="amd__new">
              <input
                v-model="newGroupName"
                class="amd__input"
                type="text"
                maxlength="20"
                :placeholder="t('bazi.groupPlaceholder')"
                @keyup.enter="addGroup"
              >
              <button
                class="amd__add"
                type="button"
                :disabled="newGroupName.trim() === '' || creatingGroup"
                @click="addGroup"
              >
                {{ t('bazi.groupAdd') }}
              </button>
            </div>

            <!-- 重命名态：原地替换成输入行，不另开弹层（同一时刻只整理一个组） -->
            <div v-if="renameId !== null" class="amd__new">
              <input
                v-model="renameName"
                class="amd__input"
                type="text"
                maxlength="20"
                :placeholder="t('bazi.groupRenamePlaceholder')"
                @keyup.enter="commitRename"
              >
              <button
                class="amd__add"
                type="button"
                :disabled="renameName.trim() === '' || groupBusy"
                @click="commitRename"
              >
                {{ t('common.confirm') }}
              </button>
              <button class="amd__add" type="button" @click="cancelRename">
                {{ t('common.cancel') }}
              </button>
            </div>
            <!-- 选中自建分组时才出现：内置组不可改名 / 删除，给它排序也没有意义 -->
            <div v-else-if="activeGroup !== null" class="amd__group-ops">
              <span class="amd__hint">{{ t('bazi.groupManageHint', { name: activeGroup.name }) }}</span>
              <div class="amd__ops">
                <button
                  class="amd__mini"
                  type="button"
                  :disabled="activeIndex <= 0 || groupBusy"
                  :title="t('bazi.groupMoveUp')"
                  @click="moveActive(-1)"
                >
                  ↑
                </button>
                <button
                  class="amd__mini"
                  type="button"
                  :disabled="activeIndex >= customGroups.length - 1 || groupBusy"
                  :title="t('bazi.groupMoveDown')"
                  @click="moveActive(1)"
                >
                  ↓
                </button>
                <button class="amd__mini" type="button" :disabled="groupBusy" @click="startRename">
                  {{ t('bazi.groupRename') }}
                </button>
                <button
                  class="amd__mini amd__mini--danger"
                  type="button"
                  :disabled="groupBusy"
                  @click="removeActive"
                >
                  {{ t('bazi.groupDelete') }}
                </button>
              </div>
            </div>
          </section>

          <section class="amd__section">
            <h3 class="amd__label">
              {{ t('bazi.tags') }}
              <span v-if="draft.tagIds.length > 0" class="amd__count">{{ draft.tagIds.length }}</span>
            </h3>
            <p v-if="tagGroups.length === 0" class="amd__hint">{{ t('bazi.tagEmpty') }}</p>
            <div v-for="group in tagGroups" :key="group.key" class="amd__tag-group">
              <p class="amd__tag-title">{{ group.title }}</p>
              <div class="amd__chips">
                <button
                  v-for="tag in group.items"
                  :key="tag.id"
                  :class="['amd__chip', { 'is-on': selectedTags.has(tag.id) }]"
                  type="button"
                  @click="toggleTag(tag.id)"
                >
                  {{ tag.name }}
                </button>
              </div>
            </div>
            <div class="amd__new">
              <input
                v-model="newTagName"
                class="amd__input"
                type="text"
                maxlength="16"
                :placeholder="t('bazi.tagPlaceholder')"
                @keyup.enter="addTag"
              >
              <button
                class="amd__add"
                type="button"
                :disabled="newTagName.trim() === '' || creatingTag"
                @click="addTag"
              >
                {{ t('bazi.tagAdd') }}
              </button>
            </div>
          </section>

          <p v-if="createError !== ''" class="amd__create-error">{{ createError }}</p>
        </template>
        </div>

        <!--
          备注与按钮钉在底部：滚动区只放「分组 / 标签」。
          标签分类一多（八字的父母、兄弟、子女、运势、职业就能撑满一屏），
          备注和「确定」会被推到视口外，用户要么滚到底才能提交，要么以为按钮没了。
        -->
        <div class="amd__dock">
          <section v-if="!loading && loadError === ''" class="amd__section amd__section--remark">
            <h3 class="amd__label">{{ t('bazi.remark') }}</h3>
            <textarea
              v-model="draft.remark"
              class="amd__textarea"
              :maxlength="REMARK_MAX"
              rows="2"
              :placeholder="t('bazi.remarkPlaceholder')"
            />
            <p class="amd__counter">{{ draft.remark.length }} / {{ REMARK_MAX }}</p>
          </section>

          <footer class="amd__foot">
            <button class="amd__btn" type="button" @click="cancel">{{ t('common.cancel') }}</button>
            <!-- 没加载出来就不给确认：草稿此刻是空的，确认会把手上的分组标签一起抹掉 -->
            <button
              class="amd__btn amd__btn--primary"
              type="button"
              :disabled="loading || loadError !== ''"
              @click="confirm"
            >
              {{ t('common.confirm') }}
            </button>
          </footer>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.amd {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
}

.amd__mask {
  position: absolute;
  inset: 0;
  background: rgb(11 14 13 / 45%);
}

.amd__panel {
  position: relative;
  display: flex;
  flex-direction: column;
  /* gap 归零：滚动区与底部固定区的间距各自用 padding 表达，否则 dock 与内容之间会露缝 */
  gap: 0;
  width: min(620px, 92vw);
  max-height: 84vh;
  /* 左右 padding 交给内部两段：dock 背景才能通栏，滚动条也不会浮在内容中间 */
  padding: 22px 0 0;
  /* 整体不滚动，滚动交给 .amd__scroll —— 这是「备注与按钮固定」的前提 */
  overflow: hidden;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 24px 60px rgb(11 14 13 / 18%);
}

.amd__scroll {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 18px;
  /* flex 子项默认 min-height:auto，不显式归零会撑开父容器而不是内部滚动 */
  min-height: 0;
  padding: 0 24px 16px;
  overflow-x: hidden;
  overflow-y: auto;
}

.amd__dock {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 10px;
  padding: 12px 24px 18px;
  /* 与面板同色：滚到边界的内容被遮住，不会从按钮区「透出来」 */
  background: #fff;
  border-top: 1px solid var(--line, #e4e0d6);
}

.amd__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px 16px;
}

.amd__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.amd__close {
  width: 30px;
  height: 30px;
  padding: 0;
  font-size: 20px;
  line-height: 1;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 50%;
}

.amd__close:hover {
  color: var(--ink, #0b0e0d);
  background: var(--gold-08, rgb(200 162 74 / 8%));
}

.amd__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.amd__label {
  display: flex;
  gap: 6px;
  align-items: center;
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2, #3d423f);
  letter-spacing: 0.06em;
}

.amd__count {
  padding: 0 6px;
  font-size: 11px;
  font-weight: 500;
  color: #7a5c12;
  background: var(--gold-12, rgb(200 162 74 / 12%));
  border-radius: 999px;
}

.amd__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.amd__chip {
  padding: 5px 12px;
  font-size: 12.5px;
  color: var(--ink-2, #3d423f);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  transition: all 0.16s ease;
}

.amd__chip:hover {
  border-color: var(--gold, #c8a24a);
}

.amd__chip.is-on {
  color: #7a5c12;
  background: var(--gold-12, rgb(200 162 74 / 12%));
  border-color: var(--gold, #c8a24a);
}

.amd__tag-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.amd__tag-title {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.amd__new {
  display: flex;
  gap: 8px;
}

.amd__input {
  flex: 1;
  height: 34px;
  padding: 0 10px;
  font-size: 13px;
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.amd__input:focus {
  border-color: var(--gold, #c8a24a);
  outline: none;
}

.amd__add {
  height: 34px;
  padding: 0 14px;
  font-size: 12.5px;
  color: var(--ink, #0b0e0d);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.amd__add:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.amd__group-ops {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  background: var(--gold-04, rgb(200 162 74 / 4%));
  border-radius: 8px;
}

.amd__ops {
  display: flex;
  gap: 6px;
  align-items: center;
}

.amd__mini {
  min-width: 28px;
  height: 26px;
  padding: 0 8px;
  font: inherit;
  font-size: 11.5px;
  color: var(--ink-2, #3d423f);
  cursor: pointer;
  background: #fff;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 6px;
}

.amd__mini:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
}

.amd__mini:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.amd__mini--danger {
  color: #b4342b;
}

.amd__textarea {
  width: 100%;
  min-height: 76px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  resize: vertical;
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.amd__textarea:focus {
  border-color: var(--gold, #c8a24a);
  outline: none;
}

.amd__counter,
.amd__hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.amd__counter {
  text-align: right;
}

.amd__error {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 2px;
  font-size: 13px;
  color: #b4342b;
}

.amd__link {
  padding: 0;
  font-size: 12.5px;
  color: var(--gold, #c8a24a);
  cursor: pointer;
  background: transparent;
  border: 0;
  text-decoration: underline;
}

.amd__create-error {
  margin: 0;
  font-size: 12px;
  color: #b4342b;
}

.amd__foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

/* 备注区在 dock 里：上边框由 dock 提供，这里只压紧内部间距 */
.amd__section--remark {
  gap: 6px;
}

.amd__section--remark .amd__textarea {
  min-height: 56px;
  resize: none;
}

.amd__btn {
  height: 36px;
  padding: 0 20px;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.amd__btn--primary {
  color: #fff;
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.amd__btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
</style>
