/**
 * 大六壬常量表（纯数据，无逻辑）。
 *
 * <p>与 `docs/大六壬算法逻辑.md` §4 逐条对应；改这里必须同步改文档与
 * `scripts/_dlr_engine_test.mjs` 的金样本基线（40 例 App + 88 例 xls）。</p>
 *
 * <p><b>解耦约定</b>：本文件只被 `utils/daliuren/**` 与 `pages/daliuren/**` 引用，
 * 不引任何其它模块，也不被其它模块引用（`scripts/_decouple_check.mjs` 强制校验）。</p>
 */

/** 地支（索引即序数：子=0 … 亥=11） */
export const Z = '子丑寅卯辰巳午未申酉戌亥'
/** 天干（索引即序数：甲=0 … 癸=9） */
export const G = '甲乙丙丁戊己庚辛壬癸'

/** 地支数组 */
export const ZHI = Z.split('')
/** 天干数组 */
export const GAN = G.split('')

/** 十干寄宫：天干 → 所寄地盘宫（甲寄寅、乙寄辰…） */
export const JIGONG: Record<string, string> = {
  甲: '寅',
  乙: '辰',
  丙: '巳',
  戊: '巳',
  丁: '未',
  己: '未',
  庚: '申',
  辛: '戌',
  壬: '亥',
  癸: '丑'
}

/**
 * 寄宫反查：地盘宫 → 该宫所寄之天干（巳纳丙戊、未纳丁己，故为多字串）。
 * 供涉害「含寄宫」口径（strict 模式）使用。
 */
export const JIGONG_GAN: Record<string, string> = Object.keys(JIGONG).reduce(
  (acc, gan) => {
    const gong = JIGONG[gan]
    acc[gong] = (acc[gong] || '') + gan
    return acc
  },
  {} as Record<string, string>
)

/** 五行（干支通用） */
export const WX: Record<string, string> = {
  子: '水',
  丑: '土',
  寅: '木',
  卯: '木',
  辰: '土',
  巳: '火',
  午: '火',
  未: '土',
  申: '金',
  酉: '金',
  戌: '土',
  亥: '水',
  甲: '木',
  乙: '木',
  丙: '火',
  丁: '火',
  戊: '土',
  己: '土',
  庚: '金',
  辛: '金',
  壬: '水',
  癸: '水'
}

/** 相克：我 → 我所克 */
export const KE: Record<string, string> = {
  木: '土',
  土: '水',
  水: '火',
  火: '金',
  金: '木'
}

/** 相生：我 → 我所生（六亲判定用） */
export const SHENG: Record<string, string> = {
  木: '火',
  火: '土',
  土: '金',
  金: '水',
  水: '木'
}

/** 三刑：支 → 所刑之支（自刑者为自身） */
export const XING: Record<string, string> = {
  子: '卯',
  卯: '子',
  寅: '巳',
  巳: '申',
  申: '寅',
  丑: '戌',
  戌: '未',
  未: '丑',
  辰: '辰',
  午: '午',
  酉: '酉',
  亥: '亥'
}

/** 驿马：三合局首字之冲（申子辰马在寅 …） */
export const YIMA: Record<string, string> = {
  申: '寅',
  子: '寅',
  辰: '寅',
  寅: '申',
  午: '申',
  戌: '申',
  巳: '亥',
  酉: '亥',
  丑: '亥',
  亥: '巳',
  卯: '巳',
  未: '巳'
}

/** 天干五合 */
export const HE: Record<string, string> = {
  甲: '己',
  己: '甲',
  乙: '庚',
  庚: '乙',
  丙: '辛',
  辛: '丙',
  丁: '壬',
  壬: '丁',
  戊: '癸',
  癸: '戊'
}

/** 三合局的下一位（申子辰 / 亥卯未 / 寅午戌 / 巳酉丑，顺时针） */
export const SANHE_NEXT: Record<string, string> = {
  申: '子',
  子: '辰',
  辰: '申',
  亥: '卯',
  卯: '未',
  未: '亥',
  寅: '午',
  午: '戌',
  戌: '寅',
  巳: '酉',
  酉: '丑',
  丑: '巳'
}

/** 四孟（见机判据） */
export const MENG = '寅申巳亥'
/** 四仲（察微判据） */
export const ZHONG = '子午卯酉'

/** 十二月将名（支 → 将名） */
export const JIANG_NAME: Record<string, string> = {
  子: '神后',
  丑: '大吉',
  寅: '功曹',
  卯: '太冲',
  辰: '天罡',
  巳: '太乙',
  午: '胜光',
  未: '小吉',
  申: '传送',
  酉: '从魁',
  戌: '河魁',
  亥: '登明'
}

/**
 * 中气 → 月将（换将只由中气触发，节气不换）。
 * 例：雨水后亥将登明、春分后戌将河魁……大寒后子将神后。
 */
export const ZHONGQI_JIANG: Record<string, string> = {
  雨水: '亥',
  春分: '戌',
  谷雨: '酉',
  小满: '申',
  夏至: '未',
  大暑: '午',
  处暑: '巳',
  秋分: '辰',
  霜降: '卯',
  小雪: '寅',
  冬至: '丑',
  大寒: '子'
}

/** 十二天将全名 */
export const JIANG_FULL: Record<string, string> = {
  贵: '贵人',
  蛇: '螣蛇',
  朱: '朱雀',
  合: '六合',
  勾: '勾陈',
  龙: '青龙',
  空: '天空',
  虎: '白虎',
  常: '太常',
  玄: '玄武',
  阴: '太阴',
  后: '天后'
}

/** 顺布序（贵人落亥子丑寅卯辰宫时，沿地盘顺行） */
export const JIANG_SHUN = '贵蛇朱合勾龙空虎常玄阴后'
/** 逆布序（贵人落巳午未申酉戌宫时，等价写成此序沿地盘顺行） */
export const JIANG_NI = '贵后阴玄常虎空龙勾合朱蛇'

/**
 * 昼夜贵人 —— 口径 ①「甲戊庚牛羊，乙己鼠猴乡，丙丁猪鸡位，壬癸蛇兔藏，六辛逢马虎」。
 * 昼贵（卯～申时）与夜贵（酉～寅时）分列。**默认口径，与参考 App 一致。**
 */
export const GUI_DAY: Record<string, string> = {
  甲: '丑',
  戊: '丑',
  庚: '丑',
  乙: '子',
  己: '子',
  丙: '亥',
  丁: '亥',
  壬: '巳',
  癸: '巳',
  辛: '午'
}

/** 夜贵（口径 ①） */
export const GUI_NIGHT: Record<string, string> = {
  甲: '未',
  戊: '未',
  庚: '未',
  乙: '申',
  己: '申',
  丙: '酉',
  丁: '酉',
  壬: '卯',
  癸: '卯',
  辛: '寅'
}

/**
 * 三种贵人口径的完整表（差异只在「甲」「庚」两干，其余八干各家一致）。
 *
 * <p><b>为什么做成可切换</b>：这是典籍里真实存在的分歧点，与涉害寄宫一样需要「研究对照」能力；
 * 但**默认必须锁死口径 ①**——它与参考 App 40 例一致，切走会让金样本对不上。</p>
 *
 * <p>三种口径的分歧细节（其余干支三表完全相同）：</p>
 * <table>
 *   <tr><td>① jiawugeng</td><td>甲 昼丑/夜未</td><td>庚 昼丑/夜未</td><td>甲戊庚同取牛羊</td></tr>
 *   <tr><td>② jiawujian</td><td>甲 昼丑/夜未</td><td><b>庚 昼寅/夜午</b></td><td>「庚辛逢虎马」，把庚从牛羊改到虎马</td></tr>
 *   <tr><td>③ jiamaowugeng</td><td><b>甲 昼未/夜丑</b></td><td>庚 昼丑/夜未</td><td>「甲羊戊庚牛」，甲与戊庚分列、甲先取羊</td></tr>
 * </table>
 */
export const GUI_SCHOOLS: Record<'jiawugeng' | 'jiawujian' | 'jiamaowugeng', {
  day: Record<string, string>
  night: Record<string, string>
}> = {
  jiawugeng: { day: GUI_DAY, night: GUI_NIGHT },
  jiawujian: {
    day: { ...GUI_DAY, 庚: '寅' },
    night: { ...GUI_NIGHT, 庚: '午' }
  },
  jiamaowugeng: {
    day: { ...GUI_DAY, 甲: '未' },
    night: { ...GUI_NIGHT, 甲: '丑' }
  }
}

/** 课体大类映射（method 去掉「·」「:」后的前缀 → 大类） */
export const KETI_CLASS: Record<string, string> = {
  重审: '贼克',
  元首: '贼克',
  '重审/元首': '贼克',
  比用: '比用',
  涉害: '涉害',
  见机: '涉害',
  察微: '涉害',
  缀瑕: '涉害',
  蒿矢: '遥克',
  弹射: '遥克',
  虎视: '昴星',
  冬蛇掩目: '昴星',
  别责: '别责',
  八专: '八专',
  伏吟: '伏吟',
  返吟: '返吟'
}

/** 时辰名 */
export const SHI_NAME: Record<string, string> = {
  子: '子时',
  丑: '丑时',
  寅: '寅时',
  卯: '卯时',
  辰: '辰时',
  巳: '巳时',
  午: '午时',
  未: '未时',
  申: '申时',
  酉: '酉时',
  戌: '戌时',
  亥: '亥时'
}

/** 空亡位显示字符（App 与古籍通行：空亡支不标遁干） */
export const KONG_CHAR = '〇'
