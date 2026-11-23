import type { BaziMethod } from '@/utils/lunisolar/types'

/**
 * 起盘方式注册表。
 *
 * <p>主页面 tab 由本数组渲染 —— <b>新增起盘方式只改这里 + 注册对应弹层组件</b>，
 * 不改页面结构。已规划未实现的：拍照识别（截图右下角相机按钮，识别盘面图）、
 * 从八字库选人（{@code utils/bazi/profile.ts} 的命例库已就绪）。</p>
 *
 * <p><b>为什么没有「万年历」</b>：录生日是"输入一个已知的过去日期"，
 * 用滚轮 / 数字输入最快（跨几十年也不费力）；而日历网格擅长的是"浏览某个月的每一天"
 * （查节气、宜忌），那是<b>底部独立「万年历」页</b>的职责 ——
 * 两者放在同一层会让用户以为要选两次。浏览需求走底部页，
 * 并在选中日提供「以此日期起盘」回跳首页（见 {@code utils/bazi/pendingDate.ts}）。</p>
 */
export const BAZI_METHODS: BaziMethod[] = [
  { key: 'input', labelKey: 'page.panpan.methodInput' },
  { key: 'pillars', labelKey: 'page.panpan.methodPillars' },
  { key: 'voice', labelKey: 'page.panpan.methodVoice', badgeKey: 'page.panpan.badgeNew' }
]
