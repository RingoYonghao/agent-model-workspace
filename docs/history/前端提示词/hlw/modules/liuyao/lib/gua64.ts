/**
 * 64 卦数据：卦名、卦象、八宫归属、世应爻位。
 *
 * <p><b>为什么自己维护而不引三方库</b>：装卦需要的不是「卦名」，而是
 * 「卦属于哪一宫、第几世、世在哪个爻」—— 这些是纳甲装卦的判据。三方库大多只给卦名，
 * 装卦部分仍要自己写，数据分散两处反而更容易错。本表按八宫顺序组织，每宫 8 卦，
 * 世应遵循「八宫卦世应法」：本宫卦世在上爻、一世卦世在初爻 … 五世卦世在五爻，
 * 游魂世在四爻，归魂世在三爻。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/liuyao/gua64.ts`，未改任何数据 ——
 * 这张表的顺序错一位，整盘世应就全错，而且错得很隐蔽（卦名看着还是对的）。</p>
 */

/** 八卦：名、符号、阴阳三爻、五行 */
export const BA_GUA = {
  qian: { name: '乾', symbol: '☰', yang: [true, true, true], element: '金' },
  dui: { name: '兑', symbol: '☱', yang: [true, true, false], element: '金' },
  li: { name: '离', symbol: '☲', yang: [true, false, true], element: '火' },
  zhen: { name: '震', symbol: '☳', yang: [true, false, false], element: '木' },
  xun: { name: '巽', symbol: '☴', yang: [false, true, true], element: '木' },
  kan: { name: '坎', symbol: '☵', yang: [false, true, false], element: '水' },
  gen: { name: '艮', symbol: '☶', yang: [false, false, true], element: '土' },
  kun: { name: '坤', symbol: '☷', yang: [false, false, false], element: '土' },
} as const

export type BaGuaKey = keyof typeof BA_GUA

/** 八卦固定顺序（先天数 1-8：乾兑离震巽坎艮坤），查卦与起卦都按它取序号 */
export const BA_GUA_KEYS: readonly BaGuaKey[] = ['qian', 'dui', 'li', 'zhen', 'xun', 'kan', 'gen', 'kun']

/**
 * 上卦/下卦 → 卦名（周易序）。
 *
 * <p><b>键用 `upper-lower` 形式</b>：直接拼字符串会有歧义 —— `kan+kan`（坎为水）与
 * `kun+kan`（地水师）拼出来是同一个串，必然有一个被覆盖。加连字符就没有这个问题。</p>
 */
export const GUA_NAMES: Readonly<Record<string, string>> = {
  'qian-qian': '乾为天', 'qian-dui': '天泽履', 'qian-li': '天火同人', 'qian-zhen': '天雷无妄',
  'qian-xun': '天风姤', 'qian-kan': '天水讼', 'qian-gen': '天山遁', 'qian-kun': '天地否',
  'dui-qian': '泽天夬', 'dui-dui': '兑为泽', 'dui-li': '泽火革', 'dui-zhen': '泽雷随',
  'dui-xun': '泽风大过', 'dui-kan': '泽水困', 'dui-gen': '泽山咸', 'dui-kun': '泽地萃',
  'li-qian': '火天大有', 'li-dui': '火泽睽', 'li-li': '离为火', 'li-zhen': '火雷噬嗑',
  'li-xun': '火风鼎', 'li-kan': '火水未济', 'li-gen': '火山旅', 'li-kun': '火地晋',
  'zhen-qian': '雷天大壮', 'zhen-dui': '雷泽归妹', 'zhen-li': '雷火丰', 'zhen-zhen': '震为雷',
  'zhen-xun': '雷风恒', 'zhen-kan': '雷水解', 'zhen-gen': '雷山小过', 'zhen-kun': '雷地豫',
  'xun-qian': '风天小畜', 'xun-dui': '风泽中孚', 'xun-li': '风火家人', 'xun-zhen': '风雷益',
  'xun-xun': '巽为风', 'xun-kan': '风水涣', 'xun-gen': '风山渐', 'xun-kun': '风地观',
  'kan-qian': '水天需', 'kan-dui': '水泽节', 'kan-li': '水火既济', 'kan-zhen': '水雷屯',
  'kan-xun': '水风井', 'kan-kan': '坎为水', 'kan-gen': '水山蹇', 'kan-kun': '水地比',
  'gen-qian': '山天大畜', 'gen-dui': '山泽损', 'gen-li': '山火贲', 'gen-zhen': '山雷颐',
  'gen-xun': '山风蛊', 'gen-kan': '山水蒙', 'gen-gen': '艮为山', 'gen-kun': '山地剥',
  'kun-qian': '地天泰', 'kun-dui': '地泽临', 'kun-li': '地火明夷', 'kun-zhen': '地雷复',
  'kun-xun': '地风升', 'kun-kan': '地水师', 'kun-gen': '地山谦', 'kun-kun': '坤为地',
}

/** 一卦的完整装卦信息 */
export interface GuaInfo {
  /** 上卦键 */
  readonly upper: BaGuaKey
  /** 下卦键 */
  readonly lower: BaGuaKey
  /** 卦名（含上下象，如「水地比」） */
  readonly name: string
  /** 所属宫（八卦键） */
  readonly gong: BaGuaKey
  /** 世爻爻位 1-6 */
  readonly shi: number
}

/**
 * 每宫 8 卦的世爻：本宫 6、一世 1、二世 2 … 五世 5、游魂 4、归魂 3。
 */
const SHI_OF_INDEX: readonly number[] = [6, 1, 2, 3, 4, 5, 4, 3]

/**
 * 八宫 64 卦（本宫 → 一世 → 二世 → 三世 → 四世 → 五世 → 游魂 → 归魂）。
 *
 * <p>注意兑宫五世是「地山谦」、坤宫游魂是「水天需」—— 早年把「水天需」放进兑宫，
 * 需与谦互换会让这两个卦的宫五行（进而六亲）与世应全错，而卦名、纳甲、六神都还对，
 * 最难自查。已由元亨利贞、nbtools 两站对拍纠正。</p>
 */
const PALACES: Readonly<Record<BaGuaKey, readonly (readonly [BaGuaKey, BaGuaKey])[]>> = {
  qian: [['qian', 'qian'], ['qian', 'xun'], ['qian', 'gen'], ['qian', 'kun'],
    ['xun', 'kun'], ['gen', 'kun'], ['li', 'kun'], ['li', 'qian']],
  dui: [['dui', 'dui'], ['dui', 'kan'], ['dui', 'kun'], ['dui', 'gen'],
    ['kan', 'gen'], ['kun', 'gen'], ['zhen', 'gen'], ['zhen', 'dui']],
  li: [['li', 'li'], ['li', 'gen'], ['li', 'xun'], ['li', 'kan'],
    ['gen', 'kan'], ['xun', 'kan'], ['qian', 'kan'], ['qian', 'li']],
  zhen: [['zhen', 'zhen'], ['zhen', 'kun'], ['zhen', 'kan'], ['zhen', 'xun'],
    ['kun', 'xun'], ['kan', 'xun'], ['dui', 'xun'], ['dui', 'zhen']],
  xun: [['xun', 'xun'], ['xun', 'qian'], ['xun', 'li'], ['xun', 'zhen'],
    ['qian', 'zhen'], ['li', 'zhen'], ['gen', 'zhen'], ['gen', 'xun']],
  kan: [['kan', 'kan'], ['kan', 'dui'], ['kan', 'zhen'], ['kan', 'li'],
    ['dui', 'li'], ['zhen', 'li'], ['kun', 'li'], ['kun', 'kan']],
  gen: [['gen', 'gen'], ['gen', 'li'], ['gen', 'qian'], ['gen', 'dui'],
    ['li', 'dui'], ['qian', 'dui'], ['xun', 'dui'], ['xun', 'gen']],
  kun: [['kun', 'kun'], ['kun', 'zhen'], ['kun', 'dui'], ['kun', 'qian'],
    ['zhen', 'qian'], ['dui', 'qian'], ['kan', 'qian'], ['kan', 'kun']],
}

function buildPalaces(): GuaInfo[] {
  const out: GuaInfo[] = []
  for (const gong of BA_GUA_KEYS) {
    const list = PALACES[gong]
    list.forEach((pair, index) => {
      const upper = pair[0]
      const lower = pair[1]
      out.push({
        upper,
        lower,
        name: GUA_NAMES[`${upper}-${lower}`] ?? '未知卦',
        gong,
        shi: SHI_OF_INDEX[index] ?? 6,
      })
    })
  }
  return out
}

/** 64 卦表（含世应） */
export const GUA_64: readonly GuaInfo[] = buildPalaces()

/** 由六爻阴阳（自下而上，true=阳）查卦 */
export function findGua(yaos: readonly boolean[]): GuaInfo | undefined {
  const lower = BA_GUA_KEYS.find((key) => {
    const g = BA_GUA[key]
    return g.yang[0] === yaos[0] && g.yang[1] === yaos[1] && g.yang[2] === yaos[2]
  })
  const upper = BA_GUA_KEYS.find((key) => {
    const g = BA_GUA[key]
    return g.yang[0] === yaos[3] && g.yang[1] === yaos[4] && g.yang[2] === yaos[5]
  })
  if (!lower || !upper) {
    return undefined
  }
  return GUA_64.find((g) => g.upper === upper && g.lower === lower)
}

/** 应爻爻位：世隔两爻 */
export function yingOfShi(shi: number): number {
  return shi + 3 > 6 ? shi - 3 : shi + 3
}
