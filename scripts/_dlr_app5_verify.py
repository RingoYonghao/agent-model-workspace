# -*- coding: utf-8 -*-
"""参考 App 5 例校准验证（金样本）

数据来源：`docs/大六壬/校验案例/` 下 5 张截图（另附「默认条件」设置页）。
起课设置（App 默认）：正时 / 月将自动 / 涉害「根据深度」/ 贵人「甲戊庚牛羊(壬癸蛇兔)」/ 昼夜贵按卯酉自动。
课主：男，1975 乙卯（用于本命与行年）。

本脚本把这 5 例人工读出的**全部盘面字段**硬编码为期望值，与 `_dlr_rule_check.paipan`
（按九宗门 1.15.1~1.15.9 原文实现）逐字段比对，作为闸门二金样本基线。

用法：
  python scripts/_dlr_app5_verify.py           # 逐字段比对，退出码 0=全通过
  python scripts/_dlr_app5_verify.py -v        # 打印完整盘面
"""
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _dlr_rule_check as R

Z = R.Z
G = R.G

# ---- 天将 ----------------------------------------------------------------
# 贵人歌（App 默认第一组）：甲戊庚牛羊，乙己鼠猴乡，丙丁猪鸡位，壬癸蛇兔藏，六辛逢马虎
GUI_DAY = {'甲': '丑', '戊': '丑', '庚': '丑', '乙': '子', '己': '子',
           '丙': '亥', '丁': '亥', '壬': '巳', '癸': '巳', '辛': '午'}
GUI_NIGHT = {'甲': '未', '戊': '未', '庚': '未', '乙': '申', '己': '申',
             '丙': '酉', '丁': '酉', '壬': '卯', '癸': '卯', '辛': '寅'}
JIANG_SHUN = '贵蛇朱合勾龙空虎常玄阴后'
JIANG_NI = '贵后阴玄常虎空龙勾合朱蛇'


def is_day(shi):
    """卯酉分昼夜：卯辰巳午未申为昼，酉戌亥子丑寅为夜。"""
    return Z.index(shi) in (3, 4, 5, 6, 7, 8)


def guiren(gan, shi):
    return (GUI_DAY if is_day(shi) else GUI_NIGHT)[gan]


JIANG_FULL = {'贵': '贵人', '蛇': '螣蛇', '朱': '朱雀', '合': '六合', '勾': '勾陈',
              '龙': '青龙', '空': '天空', '虎': '白虎', '常': '太常', '玄': '玄武',
              '阴': '太阴', '后': '天后'}


def jiang_map(gan, shi, d):
    """返回 {天盘支: 天将}。

    贵人加临于「贵支所落之地盘宫」，该宫在亥子丑寅卯辰 → 天将沿地盘顺行（将序 贵蛇朱合勾龙空虎常玄阴后），
    在巳午未申酉戌 → 沿地盘逆行（等价写成 贵后阴玄常虎空龙勾合朱蛇 沿地盘顺行）。
    键必须换回**天盘支**：地盘宫 g 上的天盘支 = g + d。
    """
    gz = guiren(gan, shi)
    luo = (Z.index(gz) - d) % 12          # 贵人所临地盘宫
    order = JIANG_SHUN if Z[luo] in '亥子丑寅卯辰' else JIANG_NI
    return {Z[(luo + i + d) % 12]: JIANG_FULL[order[i]] for i in range(12)}


# ---- 旬 ----------------------------------------------------------------
def ganzhi_index(gz):
    for i in range(60):
        if G[i % 10] + Z[i % 12] == gz:
            return i
    raise ValueError(gz)


def xun_info(gan, zhi):
    """返回 (旬首, {支: 旬遁干}, 旬空两支)。

    大六壬的遁干用**旬遁**：六十甲子每旬自甲起顺推（非五子元遁）。
    旬首 = 甲 + Z[(旬序*10) % 12]，旬序 = 日柱序 // 10。

    注意显示口径（2026-10-25 复核 33 例 App 截图确认）：**空亡支一律显示 `○`，不标遁干**
    （例1 三传 `甲子/〇亥/〇戌`、例4 初传 `〇丑`）。本函数仍返回 12 支的续借干（甲子旬 戌=甲、亥=乙）
    供内部计算，但比对时按 `○` 展示，见 check()。
    """
    n = ganzhi_index(gan + zhi)
    head_zhi = Z[((n // 10) * 10) % 12]
    hz = Z.index(head_zhi)
    dun = {Z[(hz + k) % 12]: G[k % 10] for k in range(12)}
    kong = (Z[(hz + 10) % 12], Z[(hz + 11) % 12])
    return '甲' + head_zhi, dun, kong


# ---- 行年 --------------------------------------------------------------
def xingnian_of(birth_gz, age, male=True):
    """古法：男一岁起丙寅顺行、女一岁起壬申逆行，一岁一位；虚岁计。"""
    start = ganzhi_index('丙寅' if male else '壬申')
    step = (age - 1) * (1 if male else -1)
    i = (start + step) % 60
    return G[i % 10] + Z[i % 12]


# ---- 完整盘面 -----------------------------------------------------------
KETI_CLASS = {
    '重审': '贼克', '元首': '贼克', '重审/元首': '贼克',
    '比用': '比用',
    '涉害': '涉害', '见机': '涉害', '察微': '涉害', '缀瑕': '涉害',
    '蒿矢': '遥克', '弹射': '遥克',
    '虎视': '昴星', '冬蛇掩目': '昴星',
    '别责': '别责', '八专': '八专', '伏吟': '伏吟', '返吟': '返吟',
}


def keti_class(method):
    base = method.split('·')[0].split(':')[0]
    return KETI_CLASS.get(base, base)


def paipan_full(gan, zhi, jiang, shi, birth_gz, year, cfg=None):
    r = R.paipan(gan, zhi, jiang, shi, cfg)
    d = r['d']
    xun, dun, kong = xun_info(gan, zhi)
    jm = jiang_map(gan, shi, d)
    return {
        'd': d,
        'k': r['k'],
        'kz': r['kz'],
        'chuan': r['chuan'],
        'method': r['method'],
        'keti': keti_class(r['method']),
        'xun': xun,
        'kong': kong,
        'dun': dun,
        'jiang': jm,
        'gui': guiren(gan, shi),
        'pan': {Z[(Z.index(t) - d) % 12]: t for t in Z},   # 地盘宫 -> 天盘支
        'benming': birth_gz,
        'xingnian': xingnian_of(birth_gz, year - 1975 + 1),
    }


# ---- 5 例金样本（人工从截图读出） ---------------------------------------
# 字段：day/jiang/shi、公历、四柱、年、期望 三传(支)/三传将/四课(上神)/四课(下神)/
#       四课将/课体/旬空/天将全盘/本命/行年
CASES = [
    dict(no=1, date='2026-02-20 00:30', pillars='丙午 庚寅 乙丑 丙子',
         day=('乙', '丑'), jiang='亥', shi='子', year=2026,
         chuan='子亥戌', chuan_jiang=['太常', '玄武', '太阴'],
         chuan_dun=['甲', '〇', '〇'],
         sike_up='卯寅子亥', sike_low='乙卯丑子',
         sike_jiang=['青龙', '天空', '太常', '玄武'],
         keti='贼克', xun='甲子', kong='戌亥',
         pan='寅:丑 卯:寅 辰:卯 巳:辰 午:巳 未:午 申:未 酉:申 戌:酉 亥:戌 子:亥 丑:子',
         jiang_all='巳:勾陈 午:六合 未:朱雀 申:螣蛇 辰:青龙 酉:贵人 '
                   '卯:天空 戌:天后 寅:白虎 丑:太常 子:玄武 亥:太阴',
         benming='乙卯', xingnian='丁巳'),
    dict(no=2, date='2026-02-20 22:30', pillars='丙午 庚寅 乙丑 丁亥',
         day=('乙', '丑'), jiang='亥', shi='亥', year=2026,
         chuan='辰丑戌', chuan_jiang=['勾陈', '白虎', '太阴'],
         chuan_dun=['戊', '乙', '〇'],
         sike_up='辰辰丑丑', sike_low='乙辰丑丑',
         sike_jiang=['勾陈', '勾陈', '白虎', '白虎'],
         keti='伏吟', xun='甲子', kong='戌亥',
         pan='寅:寅 卯:卯 辰:辰 巳:巳 午:午 未:未 申:申 酉:酉 戌:戌 亥:亥 子:子 丑:丑',
         jiang_all='寅:天空 卯:青龙 辰:勾陈 巳:六合 午:朱雀 未:螣蛇 '
                   '申:贵人 酉:天后 戌:太阴 亥:玄武 子:太常 丑:白虎',
         benming='乙卯', xingnian='丁巳'),
    dict(no=3, date='2025-03-23 16:30', pillars='乙巳 己卯 辛卯 丙申',
         day=('辛', '卯'), jiang='戌', shi='申', year=2025,
         chuan='巳未酉', chuan_jiang=['天后', '螣蛇', '六合'],
         chuan_dun=['癸', '〇', '乙'],
         sike_up='子寅巳未', sike_low='辛子卯巳',
         sike_jiang=['天空', '太常', '天后', '螣蛇'],
         keti='遥克', xun='甲申', kong='午未',
         pan='寅:辰 卯:巳 辰:午 巳:未 午:申 未:酉 申:戌 酉:亥 戌:子 亥:丑 子:寅 丑:卯',
         jiang_all='寅:太阴 卯:天后 辰:贵人 巳:螣蛇 午:朱雀 未:六合 '
                   '申:勾陈 酉:青龙 戌:天空 亥:白虎 子:太常 丑:玄武',
         benming='乙卯', xingnian='丙辰'),
    dict(no=4, date='2027-04-10 00:30', pillars='丁未 甲辰 己未 甲子',
         day=('己', '未'), jiang='戌', shi='子', year=2027,
         chuan='丑巳巳', chuan_jiang=['白虎', '六合', '六合'],
         chuan_dun=['〇', '丁', '丁'],
         sike_up='巳卯巳卯', sike_low='己巳未巳',
         sike_jiang=['六合', '青龙', '六合', '青龙'],
         keti='八专', xun='甲寅', kong='子丑',
         pan='寅:子 卯:丑 辰:寅 巳:卯 午:辰 未:巳 申:午 酉:未 戌:申 亥:酉 子:戌 丑:亥',
         jiang_all='寅:太常 卯:白虎 辰:天空 巳:青龙 午:勾陈 未:六合 '
                   '申:朱雀 酉:螣蛇 戌:贵人 亥:天后 子:太阴 丑:玄武',
         benming='乙卯', xingnian='戊午'),
    dict(no=5, date='2024-05-26 16:30', pillars='甲辰 己巳 庚寅 甲申',
         day=('庚', '寅'), jiang='申', shi='申', year=2024,
         chuan='申寅巳', chuan_jiang=['白虎', '螣蛇', '勾陈'],
         chuan_dun=['甲', '庚', '癸'],
         sike_up='申申寅寅', sike_low='庚申寅寅',
         sike_jiang=['白虎', '白虎', '螣蛇', '螣蛇'],
         keti='伏吟', xun='甲申', kong='午未',
         pan='寅:寅 卯:卯 辰:辰 巳:巳 午:午 未:未 申:申 酉:酉 戌:戌 亥:亥 子:子 丑:丑',
         jiang_all='寅:螣蛇 卯:朱雀 辰:六合 巳:勾陈 午:青龙 未:天空 '
                   '申:白虎 酉:太常 戌:玄武 亥:太阴 子:天后 丑:贵人',
         benming='乙卯', xingnian='乙卯'),
]


def parse_kv(s):
    out = {}
    for part in s.split():
        k, v = part.split(':')
        out[k] = v
    return out


def norm_j(s):
    """天将名归一：古籍「螣蛇」与 App 写作「腾蛇」，同一将。"""
    return s.replace('螣', '腾')


def check(c, verbose=False):
    gan, zhi = c['day']
    r = paipan_full(gan, zhi, c['jiang'], c['shi'], c['benming'], c['year'])
    bad = []

    def cmp(name, got, want):
        if got != want:
            bad.append('%s: 引擎=%s  App=%s' % (name, got, want))

    cmp('三传', ''.join(r['chuan']), c['chuan'])
    cmp('三传天将', '/'.join(norm_j(r['jiang'][x]) for x in r['chuan']),
        '/'.join(norm_j(x) for x in c['chuan_jiang']))
    kong = set(r['kong'])
    cmp('三传遁干', '/'.join('〇' if x in kong else r['dun'].get(x, '') for x in r['chuan']),
        '/'.join(c['chuan_dun']))
    cmp('四课上神', ''.join(r['k']), c['sike_up'])
    low = [gan] + [r['k'][0], zhi, r['k'][2]]
    cmp('四课下神', ''.join(low), c['sike_low'])
    cmp('四课天将', '/'.join(norm_j(r['jiang'][x]) for x in r['k']),
        '/'.join(norm_j(x) for x in c['sike_jiang']))
    cmp('课体(大类)', r['keti'], c['keti'])
    cmp('旬首', r['xun'], c['xun'])
    cmp('旬空', ''.join(r['kong']), c['kong'])
    cmp('天地盘', ' '.join('%s:%s' % (g, r['pan'][g]) for g in '寅卯辰巳午未申酉戌亥子丑'),
        ' '.join('%s:%s' % (g, parse_kv(c['pan'])[g]) for g in '寅卯辰巳午未申酉戌亥子丑'))
    cmp('十二月将', ' '.join('%s:%s' % (g, r['jiang'][r['pan'][g]]) for g in '寅卯辰巳午未申酉戌亥子丑'),
        ' '.join('%s:%s' % (g, parse_kv(c['jiang_all'])[g]) for g in '寅卯辰巳午未申酉戌亥子丑'))
    cmp('本命', r['benming'], c['benming'])
    cmp('行年', r['xingnian'], c['xingnian'])

    if verbose:
        print('  月将%s 占时%s → d=%d  贵人=%s  旬=%s空%s' %
              (c['jiang'], c['shi'], r['d'], r['gui'], r['xun'], ''.join(r['kong'])))
        print('  三传 %s  课体 %s (%s)' % (''.join(r['chuan']), r['method'], r['keti']))
    return bad


def main():
    verbose = '-v' in sys.argv
    print('参考 App 5 例金样本验证（课主：男 1975 乙卯）')
    print('App 设置：正时 / 月将自动 / 涉害根据深度 / 贵人甲戊庚牛羊(壬癸蛇兔) / 昼夜贵按卯酉')
    print('=' * 78)
    fails = 0
    for c in CASES:
        bad = check(c, verbose)
        flag = 'PASS' if not bad else 'FAIL'
        print('例%d %-16s %s日 %s将%s时  三传 %s  %s  [%s]' % (
            c['no'], c['date'], c['day'][0] + c['day'][1], c['jiang'], c['shi'],
            c['chuan'], c['keti'], flag))
        for b in bad:
            print('      ✗ ' + b)
        fails += len(bad)
    print('=' * 78)
    print('字段差异合计：%d 处' % fails)
    print('结论：%s' % ('5/5 全字段一致' if fails == 0 else '存在差异，见上'))
    return 0 if fails == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
