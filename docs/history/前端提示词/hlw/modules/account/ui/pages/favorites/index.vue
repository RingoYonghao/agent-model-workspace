<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import AccountEmpty from '../../components/account-empty.vue'
import AccountPage from '../../components/account-page.vue'

/**
 * 我的收藏。
 *
 * <p>与排盘记录同样是空状态：收藏动作本身还没实现（频道页都还是占位页），
 * 先有列表页、后接数据源，比等到最后一次性做要稳。</p>
 */
const { t } = useI18n()
</script>

<template>
  <AccountPage :title="t('account.favorites')">
    <AccountEmpty
      :title="t('account.favoritesEmpty')"
      :hint="t('account.favoritesHint')"
      :cta-text="t('account.goChart')"
      cta-to="/home"
    />
  </AccountPage>
</template>
