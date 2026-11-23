import type { BaziDateInput, BaziDetail, Gender } from '@/utils/lunisolar/types'
import { buildYun } from '@/utils/lunisolar/engine/fortune'
import { buildPanels } from '@/utils/lunisolar/engine/panel'
import { buildPillars } from '@/utils/lunisolar/engine/pillars'
import { calcRenYuanSiLing, listJieQi } from '@/utils/lunisolar/engine/jieqi'
import { calcShenSha } from '@/utils/lunisolar/engine/shensha'
import { ENGINE_VERSION } from '@/utils/lunisolar/engine/version'

/**
 * 排盘引擎统一入口。
 *
 * <p><b>本文件只做编排，不含任何算法</b>：算法在 {@code ganzhi / pillars / panel / fortune /
 * shensha / jieqi} 各文件，页面只调这里。这样"加一个盘面行"= 改 `panel.ts`，
 * "换神煞派别"= 改 `shensha.ts`，互不牵连。</p>
 *
 * <p><b>体积提醒</b>：{@link BaziDetail} 含 10 步大运 × 10 流年，序列化约 20–30KB，
 * 只允许写 {@code output_data}（jsonb）或本地存储，<b>绝不能进 url query</b>。</p>
 */

/**
 * 按需计算的粒度（流月 / 流日 / 流时）不从 {@link buildBaziDetail} 产出，
 * 由调用方按交互现算；这里统一 re-export，页面只认 {@code @/utils/lunisolar/engine} 一个入口。
 */
export { buildLiuYue } from '@/utils/lunisolar/engine/liuyue'
export { buildLiuRiList, buildLiuShiList } from '@/utils/lunisolar/engine/moment'
export { shortShiShen } from '@/utils/lunisolar/engine/ganzhi'

/** 构建详情选项 */
export interface BuildDetailOptions {
  /** 晚子时口径，默认见 {@code version.ts} */
  sect?: number
  /**
   * 真太阳时偏移（分钟）。由调用方用 {@code utils/bazi/solarTime.ts} 按出生地经度 +
   * 均时差算出；不传则不启用真太阳时（盘面标注为北京时间）。
   */
  trueSolarOffsetMinutes?: number
  /** 大运步数，默认 10 */
  daYunCount?: number
}

/**
 * 构建盘面详情。
 *
 * @param input 起盘输入（公历或农历）
 * @param gender 性别（决定大运顺逆）
 * @param options 口径与范围选项
 */
export function buildBaziDetail(
  input: BaziDateInput,
  gender: Gender,
  options: BuildDetailOptions = {}
): BaziDetail {
  const { lunar, eightChar, pillars, solar, sect, trueSolarOffsetMinutes } = buildPillars(input, options)

  const shenSha = calcShenSha({
    yearGan: pillars[0].gan,
    monthGan: pillars[1].gan,
    dayGan: pillars[2].gan,
    timeGan: pillars[3].gan,
    yearZhi: pillars[0].zhi,
    monthZhi: pillars[1].zhi,
    dayZhi: pillars[2].zhi,
    timeZhi: pillars[3].zhi
  })

  return {
    engineVersion: ENGINE_VERSION,
    sect,
    trueSolar: {
      applied: trueSolarOffsetMinutes !== 0,
      offsetMinutes: trueSolarOffsetMinutes,
      usedSolar: `${solar.getYear()}-${pad(solar.getMonth())}-${pad(solar.getDay())} ${pad(
        solar.getHour()
      )}:${pad(solar.getMinute())}`
    },
    pillars: buildPanels(eightChar, shenSha),
    taiYuan: eightChar.getTaiYuan(),
    mingGong: eightChar.getMingGong(),
    shenGong: eightChar.getShenGong(),
    yun: buildYun(eightChar, {
      gender,
      sect,
      daYunCount: options.daYunCount ?? 10
    }),
    jieQi: listJieQi(lunar),
    renYuanSiLing: calcRenYuanSiLing(lunar, pillars[1].zhi)
  }
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}
