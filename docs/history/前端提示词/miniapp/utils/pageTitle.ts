import { watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { useAppI18n } from '@/i18n'

/**
 * 页面导航栏标题跟随语言。
 *
 * <p><b>为什么需要它</b>：pages.json 里的 {@code navigationBarTitleText} 只能写死
 * 一份中文，切语言后不会跟着变 —— 英文界面下顶栏仍顶着「首页」，是用户看到的
 * 第一眼破绽。</p>
 *
 * <p><b>用法</b>：页面里一行 {@code usePageTitle('pageTitles.archive')}。
 * 内部在「每次显示」与「语言变化」两个时机重设标题：前者覆盖从别的页面返回时
 * 语言已被改掉的情况，后者覆盖停留在本页时切语言的情况。</p>
 *
 * <p>标题文案统一放语言包的 {@code pageTitles} 段（一个页面一个 key），
 * 不散落在各页面自己的段落里 —— 导航栏标题是一类东西，集中管理才不会漏。</p>
 *
 * @param key 语言包 key，如 {@code pageTitles.archive}
 */
export function usePageTitle(key: string): void {
  const { t, locale } = useAppI18n()
  const apply = (): void => {
    uni.setNavigationBarTitle({ title: t(key) })
  }
  watch(locale, apply)
  onShow(apply)
}
