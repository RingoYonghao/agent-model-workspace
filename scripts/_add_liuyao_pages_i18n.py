# -*- coding: utf-8 -*-
"""灌六爻新页面（摇卦/报数/时间/每日一卦）的文案。"""
import glob
import io
import os
import re

# page.liuyao.* 新增 key：简体, 繁体, 英文
LIUYAO = {
    # 起卦页：按钮随方式变
    "nextCoins": ("开始摇卦", "開始搖卦", "Start shaking"),
    "nextNumber": ("报数起卦", "報數起卦", "Cast by numbers"),
    "nextTime": ("按此刻起卦", "按此刻起卦", "Cast by this moment"),
    # 摇卦页
    "coinThrow": ("摇卦", "搖卦", "Shake the coins"),
    "coinProgress": ("已摇 {done} / 6 爻", "已搖 {done} / 6 爻", "Shaken {done} / 6 lines"),
    "coinBack": ("背", "背", "Back"),
    "coinFront": ("字", "字", "Face"),
    "coinResult": ("{backs} 枚背面", "{backs} 枚背面", "{backs} backs"),
    "coinYaoList": ("六爻", "六爻", "The six lines"),
    "coinPosition": ("{n} 爻", "{n} 爻", "Line {n}"),
    "coinNotYet": ("还没摇", "還沒搖", "Not yet"),
    "coinMoving": ("动", "動", "Moving"),
    "coinShake": ("摇第 {n} 爻", "搖第 {n} 爻", "Shake line {n}"),
    "coinCast": ("成卦", "成卦", "Cast"),
    "coinHint": ("连续摇六次，自初爻摇至上爻", "連續搖六次，自初爻搖至上爻",
                 "Shake six times, from the bottom line upward"),
    "coinOldYang": ("老阳（重）", "老陽（重）", "Old Yang (moving)"),
    "coinOldYin": ("老阴（交）", "老陰（交）", "Old Yin (moving)"),
    "coinYoungYang": ("少阳（单）", "少陽（單）", "Young Yang"),
    "coinYoungYin": ("少阴（拆）", "少陰（拆）", "Young Yin"),
    "coinReShakeTitle": ("重摇这一爻？", "重搖這一支？", "Shake this line again?"),
    "coinReShakeText": ("重摇会覆盖这一爻的结果", "重搖會覆蓋這一支的結果",
                         "Re-shaking will overwrite this line"),
    "coinReShakeOk": ("重摇", "重搖", "Re-shake"),
    # 报数页
    "numberLabel": ("报三个数字", "報三個數字", "Give three numbers"),
    "numberFirst": ("第一数", "第一數", "First"),
    "numberSecond": ("第二数", "第二數", "Second"),
    "numberThird": ("第三数", "第三數", "Third"),
    "numberRandom": ("随机取数", "隨機取數", "Random"),
    "numberPreview": ("卦象预览", "卦象預覽", "Preview"),
    "numberUpper": ("上卦", "上卦", "Upper"),
    "numberLower": ("下卦", "下卦", "Lower"),
    "numberMovingAt": ("动爻 第 {n} 爻", "動爻 第 {n} 爻", "Moving line {n}"),
    "numberInvalid": ("请输入 1~9999 的整数", "請輸入 1~9999 的整數",
                      "Enter integers from 1 to 9999"),
    "numberRuleTitle": ("起卦规则", "起卦規則", "Rules"),
    "numberRuleBase": ("以此刻时间起本卦（年月日时取数）", "以此刻時間起本卦（年月日時取數）",
                       "The base chart is cast from the current moment"),
    "numberRuleMoving": ("三数之和 {sum} → {sum}÷6 余 {r} → 第 {n} 爻动",
                          "三數之和 {sum} → {sum}÷6 餘 {r} → 第 {n} 爻動",
                          "Sum {sum} → {sum}÷6 remainder {r} → line {n} moves"),
    "numberRuleRest": ("其余五爻为静", "其餘五爻為靜", "The other five lines stay still"),
    "numberCast": ("成卦", "成卦", "Cast"),
    # 时间页
    "timeCalendar": ("历法口径", "曆法口徑", "Calendar"),
    "timeLunar": ("农历", "農曆", "Lunar"),
    "timeSolar": ("公历", "公曆", "Solar"),
    "timeCalendarHint": ("两种历法的月日都可起卦，结果会不同", "兩種曆法的月日都可起卦，結果會不同",
                          "Both calendars work; the chart differs"),
    "timeMoment": ("起卦时刻", "起卦時刻", "Moment"),
    "timeNow": ("此刻起卦", "此刻起卦", "Use now"),
    "timeDate": ("日期", "日期", "Date"),
    "timeHour": ("时辰", "時辰", "Hour"),
    "timePreview": ("卦象预览", "卦象預覽", "Preview"),
    "timeCast": ("成卦", "成卦", "Cast"),
    "timeRuleBase": ("以年月日时取数起卦", "以年月日時取數起卦",
                     "Cast from the year, month, day and hour"),
    # 每日一卦
    "dailyTitle": ("每日一卦", "每日一卦", "Daily hexagram"),
    "dailyGua": ("今日卦象", "今日卦象", "Today's hexagram"),
    "dailyYaoList": ("六爻速览", "六爻速覽", "The six lines"),
    "dailySameForAll": ("系统按日期统一起卦，所有人今天看到的是同一个卦",
                        "系統按日期統一起卦，所有人今天看到的是同一個卦",
                        'Cast by date — everyone sees the same hexagram today'),
    "dailyViewChart": ("查看完整卦象", "查看完整卦象", "View full chart"),
    "dailyAiRead": ("AI 解卦", "AI 解卦", "AI reading"),
    "dailyCopyLink": ("复制链接", "複製連結", "Copy link"),
    "dailyLinkCopied": ("链接已复制", "連結已複製", "Link copied"),
    "dailyMatter": ("每日一卦", "每日一卦", "Daily hexagram"),
    "dailyPickHint": ("用左右箭头切换日期", "用左右箭頭切換日期",
                      "Use the arrows to change the date"),
}

# pageTitles 新增
TITLES = {
    "liuyaoCoin": ("手动摇卦", "手動搖卦", "Shake Coins"),
    "liuyaoNumber": ("数理起卦", "數理起卦", "Cast by Numbers"),
    "liuyaoTime": ("时间起卦", "時間起卦", "Cast by Time"),
    "liuyaoDaily": ("每日一卦", "每日一卦", "Daily Hexagram"),
}

# page.index 新增
INDEX = {
    "dailyEntry": ("今日一卦", "今日一卦", "Today's hexagram"),
    "dailyView": ("查看", "查看", "View"),
}


def upsert(src, anchor_re, lines, indent):
    """在锚点后插入若干行（已存在则跳过）。"""
    m = re.search(anchor_re, src)
    if not m:
        return src, 0
    added = 0
    for key, value in lines:
        if re.search(r"(?m)^\s*%s:" % re.escape(key), src):
            continue
        src = src[: m.end()] + "\n" + "%s%s: '%s'," % (indent, key, value.replace("'", "\\'")) + src[m.end():]
        added += 1
        m = re.search(anchor_re, src)
    return src, added


for p in sorted(glob.glob("agent-miniapp/src/i18n/locales/*.ts")):
    lang = os.path.basename(p).replace(".ts", "")
    src = io.open(p, encoding="utf-8").read()
    idx = 0 if lang == "zh-CN" else (1 if lang in ("zh-TW", "zh-yue") else 2)

    src, n1 = upsert(
        src,
        r"(?m)^(\s+)liuyao: \{",
        [(k, v[idx]) for k, v in LIUYAO.items()],
        "      ",
    )
    src, n2 = upsert(
        src,
        r"(?m)^  pageTitles: \{",
        [(k, v[idx]) for k, v in TITLES.items()],
        "    ",
    )
    src, n3 = upsert(
        src,
        r"(?m)^(\s+)index: \{",
        [(k, v[idx]) for k, v in INDEX.items()],
        "      ",
    )
    io.open(p, "w", encoding="utf-8", newline="\n").write(src)
    print("%-8s +%d" % (lang, n1 + n2 + n3))
