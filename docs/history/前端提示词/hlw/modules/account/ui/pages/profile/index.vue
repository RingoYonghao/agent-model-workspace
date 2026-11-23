<script setup lang="ts">
import type { MemberUser } from '@hlw/contracts'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { isMemberIdentity, isPreviewIdentity, session } from '@/session'
import { countArchives } from '@/archive/api'
import { fetchMemberProfile } from '../../../api/member'
import AccountPage from '../../components/account-page.vue'

/**
 * 我的档案。
 *
 * <p><b>只显示真实拿得到的数据</b>：昵称、账号 ID 来自会话；
 * 手机号、等级、积分来自 `/app-api/member/user/get`；档案总数来自 `/miniapp/archive/count`。
 * 拿不到的一律显示 `—` 而不是 0 或空串 —— 0 是一个确定的错误答案，`—` 才是「不知道」。</p>
 *
 * <p><b>为什么会员资料是「可选区块」</b>：管理端身份持有的是 /admin-api 令牌，
 * 调会员接口必然 401。与其让整页报错，不如按身份决定要不要问；
 * 页面结构不为身份分叉，只让若干行消失。</p>
 *
 * <p><b>为什么没有「完善出生信息」按钮</b>：后端没有「账号出生信息档案」这个东西 ——
 * 出生数据是随每次排盘存进 `archive` 的，编辑它等于编辑某一条排盘记录。
 * 挂一个 disabled 的按钮只会让人以为平台有这个能力，于是整块去掉，
 * 由页面说明把用户引到「排盘记录」。</p>
 */
const { t } = useI18n()

const user = session.getUser()
const accountId = user?.id ?? ''
const identity = isPreviewIdentity ? t('account.preview') : t('account.signedIn')

/** 会员资料只在会员身份下请求；预览身份连后端都没有 */
const canQueryMember = isMemberIdentity && !isPreviewIdentity

const member = ref<MemberUser | null>(null)
const archiveTotal = ref<number | null>(null)

const nickname = computed(() => member.value?.nickname ?? user?.nickname ?? '')
const mobile = computed(() => member.value?.mobile ?? '')
const levelName = computed(() => member.value?.level?.name ?? '')
const points = computed(() => member.value?.point ?? null)

/** 统一的「未知」占位，避免各处各写一串 — */
const UNKNOWN = '—'

onMounted(async () => {
  if (!canQueryMember) return

  /**
   * 两个请求彼此独立：会员资料成功而计数失败时，仍应显示资料。
   * 因此分别 catch，而不是 Promise.all 一起失败。
   */
  try {
    member.value = await fetchMemberProfile()
  } catch {
    member.value = null
  }

  try {
    archiveTotal.value = await countArchives()
  } catch {
    archiveTotal.value = null
  }
})
</script>

<template>
  <AccountPage :title="t('account.profile')" :lead="t('account.profilePending')">
    <dl class="pf">
      <div class="pf__row">
        <dt class="pf__key">{{ t('account.nickname') }}</dt>
        <dd class="pf__value">{{ nickname === '' ? UNKNOWN : nickname }}</dd>
      </div>
      <div class="pf__row">
        <dt class="pf__key">{{ t('account.accountId') }}</dt>
        <dd class="pf__value pf__value--mono">{{ accountId }}</dd>
      </div>
      <div class="pf__row">
        <dt class="pf__key">{{ t('account.identity') }}</dt>
        <dd class="pf__value">{{ identity }}</dd>
      </div>

      <template v-if="canQueryMember">
        <div class="pf__row">
          <dt class="pf__key">{{ t('account.mobile') }}</dt>
          <dd class="pf__value pf__value--mono">{{ mobile === '' ? UNKNOWN : mobile }}</dd>
        </div>
        <div class="pf__row">
          <dt class="pf__key">{{ t('account.memberLevel') }}</dt>
          <dd class="pf__value">{{ levelName === '' ? UNKNOWN : levelName }}</dd>
        </div>
        <div class="pf__row">
          <dt class="pf__key">{{ t('account.points') }}</dt>
          <dd class="pf__value">{{ points === null ? UNKNOWN : points }}</dd>
        </div>
        <div class="pf__row">
          <dt class="pf__key">{{ t('account.archivesTotal') }}</dt>
          <dd class="pf__value">{{ archiveTotal === null ? UNKNOWN : archiveTotal }}</dd>
        </div>
      </template>
    </dl>
  </AccountPage>
</template>

<style scoped>
.pf {
  max-width: 640px;
  margin: 0;
}

.pf__row {
  display: flex;
  gap: 24px;
  align-items: baseline;
  padding: 15px 0;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.pf__key {
  flex: 0 0 96px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
}

.pf__value {
  margin: 0;
  font-size: 14.5px;
  color: var(--ink, #0b0e0d);
}

/* 账号 ID 是机器标识：等宽字体让它看起来「不可读」，也就不会被当成昵称去记 */
.pf__value--mono {
  font-family: var(--mono, 'SFMono-Regular', Menlo, Consolas, monospace);
  font-size: 13px;
  letter-spacing: 0.02em;
}

</style>
