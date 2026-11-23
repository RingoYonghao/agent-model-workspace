const prompt = [
  '请以子平八字理论解读以下命盘并给出简要建议。',
  '命主：命主（男）',
  '公历：1990年5月20日 14:30',
  '农历：一九九〇年四月廿六（庚午年，属马）',
  '盘面：',
  '年柱 庚午｜庚印比｜藏干 丁比 己正印｜路旁土｜胎神',
  '月柱 壬午｜壬食神｜藏干 丁比 己正印｜杨柳木｜驿马',
  '日柱 庚午｜日主庚金｜藏干 丁比 己正印｜路旁土｜将星',
  '时柱 庚辰｜庚比肩｜藏干 乙正财 戊正印｜白蜡金｜华盖',
  '胎元 壬午｜命宫 丙寅｜身宫 丙寅',
  '起运：出生后 6 个月 08天（顺排，交运 1990-12-16 14:30）',
  '大运：1990(0岁)庚午 1995(5岁)辛未 2000(15岁)壬申 2005(25岁)癸酉 2010(35岁)甲戌 2015(45岁)乙亥 2020(55岁)丙子 2025(65岁)丁丑',
  '请依次从：一、五行与日主强弱；二、格局与用神；三、性格特质；四、事业与财运；五、婚姻；六、健康与注意事项，分条解读，语言精炼。'
].join('\n')

async function run(base, label) {
  const t0 = Date.now()
  const kinds = {}
  let text = ''
  let done = false
  let err = null
  let tools = []
  try {
    const r = await fetch(base + '/open/v1/skills/bazi/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message: prompt, userId: 'miniapp', conversationId: 'diag-' + label + '-' + Date.now() })
    })
    const reader = r.body.getReader()
    const dec = new TextDecoder('utf-8')
    let buf = ''
    for (;;) {
      const { done: fin, value } = await reader.read()
      if (fin) { break }
      buf += dec.decode(value, { stream: true })
      const parts = buf.split('\n\n')
      buf = parts.pop() || ''
      for (const p of parts) {
        const ev = (p.match(/^event:(\S+)/m) || [])[1] || '?'
        const dm = p.match(/^data:(.*)$/m)
        let data = {}
        try { data = JSON.parse(dm ? dm[1] : '{}') } catch (e) {}
        kinds[ev] = (kinds[ev] || 0) + 1
        if (ev === 'TEXT') text += data.content || ''
        if (ev === 'TOOL_CALL') tools.push((data.toolCall && data.toolCall.name) || '?')
        if (ev === 'DONE') done = true
        if (ev === 'ERROR') err = data.content
      }
    }
  } catch (e) { err = e.message }
  console.log('[' + label + '] 耗时=' + (Date.now() - t0) + 'ms 事件=' + JSON.stringify(kinds) + ' DONE=' + done + ' 工具=' + JSON.stringify(tools))
  console.log('[' + label + '] 正文长度=' + text.length + ' 结尾=' + JSON.stringify(text.slice(-120)) + (err ? ' 错误=' + err : ''))
}

await run('http://127.0.0.1:38083', '直连platform')
await run('http://127.0.0.1:38080', '走网关')