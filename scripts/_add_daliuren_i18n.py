# -*- coding: utf-8 -*-
"""向 13 个语言包插入大六壬词条（menu / pageTitles / page.daliuren）。

策略：
  · zh-CN / zh-TW / zh-yue 手写中文（zh-yue 沿用繁体，粤语书面语与繁体一致）；
  · en 手写英文；
  · 其余 9 个语种**回退英文**并在块首注明 TODO（与 vue-i18n 的 fallback 语义一致，
    保证「不缺 key、不冒 key 名」，母语校对时只改这一个块即可）。

锚点：`  menu: {` / `  pageTitles: {` / `  page: {`（13 个文件均唯一）。
幂等：已存在 `    daliuren: {` 的文件跳过，可重复执行。

用法：python scripts/_add_daliuren_i18n.py
"""
import io
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
LOCALES = os.path.join(HERE, '..', 'agent-miniapp', 'src', 'i18n', 'locales')

# ---------------------------------------------------------------- 中文字典
ZH = {
    'cardQuerent': '求测人',
    'querentHint': '可不填',
    'labelName': '名称',
    'namePlaceholder': '请输入求测人名称（可空）',
    'labelGender': '性别',
    'male': '男',
    'female': '女',
    'cardMatter': '所占之事',
    'labelMatter': '所占之事',
    'matterPlaceholder': '例：这笔款项本月能到账吗？',
    'labelType': '占事类型',
    'pickCategory': '选大类',
    'pickSubType': '选小类',
    'noSubTypes': '该大类下暂无小类',
    'cardArchive': '归档',
    'chipUngrouped': '未分组',
    'chipTags': '{n} 个标签',
    'chipRemark': '有备注',
    'chipTag': '标签',
    'remarkTitle': '占事备注',
    'remarkHint': '补充起课缘由或特殊情况；会随案例一起存档',
    'remarkPrefix': '备注：{x}',
    'cardTime': '起课时间',
    'now': '此刻',
    'labelJiang': '月将',
    'jiangAuto': '自动（中气换将）',
    'labelShi': '占时',
    'shiAuto': '自动（按时柱）',
    'labelBirth': '本命年',
    'birthPlaceholder': '出生年（可空）',
    'labelPlace': '起课地点',
    'placeTipNone': '未选地点，按北京时间起课',
    'placeTipOff': '已选地点，未启用真太阳时',
    'placeTipOn': '真太阳时 经度 {lon}° 偏移 {m} 分',
    'trueSolarNeedPlace': '请先选择起课地点',
    'labelTrueSolar': '真太阳时',
    'cardSettings': '起课设置',
    'settingsCollapse': '收起面板',
    'resetDefault': '恢复默认',
    'shehaiLabel': '涉害口径',
    'shehaiNone': '不计寄宫（默认）',
    'shehaiStrict': '含寄宫（古籍字面）',
    'shehaiTip': '默认口径已由 7 例参考盘裁定，切换仅供研究对照',
    'previewPillars': '四柱',
    'previewKe': '课体',
    'previewJu': '局数',
    'previewJiang': '月将',
    'submit': '立即起课',
    'submitting': '起课中…',
    'needMatter': '请填写所占之事',
    'openFailed': '打开排盘页失败',
    'castFailed': '起课失败',
    'loadTypeFailed': '占事类型加载失败',
    'noResult': '没有排盘结果',
    'unnamed': '未留名',
    'reviewBadge': '档案回看 · 快照与当时一致',
    'cardSiZhu': '四柱',
    'cardSanChuan': '三传',
    'cardSiKe': '四课',
    'cardPan': '天地盘',
    'cardMeta': '课体与神煞',
    'chuanChu': '初传',
    'chuanZhong': '中传',
    'chuanMo': '末传',
    'keNo': '{n}课',
    'labelShang': '上',
    'labelXia': '下',
    'labelLinGong': '临宫',
    'juText': '第 {n} 局',
    'xunShouLabel': '旬首',
    'kongLabel': '空亡',
    'yiMaLabel': '驿马',
    'dingMaLabel': '丁马',
    'benMingLabel': '本命',
    'xingNianLabel': '行年',
    'xuSuiText': '虚岁 {n}',
    'zhouYeDay': '昼占',
    'zhouYeNight': '夜占',
    'guiRenLabel': '贵人',
    'jiangLabel': '月将',
    'shiLabel': '占时',
    'methodLabel': '课体',
    'aiBtn': 'AI 断课',
    'saveBtn': '保存到档案',
    'savedToArchive': '已存入档案',
    'saving': '保存中…',
    'saveFailed': '保存失败',
    'historyBtn': '起课历史',
    'chatTitle': 'AI 断课',
    'chatSummary': '已带入整盘（四课三传/天地盘/天将/旬空）',
    'chatPlaceholder': '可继续追问应期、用神、趋避…',
    'chatNoChart': '没有排盘结果',
    'saveCase': '保存断课',
    'aiDisabled': '该模块 AI 断课未启用',
    'historyTitle': '起课历史',
    'historyHint': '本地草稿',
    'historyEmpty': '还没有起课记录',
    'historyLoadFailed': '历史加载失败',
    'historyUntitled': '大六壬',
}

TW = {
    'cardQuerent': '求測人',
    'querentHint': '可不填',
    'labelName': '名稱',
    'namePlaceholder': '請輸入求測人名稱（可空）',
    'labelGender': '性別',
    'male': '男',
    'female': '女',
    'cardMatter': '所占之事',
    'labelMatter': '所占之事',
    'matterPlaceholder': '例：這筆款項本月能到帳嗎？',
    'labelType': '占事類型',
    'pickCategory': '選大類',
    'pickSubType': '選小類',
    'noSubTypes': '該大類下暫無小類',
    'cardArchive': '歸檔',
    'chipUngrouped': '未分組',
    'chipTags': '{n} 個標籤',
    'chipRemark': '有備註',
    'chipTag': '標籤',
    'remarkTitle': '占事備註',
    'remarkHint': '補充起課緣由或特殊情況；會隨案例一起存檔',
    'remarkPrefix': '備註：{x}',
    'cardTime': '起課時間',
    'now': '此刻',
    'labelJiang': '月將',
    'jiangAuto': '自動（中氣換將）',
    'labelShi': '占時',
    'shiAuto': '自動（按時柱）',
    'labelBirth': '本命年',
    'birthPlaceholder': '出生年（可空）',
    'labelPlace': '起課地點',
    'placeTipNone': '未選地點，按北京時間起課',
    'placeTipOff': '已選地點，未啟用真太陽時',
    'placeTipOn': '真太陽時 經度 {lon}° 偏移 {m} 分',
    'trueSolarNeedPlace': '請先選擇起課地點',
    'labelTrueSolar': '真太陽時',
    'cardSettings': '起課設定',
    'settingsCollapse': '收起面板',
    'resetDefault': '恢復預設',
    'shehaiLabel': '涉害口徑',
    'shehaiNone': '不計寄宮（預設）',
    'shehaiStrict': '含寄宮（古籍字面）',
    'shehaiTip': '預設口徑已由 7 例參考盤裁定，切換僅供研究對照',
    'previewPillars': '四柱',
    'previewKe': '課體',
    'previewJu': '局數',
    'previewJiang': '月將',
    'submit': '立即起課',
    'submitting': '起課中…',
    'needMatter': '請填寫所占之事',
    'openFailed': '開啟排盤頁失敗',
    'castFailed': '起課失敗',
    'loadTypeFailed': '占事類型載入失敗',
    'noResult': '沒有排盤結果',
    'unnamed': '未留名',
    'reviewBadge': '檔案回看 · 快照與當時一致',
    'cardSiZhu': '四柱',
    'cardSanChuan': '三傳',
    'cardSiKe': '四課',
    'cardPan': '天地盤',
    'cardMeta': '課體與神煞',
    'chuanChu': '初傳',
    'chuanZhong': '中傳',
    'chuanMo': '末傳',
    'keNo': '{n}課',
    'labelShang': '上',
    'labelXia': '下',
    'labelLinGong': '臨宮',
    'juText': '第 {n} 局',
    'xunShouLabel': '旬首',
    'kongLabel': '空亡',
    'yiMaLabel': '驛馬',
    'dingMaLabel': '丁馬',
    'benMingLabel': '本命',
    'xingNianLabel': '行年',
    'xuSuiText': '虛歲 {n}',
    'zhouYeDay': '晝占',
    'zhouYeNight': '夜占',
    'guiRenLabel': '貴人',
    'jiangLabel': '月將',
    'shiLabel': '占時',
    'methodLabel': '課體',
    'aiBtn': 'AI 斷課',
    'saveBtn': '儲存到檔案',
    'savedToArchive': '已存入檔案',
    'saving': '儲存中…',
    'saveFailed': '儲存失敗',
    'historyBtn': '起課歷史',
    'chatTitle': 'AI 斷課',
    'chatSummary': '已帶入整盤（四課三傳/天地盤/天將/旬空）',
    'chatPlaceholder': '可繼續追問應期、用神、趨避…',
    'chatNoChart': '沒有排盤結果',
    'saveCase': '儲存斷課',
    'aiDisabled': '該模組 AI 斷課未啟用',
    'historyTitle': '起課歷史',
    'historyHint': '本機草稿',
    'historyEmpty': '還沒有起課紀錄',
    'historyLoadFailed': '歷史載入失敗',
    'historyUntitled': '大六壬',
}

EN = {
    'cardQuerent': 'Querent',
    'querentHint': 'Optional',
    'labelName': 'Name',
    'namePlaceholder': 'Querent name (optional)',
    'labelGender': 'Gender',
    'male': 'Male',
    'female': 'Female',
    'cardMatter': 'Question',
    'labelMatter': 'Question',
    'matterPlaceholder': 'e.g. Will the payment arrive this month?',
    'labelType': 'Category',
    'pickCategory': 'Pick category',
    'pickSubType': 'Pick sub-type',
    'noSubTypes': 'No sub-type under this category',
    'cardArchive': 'Archive',
    'chipUngrouped': 'No group',
    'chipTags': '{n} tags',
    'chipRemark': 'Has note',
    'chipTag': 'Tags',
    'remarkTitle': 'Note',
    'remarkHint': 'Context for this casting; saved with the case',
    'remarkPrefix': 'Note: {x}',
    'cardTime': 'Casting time',
    'now': 'Now',
    'labelJiang': 'Month general',
    'jiangAuto': 'Auto (by mid-term)',
    'labelShi': 'Hour branch',
    'shiAuto': 'Auto (by hour pillar)',
    'labelBirth': 'Birth year',
    'birthPlaceholder': 'Birth year (optional)',
    'labelPlace': 'Place',
    'placeTipNone': 'No place; Beijing time is used',
    'placeTipOff': 'Place selected; true solar time is off',
    'placeTipOn': 'True solar time: lon {lon}°, offset {m} min',
    'trueSolarNeedPlace': 'Pick a place first',
    'labelTrueSolar': 'True solar time',
    'cardSettings': 'Settings',
    'settingsCollapse': 'Collapse',
    'resetDefault': 'Reset',
    'shehaiLabel': 'She-hai mode',
    'shehaiNone': 'Exclude lodge (default)',
    'shehaiStrict': 'Include lodge (classical)',
    'shehaiTip': 'Default ruled by 7 reference charts; switch for study only',
    'previewPillars': 'Pillars',
    'previewKe': 'Pattern',
    'previewJu': 'Board no.',
    'previewJiang': 'General',
    'submit': 'Cast chart',
    'submitting': 'Casting…',
    'needMatter': 'Please describe your question',
    'openFailed': 'Cannot open chart page',
    'castFailed': 'Casting failed',
    'loadTypeFailed': 'Failed to load categories',
    'noResult': 'No chart',
    'unnamed': 'Unnamed',
    'reviewBadge': 'Archive review · snapshot as saved',
    'cardSiZhu': 'Four pillars',
    'cardSanChuan': 'Three transmissions',
    'cardSiKe': 'Four lessons',
    'cardPan': 'Heaven-earth plate',
    'cardMeta': 'Pattern & spirits',
    'chuanChu': 'First',
    'chuanZhong': 'Middle',
    'chuanMo': 'Last',
    'keNo': 'Lesson {n}',
    'labelShang': 'Up',
    'labelXia': 'Down',
    'labelLinGong': 'Falls on',
    'juText': 'Board {n}',
    'xunShouLabel': 'Xun head',
    'kongLabel': 'Void',
    'yiMaLabel': 'Post horse',
    'dingMaLabel': 'Ding horse',
    'benMingLabel': 'Natal',
    'xingNianLabel': 'Annual',
    'xuSuiText': 'Age {n}',
    'zhouYeDay': 'Day',
    'zhouYeNight': 'Night',
    'guiRenLabel': 'Noble',
    'jiangLabel': 'General',
    'shiLabel': 'Hour',
    'methodLabel': 'Pattern',
    'aiBtn': 'AI reading',
    'saveBtn': 'Save to archive',
    'savedToArchive': 'Saved to archive',
    'saving': 'Saving…',
    'saveFailed': 'Save failed',
    'historyBtn': 'History',
    'chatTitle': 'AI reading',
    'chatSummary': 'Full chart attached (lessons, transmissions, plate, spirits)',
    'chatPlaceholder': 'Ask about timing, focus, or advice…',
    'chatNoChart': 'No chart',
    'saveCase': 'Save reading',
    'aiDisabled': 'AI reading is disabled for this module',
    'historyTitle': 'Casting history',
    'historyHint': 'Local drafts',
    'historyEmpty': 'No records yet',
    'historyLoadFailed': 'Failed to load history',
    'historyUntitled': 'Da Liu Ren',
}

MENU = {'zh-CN': '大六壬', 'zh-TW': '大六壬', 'zh-yue': '大六壬', 'en': 'Da Liu Ren'}
TITLES = {
    'zh-CN': ('大六壬起课', '大六壬排盘', 'AI 断课', '起课历史'),
    'zh-TW': ('大六壬起課', '大六壬排盤', 'AI 斷課', '起課歷史'),
    'zh-yue': ('大六壬起課', '大六壬排盤', 'AI 斷課', '起課歷史'),
    'en': ('Da Liu Ren Cast', 'Da Liu Ren Chart', 'AI Reading', 'Casting History'),
}
TITLE_KEYS = ('daliurenIndex', 'daliurenResult', 'daliurenChat', 'daliurenHistory')

FALLBACK = {'de', 'fr', 'he', 'ja', 'ko', 'la', 'ms', 'ru', 'th'}


def q(s):
    """转成 TS 单引号字符串字面量"""
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def block(dic, indent, note=None):
    out = []
    pad = ' ' * indent
    if note:
        out.append(pad + '/* %s */' % note)
    out.append(pad + 'daliuren: {')
    for k, v in dic.items():
        out.append('%s  %s: %s,' % (pad, k, q(v)))
    out.append(pad + '},')
    return '\n'.join(out)


def insert_after(text, anchor, payload):
    idx = text.find(anchor)
    if idx < 0:
        return None
    end = text.index('\n', idx) + 1
    return text[:end] + payload + '\n' + text[end:]


def main():
    files = sorted(f for f in os.listdir(LOCALES) if f.endswith('.ts'))
    changed = 0
    for name in files:
        code = name[:-3]
        path = os.path.join(LOCALES, name)
        text = io.open(path, encoding='utf-8').read()
        if '    daliuren: {' in text:
            print('  跳过 %s（已存在）' % name)
            continue

        if code in FALLBACK:
            dic, note = EN, 'TODO(i18n): 暂回退英文，母语校对后替换本块'
            menu, titles = EN['historyUntitled'], ('Da Liu Ren Cast', 'Da Liu Ren Chart', 'AI Reading', 'Casting History')
        elif code in ('zh-TW', 'zh-yue'):
            dic, note = TW, None
            menu, titles = MENU[code], TITLES[code]
        elif code == 'zh-CN':
            dic, note = ZH, None
            menu, titles = MENU[code], TITLES[code]
        else:
            dic, note = EN, None
            menu, titles = MENU[code], TITLES[code]

        t = insert_after(text, '  menu: {', '    daliuren: %s,' % q(menu))
        if t is None:
            print('  ✗ %s 找不到 menu 锚点' % name)
            continue
        tt = insert_after(t, '  pageTitles: {', '\n'.join('    %s: %s,' % (k, q(v)) for k, v in zip(TITLE_KEYS, titles)))
        if tt is None:
            print('  ✗ %s 找不到 pageTitles 锚点' % name)
            continue
        tt = re.sub(r'\n\n+', '\n', tt)
        tp = insert_after(tt, '  page: {', block(dic, 4, note))
        if tp is None:
            print('  ✗ %s 找不到 page 锚点' % name)
            continue
        tp = re.sub(r'\n\n+', '\n', tp)
        io.open(path, 'w', encoding='utf-8', newline='\n').write(tp)
        changed += 1
        print('  ✓ %s（%d 个 daliuren 词条）' % (name, len(dic)))
    print('\n共更新 %d 个语言包' % changed)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
