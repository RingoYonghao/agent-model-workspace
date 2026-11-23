import type { EightChar } from 'lunar-typescript'
import type { DaYunItem, Gender, YunDetail } from '@/utils/lunisolar/types'
import { shiShen, xunKong } from '@/utils/lunisolar/engine/ganzhi'

/**
 * 起运 / 大运 / 流年 / 小运。
 *
 * <p><b>两个必须处理的库行为</b>（实测 lunar-typescript 1.8.6）：</p>
 * <ol>
 *   <li>{@code getDaYun()} 返回的第 0 步是「起运前」占位（{@code ganZhi === ''}，年龄 1–N），
 *       必须过滤，否则盘面会多一列空干支；</li>
 *   <li>{@code DaYun.getXunKong()} 在该占位步上会抛 NPE，因此旬空一律用自算
 *       {@link xunKong}，不调库方法。</li>
 * </ol>
 *
 * <p><b>起运文案只到「年+月」</b>：天/小时的换算各家不同（同一案例实测有 5–6 天差异），
 * 精确到天只会制造争议，展示层面不做这个承诺（口径见 {@code version.ts}）。</p>
 */

/** 大运生成选项 */
export interface FortuneOptions {
  /** 性别：决定大运顺逆（阳年男 / 阴年女顺排） */
  gender: Gender
  /** 晚子时口径，需与四柱一致 */
  sect?: number
  /** 生成几步大运，默认 10（覆盖 100 年） */
  daYunCount?: number
  /** 每步大运带几个流年，默认 10 */
  liuNianPerDaYun?: number
  /** 每步大运带几个小运，默认 10 */
  xiaoYunPerDaYun?: number
}

/** 生成起运与大运 */
export function buildYun(ec: EightChar, options: FortuneOptions): YunDetail {
  const dayGan = ec.getDayGan()
  // 库约定：1 = 男，0 = 女
  const yun = ec.getYun(options.gender === 'male' ? 1 : 0, options.sect)

  const startSolar = yun.getStartSolar()
  const startDate = `${startSolar.getYear()}-${pad(startSolar.getMonth())}-${pad(startSolar.getDay())} ${pad(
    startSolar.getHour()
  )}:${pad(startSolar.getMinute())}`
  const years = yun.getStartYear()
  const months = yun.getStartMonth()
  const days = yun.getStartDay()
  const hours = yun.getStartHour()

  // +1：库的第 0 项是「起运前」占位，过滤后要保持用户要求的步数
  const daYun: DaYunItem[] = yun
    .getDaYun((options.daYunCount ?? 10) + 1)
    .filter((item) => item.getGanZhi())
    .map((item) => {
      const ganZhi = item.getGanZhi()
      const gan = ganZhi.charAt(0)
      const zhi = ganZhi.charAt(1)
      return {
        index: item.getIndex(),
        ganZhi,
        startYear: item.getStartYear(),
        endYear: item.getEndYear(),
        startAge: item.getStartAge(),
        endAge: item.getEndAge(),
        xunKong: xunKong(gan, zhi),
        liuNian: item.getLiuNian(options.liuNianPerDaYun ?? 10).map((l) => ({
          year: l.getYear(),
          age: l.getAge(),
          ganZhi: l.getGanZhi(),
          shiShenGan: shiShen(dayGan, l.getGanZhi().charAt(0))
        })),
        xiaoYun: item.getXiaoYun(options.xiaoYunPerDaYun ?? 10).map((x) => ({
          year: x.getYear(),
          age: x.getAge(),
          ganZhi: x.getGanZhi()
        }))
      }
    })

  return {
    start: {
      years,
      months,
      days,
      hours,
      forward: yun.isForward(),
      startDate,
      // 只到月：见文件头注释
      text: `出生后 ${years} 年 ${months} 个月起运`
    },
    daYun
  }
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}
