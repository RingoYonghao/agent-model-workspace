/**
 * 十干克应（天盘干 × 地盘干）。
 *
 * <h3>数据来源与口径（2026-10-25 升级）</h3>
 * <p>原先只有参考 App 的金样本（53 张案例，只录星/门/神/干/标记，<b>没有克应文本</b>），
 * 因此只敢给「组合名 + 14 条可考定名 + 生克关系」，不敢写断语。</p>
 *
 * <p>本轮引入**第二数据源**：元亨利贞网（p.china95.com）排盘系统。该站每局输出该盘
 * 涉及的全部十干克应断语，经 288 局采样收敛出 **81 条**有效组合的断语文本
 * （原始采集见 docs/_qm_work/gan-keying-raw.json，采集脚本 scripts/_qm_harvest-keying.mjs）。</p>
 *
 * <p><b>为什么是 81 条而不是 100 条</b>：甲遁于六仪（戊己庚辛壬癸），在盘面上不显为
 * 天地盘干，故「甲加X」「X加甲」共 19 组在实盘中<b>结构上不可达</b>；剩余 81 组即全集。
 * 这同时解释了为何此前数出的「可考定名」也集中在非甲组合。</p>
 *
 * <h3>仍保留的三层结构</h3>
 * <ol>
 *   <li><b>组合名</b>（定义式）：`乙加辛`；</li>
 *   <li><b>格局名</b>：可考定名（14 条）+ 干同伏吟，未收录的不给名字（宁缺毋编）；</li>
 *   <li><b>生克关系</b>：五行推导，纯规则可验。</li>
 * </ol>
 *
 * <p><b>断语文本（duanYu）</b>：随第二数据源一并落地，供 AI 提示词与详情卡引用；
 * 界面默认只展示格局名与生克，断语按需展开，避免盘面过载。</p>
 *
 * <p>见 docs/奇门算法逻辑.md 第 12 节；回归断言见 scripts/check-qimen.mjs、
 * 交叉验证见 scripts/check-qimen-vs-china95.mjs。</p>
 */

import type { KeYing } from './types'
import { GAN_KE_YING_DUAN_YU } from './keYingDuanYu'

/** 天干五行 */
const GAN_WUXING: Record<string, '木' | '火' | '土' | '金' | '水'> = {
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

/** 五行相克：key 克 value */
const KE: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }
/** 五行相生：key 生 value */
const SHENG: Record<string, string> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }

/**
 * 经典格局定名表，键为「天盘干 + 地盘干」。
 *
 * <p>只收可考定名；表外的组合不给名字（<b>不要</b>为了让界面好看而补编）。
 * 定名与第二数据源（元亨利贞网）交叉核对：12/14 逐字一致，2 条为异名同格，
 * 别名记在 {@link GAN_KE_YING_ALIAS}。</p>
 */
export const GAN_KE_YING: Record<string, { geju: string; luck: KeYing['luck'] }> = {
  戊丙: { geju: '青龙返首', luck: 'ji' },
  丙戊: { geju: '飞鸟跌穴', luck: 'ji' },
  乙辛: { geju: '青龙逃走', luck: 'xiong' },
  辛乙: { geju: '白虎猖狂', luck: 'xiong' },
  丁癸: { geju: '朱雀投江', luck: 'xiong' },
  癸丁: { geju: '螣蛇夭矫', luck: 'xiong' },
  庚丙: { geju: '太白入荧', luck: 'xiong' },
  丙庚: { geju: '荧入太白', luck: 'xiong' },
  庚己: { geju: '刑格', luck: 'xiong' },
  庚癸: { geju: '大格', luck: 'xiong' },
  庚壬: { geju: '上格', luck: 'xiong' },
  庚庚: { geju: '太白同宫', luck: 'xiong' },
  壬壬: { geju: '蛇入地罗', luck: 'xiong' },
  己己: { geju: '地户逢鬼', luck: 'xiong' }
}

/**
 * 异名同格别名（同一组合在文献中有两种叫法）。
 *
 * 与元亨利贞网断语逐条核对得出：
 * - 戊加丙：本站用「青龙返首」，站点断语作「青龙反首」；
 * - 丙加庚：本站用「荧入太白」，站点断语作「火入金乡」。
 * 两者指同一格，界面按本站定名展示，别名保留以便检索与 AI 引用。
 */
export const GAN_KE_YING_ALIAS: Record<string, string[]> = {
  戊丙: ['青龙反首'],
  丙庚: ['火入金乡']
}

/**
 * 求某宫的十干克应。
 *
 * @param tianGan 天盘干
 * @param diGan 地盘干
 */
export function keYingOf(tianGan: string, diGan: string): KeYing {
  const tw = GAN_WUXING[tianGan]
  const dw = GAN_WUXING[diGan]
  let relation: KeYing['relation'] = 'he'
  if (tw && dw) {
    if (tw === dw) {
      relation = 'he'
    } else if (KE[tw] === dw) {
      relation = 'ke'
    } else if (KE[dw] === tw) {
      relation = 'beiKe'
    } else if (SHENG[tw] === dw) {
      relation = 'sheng'
    } else if (SHENG[dw] === tw) {
      relation = 'beiSheng'
    }
  }

  const pair = `${tianGan}加${diGan}`
  // 干同即伏吟（定义式，不需另立表）；其余查定名表，查不到只给组合与生克
  const hit = tianGan === diGan ? { geju: '伏吟', luck: 'ping' as const } : GAN_KE_YING[`${tianGan}${diGan}`]
  const duanYu = GAN_KE_YING_DUAN_YU[pair]
  const base = hit ? { pair, geju: hit.geju, relation, luck: hit.luck } : { pair, relation, luck: 'ping' as const }
  return duanYu ? { ...base, duanYu } : base
}
