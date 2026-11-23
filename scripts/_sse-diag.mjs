const body = {
  message: '请为我排盘分析：1990年5月20日出生，男，浙江杭州。真太阳时已换算，节气与四柱如下，请按流程给出完整解读。',
  userId: 'miniapp',
  conversationId: 'diag2-' + Date.now()
}
const r = await fetch('http://127.0.0.1:38083/open/v1/skills/bazi/chat', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body)
})
console.log('状态=' + r.status)
const reader = r.body.getReader()
const dec = new TextDecoder('utf-8')
const t0 = Date.now()
let buf = ''
let text = ''
let thinking = ''
const kinds = {}
const specials = []
let ended = '未结束'
for (;;) {
  const { done, value } = await reader.read()
  if (done) { ended = 'EOF(' + (Date.now() - t0) + 'ms)'; break }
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
    if (ev === 'THINKING') thinking += data.content || ''
    if (ev === 'TOOL_CALL' || ev === 'TOOL_RESULT' || ev === 'ERROR' || ev === 'DONE' || ev === 'STEP_START' || ev === 'STEP_END') {
      specials.push('[' + (Date.now() - t0) + 'ms] ' + ev + ' ' + JSON.stringify(data).slice(0, 260))
    }
  }
}
console.log('事件统计=' + JSON.stringify(kinds))
console.log('THINKING 长度=' + thinking.length + ' 结尾=' + JSON.stringify(thinking.slice(-160)))
console.log('TEXT 长度=' + text.length)
console.log('TEXT 结尾=' + JSON.stringify(text.slice(-300)))
console.log('--- 特殊事件 ---')
specials.slice(-14).forEach((s) => console.log(s))
console.log('结束=' + ended)