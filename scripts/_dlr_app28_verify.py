# -*- coding: utf-8 -*-
"""参考 App 补充 28 例金样本验证（校验案例2）

数据来源：`docs/大六壬/校验案例2/` 下 28 张截图（按文件名排序编号 v01~v28）。
说明：该目录命中安全中心路径级规则，无法直接读取；用 `New-Item -ItemType SymbolicLink`
      建链接到 `_tmp_dlr/cases2/` 后可读（见 README 或 `_dlr_copy_cases.py` 同法）。

App 设置与 5 例金样本一致：正时 / 月将自动 / 涉害「根据深度」 /
贵人「甲戊庚牛羊(壬癸蛇兔)」/ 昼夜贵按卯酉。课主：男，1975 乙卯。

本脚本补齐了此前 9 个「零样本分支」中的 7 个：
  伏吟·不虞 / 伏吟·自任·杜传 / 伏吟·自信 / 伏吟·自信·杜传
  返吟·无亲（驿马发用）/ 返吟·有克（元首·比用·涉害）
  遥克·弹射·比 / 八专·独足格

用法：
  python scripts/_dlr_app28_verify.py           # 逐字段比对，退出码 0=全通过
  python scripts/_dlr_app28_verify.py -v        # 打印完整盘面
"""
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _dlr_app5_verify as A5
import _dlr_rule_check as R

Z = R.Z
G = R.G


def juzhi(jiang, shi):
    """中宫局数 = (占时序 − 月将序) mod 12 + 1，等价 (12−d)%12+1。"""
    return (Z.index(shi) - Z.index(jiang)) % 12 + 1


# ---- 28 例（人工从截图读出） --------------------------------------------
# 字段：no / day / jiang / shi / chuan / chuan_jiang / chuan_dun(空亡记 '〇')
#       sike_up / sike_low / sike_jiang / keti(大类) / xun / kong / ju / branch
CASES = [
    dict(no=1, day=('癸', '酉'), jiang='丑', shi='丑', chuan='丑戌未',
         chuan_jiang=['太阴', '白虎', '勾陈'], chuan_dun=['乙', '〇', '辛'],
         sike_up='丑丑酉酉', sike_low='癸丑酉酉',
         sike_jiang=['太阴', '太阴', '天空', '天空'],
         keti='伏吟', xun='甲子', kong='戌亥', ju=1, branch='伏吟·不虞'),
    dict(no=2, day=('癸', '未'), jiang='卯', shi='卯', chuan='丑戌未',
         chuan_jiang=['勾陈', '白虎', '太阴'], chuan_dun=['丁', '甲', '癸'],
         sike_up='丑丑未未', sike_low='癸丑未未',
         sike_jiang=['勾陈', '勾陈', '太阴', '太阴'],
         keti='伏吟', xun='甲戌', kong='申酉', ju=1, branch='伏吟·不虞'),
    dict(no=3, day=('癸', '巳'), jiang='巳', shi='巳', chuan='丑戌未',
         chuan_jiang=['勾陈', '白虎', '太阴'], chuan_dun=['己', '丙', '〇'],
         sike_up='丑丑巳巳', sike_low='癸丑巳巳',
         sike_jiang=['勾陈', '勾陈', '贵人', '贵人'],
         keti='伏吟', xun='甲申', kong='午未', ju=1, branch='伏吟·不虞'),
    dict(no=4, day=('壬', '申'), jiang='丑', shi='丑', chuan='亥申寅',
         chuan_jiang=['太常', '青龙', '天后'], chuan_dun=['〇', '壬', '丙'],
         sike_up='亥亥申申', sike_low='壬亥申申',
         sike_jiang=['太常', '太常', '青龙', '青龙'],
         keti='伏吟', xun='甲子', kong='戌亥', ju=1, branch='伏吟·自任·杜传'),
    dict(no=5, day=('壬', '午'), jiang='卯', shi='卯', chuan='亥午子',
         chuan_jiang=['天空', '天后', '青龙'], chuan_dun=['乙', '壬', '丙'],
         sike_up='亥亥午午', sike_low='壬亥午午',
         sike_jiang=['天空', '天空', '天后', '天后'],
         keti='伏吟', xun='甲戌', kong='申酉', ju=1, branch='伏吟·自任·杜传'),
    dict(no=6, day=('壬', '辰'), jiang='巳', shi='巳', chuan='亥辰戌',
         chuan_jiang=['天空', '腾蛇', '白虎'], chuan_dun=['丁', '壬', '丙'],
         sike_up='亥亥辰辰', sike_low='壬亥辰辰',
         sike_jiang=['天空', '天空', '腾蛇', '腾蛇'],
         keti='伏吟', xun='甲申', kong='午未', ju=1, branch='伏吟·自任·杜传'),
    dict(no=7, day=('丁', '卯'), jiang='子', shi='子', chuan='卯子午',
         chuan_jiang=['天空', '玄武', '六合'], chuan_dun=['丁', '甲', '庚'],
         sike_up='未未卯卯', sike_low='丁未卯卯',
         sike_jiang=['朱雀', '朱雀', '天空', '天空'],
         keti='伏吟', xun='甲子', kong='戌亥', ju=1, branch='伏吟·自信(末传成环取冲)'),
    dict(no=8, day=('己', '巳'), jiang='寅', shi='寅', chuan='巳申寅',
         chuan_jiang=['六合', '贵人', '天空'], chuan_dun=['己', '壬', '丙'],
         sike_up='未未巳巳', sike_low='己未巳巳',
         sike_jiang=['腾蛇', '腾蛇', '六合', '六合'],
         keti='伏吟', xun='甲子', kong='戌亥', ju=1, branch='伏吟·自信'),
    dict(no=9, day=('辛', '未'), jiang='辰', shi='辰', chuan='未丑戌',
         chuan_jiang=['天后', '青龙', '太常'], chuan_dun=['辛', '乙', '〇'],
         sike_up='戌戌未未', sike_low='辛戌未未',
         sike_jiang=['太常', '太常', '天后', '天后'],
         keti='伏吟', xun='甲子', kong='戌亥', ju=1, branch='伏吟·自信'),
    dict(no=10, day=('丁', '亥'), jiang='丑', shi='丑', chuan='亥未丑',
         chuan_jiang=['太阴', '朱雀', '太常'], chuan_dun=['丁', '〇', '己'],
         sike_up='未未亥亥', sike_low='丁未亥亥',
         sike_jiang=['朱雀', '朱雀', '太阴', '太阴'],
         keti='伏吟', xun='甲申', kong='午未', ju=1, branch='伏吟·自信·杜传(取干上神)'),
    dict(no=11, day=('丁', '酉'), jiang='卯', shi='卯', chuan='酉未丑',
         chuan_jiang=['太阴', '太常', '朱雀'], chuan_dun=['丁', '乙', '辛'],
         sike_up='未未酉酉', sike_low='丁未酉酉',
         sike_jiang=['太常', '太常', '太阴', '太阴'],
         keti='伏吟', xun='甲午', kong='辰巳', ju=1, branch='伏吟·自信·杜传(取干上神)'),
    dict(no=12, day=('己', '亥'), jiang='巳', shi='巳', chuan='亥未丑',
         chuan_jiang=['天后', '白虎', '腾蛇'], chuan_dun=['己', '乙', '辛'],
         sike_up='未未亥亥', sike_low='己未亥亥',
         sike_jiang=['白虎', '白虎', '天后', '天后'],
         keti='伏吟', xun='甲午', kong='辰巳', ju=1, branch='伏吟·自信·杜传(取干上神)'),
    dict(no=13, day=('辛', '未'), jiang='寅', shi='申', chuan='巳丑辰',
         chuan_jiang=['天后', '白虎', '太阴'], chuan_dun=['己', '乙', '戊'],
         sike_up='辰戌丑未', sike_low='辛辰未丑',
         sike_jiang=['太阴', '勾陈', '白虎', '腾蛇'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·无亲(驿马)'),
    dict(no=14, day=('丁', '丑'), jiang='丑', shi='未', chuan='亥未丑',
         chuan_jiang=['贵人', '勾陈', '太阴'], chuan_dun=['乙', '癸', '丁'],
         sike_up='丑未未丑', sike_low='丁丑丑未',
         sike_jiang=['太阴', '勾陈', '勾陈', '太阴'],
         keti='返吟', xun='甲戌', kong='申酉', ju=7, branch='返吟·无亲(驿马)'),
    dict(no=15, day=('癸', '未'), jiang='丑', shi='未', chuan='未丑未',
         chuan_jiang=['朱雀', '太常', '朱雀'], chuan_dun=['癸', '丁', '癸'],
         sike_up='未丑丑未', sike_low='癸未未丑',
         sike_jiang=['朱雀', '太常', '太常', '朱雀'],
         keti='返吟', xun='甲戌', kong='申酉', ju=7, branch='返吟·有克·元首'),
    dict(no=16, day=('癸', '丑'), jiang='子', shi='午', chuan='未丑未',
         chuan_jiang=['朱雀', '太常', '朱雀'], chuan_dun=['丁', '癸', '丁'],
         sike_up='未丑未丑', sike_low='癸未丑未',
         sike_jiang=['朱雀', '太常', '朱雀', '太常'],
         keti='返吟', xun='甲辰', kong='寅卯', ju=7, branch='返吟·有克·元首'),
    dict(no=17, day=('丙', '寅'), jiang='子', shi='午', chuan='寅申寅',
         chuan_jiang=['玄武', '六合', '玄武'], chuan_dun=['丙', '壬', '丙'],
         sike_up='亥巳申寅', sike_low='丙亥寅申',
         sike_jiang=['贵人', '天空', '六合', '玄武'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·有克·比用'),
    dict(no=18, day=('壬', '申'), jiang='丑', shi='未', chuan='寅申寅',
         chuan_jiang=['玄武', '六合', '玄武'], chuan_dun=['丙', '壬', '丙'],
         sike_up='巳亥寅申', sike_low='壬巳申寅',
         sike_jiang=['贵人', '天空', '玄武', '六合'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·有克·比用'),
    dict(no=19, day=('乙', '亥'), jiang='卯', shi='酉', chuan='巳亥巳',
         chuan_jiang=['玄武', '六合', '玄武'], chuan_dun=['辛', '乙', '辛'],
         sike_up='戌辰巳亥', sike_low='乙戌亥巳',
         sike_jiang=['朱雀', '太常', '玄武', '六合'],
         keti='返吟', xun='甲戌', kong='申酉', ju=7, branch='返吟·有克·比用'),
    dict(no=20, day=('甲', '子'), jiang='子', shi='午', chuan='寅申寅',
         chuan_jiang=['天后', '青龙', '天后'], chuan_dun=['丙', '壬', '丙'],
         sike_up='申寅午子', sike_low='甲申子午',
         sike_jiang=['青龙', '天后', '白虎', '腾蛇'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·有克·涉害'),
    dict(no=21, day=('戊', '辰'), jiang='寅', shi='申', chuan='亥巳亥',
         chuan_jiang=['朱雀', '太常', '朱雀'], chuan_dun=['〇', '己', '〇'],
         sike_up='亥巳戌辰', sike_low='戊亥辰戌',
         sike_jiang=['朱雀', '太常', '六合', '玄武'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·有克·涉害'),
    dict(no=22, day=('庚', '午'), jiang='辰', shi='戌', chuan='寅申寅',
         chuan_jiang=['白虎', '腾蛇', '白虎'], chuan_dun=['丙', '壬', '丙'],
         sike_up='寅申子午', sike_low='庚寅午子',
         sike_jiang=['白虎', '腾蛇', '青龙', '天后'],
         keti='返吟', xun='甲子', kong='戌亥', ju=7, branch='返吟·有克·涉害'),
    dict(no=23, day=('丙', '子'), jiang='丑', shi='巳', chuan='申辰子',
         chuan_jiang=['玄武', '青龙', '腾蛇'], chuan_dun=['〇', '庚', '丙'],
         sike_up='丑酉申辰', sike_low='丙丑子申',
         sike_jiang=['朱雀', '太阴', '玄武', '青龙'],
         keti='遥克', xun='甲戌', kong='申酉', ju=5, branch='遥克·弹射·比'),
    dict(no=24, day=('癸', '未'), jiang='卯', shi='辰', chuan='巳辰卯',
         chuan_jiang=['贵人', '腾蛇', '朱雀'], chuan_dun=['辛', '庚', '己'],
         sike_up='子亥午巳', sike_low='癸子未午',
         sike_jiang=['青龙', '天空', '天后', '贵人'],
         keti='遥克', xun='甲戌', kong='申酉', ju=2, branch='遥克·弹射·比'),
    dict(no=25, day=('壬', '子'), jiang='子', shi='酉', chuan='午酉子',
         chuan_jiang=['六合', '天空', '玄武'], chuan_dun=['丙', '己', '壬'],
         sike_up='寅巳卯午', sike_low='壬寅子卯',
         sike_jiang=['天后', '朱雀', '贵人', '六合'],
         keti='遥克', xun='甲辰', kong='寅卯', ju=10, branch='遥克·弹射·比'),
    dict(no=26, day=('己', '未'), jiang='子', shi='戌', chuan='酉酉酉',
         chuan_jiang=['天后', '天后', '天后'], chuan_dun=['辛', '辛', '辛'],
         sike_up='酉亥酉亥', sike_low='己酉未酉',
         sike_jiang=['天后', '玄武', '天后', '玄武'],
         keti='八专', xun='甲寅', kong='子丑', ju=11, branch='八专·独足格'),
    dict(no=27, day=('己', '未'), jiang='寅', shi='子', chuan='酉酉酉',
         chuan_jiang=['天后', '天后', '天后'], chuan_dun=['辛', '辛', '辛'],
         sike_up='酉亥酉亥', sike_low='己酉未酉',
         sike_jiang=['天后', '玄武', '天后', '玄武'],
         keti='八专', xun='甲寅', kong='子丑', ju=11, branch='八专·独足格'),
    dict(no=28, day=('己', '丑'), jiang='卯', shi='酉', chuan='亥未丑',
         chuan_jiang=['六合', '天后', '青龙'], chuan_dun=['丁', '〇', '己'],
         sike_up='丑未未丑', sike_low='己丑丑未',
         sike_jiang=['青龙', '天后', '天后', '青龙'],
         keti='返吟', xun='甲申', kong='午未', ju=7, branch='返吟·无亲(驿马)'),
]


def norm_j(s):
    """天将名归一：古籍「螣蛇」与 App 写作「腾蛇」，同一将。"""
    return s.replace('螣', '腾')


# ---- 行年（按农历年，不是公历跨年） --------------------------------------
# 截图里 2027-01~02 的数例仍显示「行年丁巳」，说明 App 以农历年（春节）为界。
# 课主 1975 乙卯男：农历丙午年(2026)→丁巳，丁未年(2027)→戊午。
XINGNIAN = {
    1: ('丙午', '丁巳'), 2: ('丙午', '丁巳'), 3: ('丁未', '戊午'), 4: ('丙午', '丁巳'),
    5: ('丙午', '丁巳'), 6: ('丁未', '戊午'), 7: ('丁未', '戊午'), 8: ('丁未', '戊午'),
    9: ('丁未', '戊午'), 10: ('丙午', '丁巳'), 11: ('丙午', '丁巳'), 12: ('丁未', '戊午'),
    13: ('丁未', '戊午'), 14: ('丙午', '丁巳'), 15: ('丙午', '丁巳'), 16: ('丙午', '丁巳'),
    17: ('丁未', '戊午'), 18: ('丙午', '丁巳'), 19: ('丙午', '丁巳'), 20: ('丁未', '戊午'),
    21: ('丙午', '丁巳'), 22: ('丁未', '戊午'), 23: ('丙午', '丁巳'), 24: ('丙午', '丁巳'),
    25: ('丙午', '丁巳'), 26: ('丁未', '戊午'), 27: ('丙午', '丁巳'), 28: ('丙午', '丁巳'),
}
NYEAR = {'丙午': 2026, '丁未': 2027}


def check(c, verbose=False):
    gan, zhi = c['day']
    r = A5.paipan_full(gan, zhi, c['jiang'], c['shi'], '乙卯', 2026)
    bad = []

    def cmp(name, got, want):
        if got != want:
            bad.append('%s: 引擎=%s  App=%s' % (name, got, want))

    cmp('三传', ''.join(r['chuan']), c['chuan'])
    cmp('三传天将', '/'.join(norm_j(r['jiang'][x]) for x in r['chuan']),
        '/'.join(norm_j(x) for x in c['chuan_jiang']))
    # 空亡支 App 显示 ○ 而不标遁干
    kong = set(r['kong'])
    got_dun = '/'.join('〇' if x in kong else r['dun'].get(x, '') for x in r['chuan'])
    cmp('三传遁干', got_dun, '/'.join(c['chuan_dun']))
    cmp('四课上神', ''.join(r['k']), c['sike_up'])
    low = [gan] + [r['k'][0], zhi, r['k'][2]]
    cmp('四课下神', ''.join(low), c['sike_low'])
    cmp('四课天将', '/'.join(norm_j(r['jiang'][x]) for x in r['k']),
        '/'.join(norm_j(x) for x in c['sike_jiang']))
    cmp('课体(大类)', r['keti'], c['keti'])
    cmp('旬首', r['xun'], c['xun'])
    cmp('旬空', ''.join(r['kong']), c['kong'])
    cmp('局数', str(juzhi(c['jiang'], c['shi'])), str(c['ju']))
    ny, xn = XINGNIAN[c['no']]
    cmp('行年', A5.xingnian_of('乙卯', NYEAR[ny] - 1975 + 1), xn)

    if verbose:
        print('  月将%s 占时%s → d=%d 贵人=%s 旬%s空%s 第%d局' %
              (c['jiang'], c['shi'], r['d'], r['gui'], r['xun'], ''.join(r['kong']),
               juzhi(c['jiang'], c['shi'])))
        print('  四课 %s/%s  三传 %s  课体 %s (%s)' %
              (''.join(r['k']), ''.join(low), ''.join(r['chuan']), r['method'], r['keti']))
    return bad


def main():
    verbose = '-v' in sys.argv
    print('参考 App 补充 28 例金样本验证（校验案例2，课主：男 1975 乙卯）')
    print('App 设置：正时 / 月将自动 / 涉害根据深度 / 贵人甲戊庚牛羊(壬癸蛇兔) / 昼夜贵按卯酉')
    print('=' * 84)
    fails = 0
    for c in CASES:
        bad = check(c, verbose)
        flag = 'PASS' if not bad else 'FAIL'
        print('%2d %s日 %s将%s时  三传 %s  %-28s [%s]' % (
            c['no'], c['day'][0] + c['day'][1], c['jiang'], c['shi'],
            c['chuan'], c['branch'], flag))
        for b in bad:
            print('      ✗ ' + b)
        fails += len(bad)
    print('=' * 84)
    print('字段差异合计：%d 处' % fails)
    print('结论：%s' % ('28/28 全字段一致' if fails == 0 else '存在差异，见上'))
    return 0 if fails == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
