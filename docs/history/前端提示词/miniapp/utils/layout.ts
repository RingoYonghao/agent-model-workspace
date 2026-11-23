import { onMounted, onUnmounted, ref, type Ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'

/**
 * 页面四段布局的公共算法（首页与「档案 / 交流 / 我的」共用）。
 *
 * <p><b>为什么必须抽出来</b>：四段高度要在四个页面里保持一致，各页面各算一份的话，
 * 一旦改比例就得改四处，且「首页正文 = 其他页正文」这种约束迟早会漂移。</p>
 *
 * <p><b>黄金体系</b>：设标签栏为 {@code t}，令 {@code 顶部 = 底部 = φt}、{@code 内容区 = φ²×(其余)}，
 * 解得 {@code t ≈ 0.06525}，于是四段为 {@code 0.1056 / 0.0653 / 0.7235 / 0.1056}。
 * 命中的比值：顶部÷标签 = φ、底部÷标签 = φ、内容÷(顶部+标签) = φ³、
 * 内容÷(三段之和) = φ²、内容÷顶部 = φ⁴、内容÷标签 = φ⁵。</p>
 *
 * <p><b>为什么还要 clamp</b>：纯比例在极端尺寸下会失效 —— 横屏 375pt 高时标签栏只有 24.5pt
 * （手指点不中），桌面 1036pt 高时底栏有 109pt（图标不放大，显得空荡）。因此：
 * 底栏与标签栏先按比例算，再用可用性区间夹住；被夹掉的差额从内容区扣除，
 * 保证「四段之和 === 视口高度」这个不变量始终成立，不会出现底部悬空或溢出。</p>
 */

/** 四段黄金比例（理论值取四位小数，误差让给内容区，合计严格为 1.0） */
export const LAYOUT_RATIO = {
  top: 0.1056,
  tab: 0.0653,
  content: 0.7235,
  bottom: 0.1056
} as const

/** 上三段合计比例：底栏被 clamp 后，这三段按此权重分配剩余高度 */
const REST_RATIO = LAYOUT_RATIO.top + LAYOUT_RATIO.tab + LAYOUT_RATIO.content

/** 底栏高度可用区间（px）：56 保证图标+文字放得下，96 避免大屏上空荡 */
const BOTTOM_MIN = 56
const BOTTOM_MAX = 96
/** 标签栏可用区间（px）：44 是 Apple 建议的最小触控高度 */
const TAB_MIN = 44
const TAB_MAX = 72
/** 顶部滚动区可用区间（px）：44 保证一行文案不被压扁 */
const TOP_MIN = 44
const TOP_MAX = 110

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** 四段高度（px） */
export interface LayoutHeights {
  top: number
  tab: number
  content: number
  bottom: number
}

/**
 * 按视口高度算出四段高度。
 *
 * <p>不变量：{@code top + tab + content + bottom === windowHeight}（四舍五入误差 < 0.01px）。</p>
 *
 * @param windowHeight 视口高度（px），传 {@link useScreenSize} 的 {@code height}
 */
export function computeLayout(windowHeight: number): LayoutHeights {
  const height = windowHeight > 0 ? windowHeight : 667

  // 1. 底栏：比例值夹在可用区间内
  const bottom = clamp(height * LAYOUT_RATIO.bottom, BOTTOM_MIN, BOTTOM_MAX)
  // 2. 剩余高度按上三段的相对权重分配
  const rest = height - bottom
  const tab = clamp(rest * (LAYOUT_RATIO.tab / REST_RATIO), TAB_MIN, TAB_MAX)
  const top = clamp(rest * (LAYOUT_RATIO.top / REST_RATIO), TOP_MIN, TOP_MAX)
  // 3. 内容区吃掉剩余 —— 这样即使上面被 clamp 过，四段之和仍精确等于视口高
  const content = rest - top - tab

  return { top, tab, content, bottom }
}

/**
 * rpx → px 换算，口径与 uni-app 运行时保持一致。
 *
 * <p><b>为什么需要它</b>：样式里的 {@code 28rpx} 在不同宽度下不是同一个像素值 ——
 * 如果代码里按 375 宽折算成固定的 {@code 14px} 去参与高度计算，iPad（768 宽）上会少算约 15px、
 * 桌面（960+ 宽）上会少算约 57px，表现为「整块内容明明铺满了，却凭空多出一条滚动条」。</p>
 *
 * <p><b>960 上限</b>来自 uni-app 的 {@code rpxCalcMaxDeviceWidth} 默认值：宽屏下 rpx 不再
 * 继续放大，否则桌面上一个字能有 60px。这里必须与运行时同口径，否则算出来的 padding 与实际不符。</p>
 *
 * @param rpx 设计稿尺寸
 * @param windowWidth 视口宽度（px），传 {@link useScreenSize} 的 {@code width}
 */
export function rpxToPx(rpx: number, windowWidth: number): number {
  const base = Math.min(windowWidth > 0 ? windowWidth : 375, 960)
  return (rpx * base) / 750
}

/** 视口尺寸（px） */
export interface ScreenSize {
  width: number
  height: number
  /**
   * 系统状态栏高度（px）。
   *
   * <p>四个 Tab 页都是 {@code navigationStyle: custom}，页面视口从状态栏顶端开始，
   * 顶部内容若不给状态栏留位，真机上会被时间/电量图标压住。H5 端没有系统状态栏，恒为 0。</p>
   */
  statusBarHeight: number
}

function readScreenSize(): ScreenSize {
  const info = uni.getSystemInfoSync()
  return {
    width: info.windowWidth || 375,
    height: info.windowHeight || 667,
    // H5 / 部分 App WebView 下没有该字段，兜底 0，保证占位不生效
    statusBarHeight: info.statusBarHeight || 0
  }
}

/**
 * 响应式视口尺寸。
 *
 * <p><b>为什么不能只在 setup 里取一次</b>：{@link uni.getSystemInfoSync} 是快照。
 * H5 拖动窗口、手机横竖屏切换、移动端浏览器地址栏收起导致视口变化时，快照不会更新，
 * 页面仍按旧高度排版 —— 表现为底栏悬在屏幕中间或整体被裁掉。</p>
 *
 * <p>监听来源分端：</p>
 * <ul>
 *   <li>H5：{@code window.resize} + {@code orientationchange}（地址栏收起属于视口变化，
 *       只有 resize 能捕捉到；{@code uni.onWindowResize} 在部分浏览器上不触发）；</li>
 *   <li>小程序 / App：{@code uni.onWindowResize}（原生能力，比轮询可靠）。</li>
 * </ul>
 *
 * <p>另外在页面 {@code onShow} 时再校准一次：从其它页面返回、或 App 从后台切回前台时，
 * 视口尺寸可能已经变了。</p>
 */
export function useScreenSize(): Ref<ScreenSize> {
  const size = ref<ScreenSize>(readScreenSize())

  function refresh(): void {
    const next = readScreenSize()
    // 只在真的变化时赋值，避免无意义的重渲染
    if (next.width !== size.value.width || next.height !== size.value.height) {
      size.value = next
    }
  }

  onMounted(() => {
    // #ifdef H5
    window.addEventListener('resize', refresh)
    window.addEventListener('orientationchange', refresh)
    // #endif
    // #ifndef H5
    uni.onWindowResize(refresh)
    // #endif
  })

  onUnmounted(() => {
    // #ifdef H5
    window.removeEventListener('resize', refresh)
    window.removeEventListener('orientationchange', refresh)
    // #endif
    // #ifndef H5
    uni.offWindowResize(refresh)
    // #endif
  })

  onShow(refresh)

  return size
}
