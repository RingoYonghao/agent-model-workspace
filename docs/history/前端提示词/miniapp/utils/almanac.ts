import { Solar } from 'lunar-typescript'

/**
 * 今日黄历条目生成（纯本地计算，零网络请求）。
 *
 * <p><b>用途</b>：首页顶部滚动区的内容源。这里是用户打开小程序第一眼看到的位置，
 * 所以只放「每天必变、一句话能说完、看完能指导当天安排」的信息。</p>
 *
 * <p><b>为什么是「左日期 + 右轮播」两栏</b>：单条一行文字会在这个高度里留下大片空白 ——
 * 左侧固定一个日期块（农历 + 干支 + 节日），右侧每条再补一行小字（纳音、吉时时段、
 * 节气倒计时…），同样的高度信息量翻倍，也解释了「这条为什么重要」。</p>
 *
 * <p><b>为什么不用后端接口</b>：黄历是天文历法推导结果，{@code lunar-typescript} 已能精确给出
 * （同一库也供八字排盘与万年历使用，口径自然一致）；走接口反而会引入「网络失败就没有内容」
 * 和「多端口径不一致」两个问题。</p>
 *
 * <p><b>文案取舍</b>：宜/忌各取 3 项（再多会被单行截断），「忌」不做红色警示 ——
 * 黄历的忌是参考而非警报；凶煞（天罡、月煞等）不展示，信息密度低且容易吓人。</p>
 */

/** 条目语义，决定标签配色（页面侧按 tone 挂 class，不在这里写色值） */
export type AlmanacTone = 'day' | 'lunar' | 'yi' | 'ji' | 'chong' | 'shen' | 'hour' | 'jieqi' | 'position'

export interface AlmanacItem {
  /** 稳定 key，供 v-for 使用 */
  key: string
  /** 左侧标签，2 字 */
  label: string
  /** 主行文本 */
  text: string
  /** 副行文本（解释 / 补充），用来填满卡片并提升信息密度 */
  sub: string
  tone: AlmanacTone
}

/** 左栏固定日期块 */
export interface AlmanacHead {
  /** 农历日期，如「九月初九」 */
  lunar: string
  /** 日干支 + 节日/节气，如「乙丑日 · 重阳节」 */
  detail: string
}

export interface AlmanacDay {
  head: AlmanacHead
  items: AlmanacItem[]
}

/** 宜 / 忌 主行最多展示的条目数 */
const LIST_LIMIT = 3
/** 副行补充展示的条目数（主行之外再给 2 条） */
const SUB_LIMIT = 2
/** 吉时最多连写几个时辰 */
const HOUR_LIMIT = 6

/** 与月日无关的整日差：用于「距霜降 N 天」 */
function daysUntil(from: Date, to: Solar): number {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()
  const end = new Date(to.getYear(), to.getMonth() - 1, to.getDay()).getTime()
  return Math.round((end - start) / 86400000)
}

/** 当年第几天（农历栏副行用） */
function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0).getTime()
  return Math.floor((date.getTime() - start) / 86400000)
}

/**
 * 生成当天的黄历内容。
 *
 * @param date 目标日期，默认当前时刻（跨天时由页面重新调用）
 */
export function buildTodayAlmanac(date: Date = new Date()): AlmanacDay {
  const solar = Solar.fromDate(date)
  const lunar = solar.getLunar()

  const festivals = [...solar.getFestivals(), ...lunar.getFestivals()]
  const lunarDate = `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`
  const dayGanZhi = `${lunar.getDayInGanZhi()}日`
  const todayJieQi = lunar.getJieQi()

  const yi = lunar.getDayYi()
  const ji = lunar.getDayJi()

  const times = lunar.getTimes()
  const luckyTimes = times.filter((time) => time.getTianShenLuck() === '吉')

  const nextJieQi = lunar.getNextJieQi()
  const jieQiDays = nextJieQi ? daysUntil(date, nextJieQi.getSolar()) : 0

  /** 主行之外还剩几条；没有剩余时退回总数说明 */
  const restOf = (list: string[]): string => {
    const rest = list.slice(LIST_LIMIT, LIST_LIMIT + SUB_LIMIT)
    return rest.length ? `另 ${rest.join(' · ')}` : `共 ${list.length} 项`
  }

  const head: AlmanacHead = {
    lunar: lunarDate,
    detail: [dayGanZhi, todayJieQi || festivals[0]].filter(Boolean).join(' · ')
  }

  const items: AlmanacItem[] = [
    {
      key: 'ganzhi',
      label: '干支',
      // 四柱补全：年月日之外再加上当前时辰的干支（按 23 点换日口径，随时间自动滚动）
      text: `${lunar.getYearInGanZhi()}年 ${lunar.getMonthInGanZhi()}月 ${lunar.getDayInGanZhi()}日 ${lunar.getTimeInGanZhi()}时`,
      sub: `纳音${lunar.getDayNaYin()} · ${lunar.getXiu()}宿${lunar.getXiuLuck()}`,
      tone: 'day'
    },
    {
      key: 'lunar',
      label: '农历',
      text: festivals.length ? `${lunarDate} · ${festivals[0]}` : lunarDate,
      sub: `${lunar.getYearInGanZhi()}年属${lunar.getYearShengXiao()} · 今年第 ${dayOfYear(date)} 天`,
      tone: 'lunar'
    },
    {
      key: 'yi',
      label: '宜',
      text: yi.slice(0, LIST_LIMIT).join(' · ') || '诸事不宜',
      sub: restOf(yi),
      tone: 'yi'
    },
    {
      key: 'ji',
      label: '忌',
      text: ji.slice(0, LIST_LIMIT).join(' · ') || '诸事皆宜',
      sub: restOf(ji),
      tone: 'ji'
    },
    {
      key: 'chong',
      label: '冲煞',
      text: `冲${lunar.getDayChongShengXiao()} 煞${lunar.getDaySha()}`,
      sub: `属${lunar.getDayChongShengXiao()}者今日宜缓 · 忌向${lunar.getDaySha()}远行`,
      tone: 'chong'
    },
    {
      key: 'shen',
      label: '值神',
      text: `${lunar.getDayTianShen()} ${lunar.getDayTianShenType()}日 · ${lunar.getZhiXing()}日`,
      sub: lunar.getDayTianShenLuck() === '吉' ? '黄道当值，宜行事' : '黑道当值，宜静守',
      tone: 'shen'
    },
    {
      key: 'hour',
      label: '吉时',
      text: luckyTimes.length ? `${luckyTimes.slice(0, HOUR_LIMIT).map((t) => t.getZhi()).join('')}时` : '今日无吉时',
      // 副行限 20 字以内：窄屏（320px）下右侧可用宽度约 180px，再长会被省略号切掉
      sub: luckyTimes.length
        ? `最早 ${luckyTimes[0].getMinHm()}-${luckyTimes[0].getMaxHm()} · 共 ${luckyTimes.length} 个`
        : '诸时平平，按部就班即可',
      tone: 'hour'
    },
    {
      key: 'jieqi',
      label: '节气',
      text: todayJieQi
        ? `今日${todayJieQi}`
        : jieQiDays > 0
          ? `距${nextJieQi.getName()} ${jieQiDays} 天`
          : `今日${nextJieQi.getName()}`,
      sub: todayJieQi
        ? '节气交接，宜留意作息与身体'
        : `${nextJieQi.getSolar().toYmd()} 交节`,
      tone: 'jieqi'
    },
    {
      key: 'position',
      label: '方位',
      text: `财神${lunar.getDayPositionCaiDesc()} · 喜神${lunar.getDayPositionXiDesc()}`,
      sub: `福神${lunar.getDayPositionFuDesc()} · 阳贵${lunar.getDayPositionYangGuiDesc()}`,
      tone: 'position'
    }
  ]

  return { head, items }
}
