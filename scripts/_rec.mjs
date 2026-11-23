import { chromium } from 'playwright-core'
import fs from 'node:fs'
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
})
const ctx = await browser.newContext({ viewport: { width: 400, height: 820 }, permissions: ['microphone'] })
const page = await ctx.newPage()
await page.goto('http://localhost:5173/h5/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForTimeout(6000)
const b64 = await page.evaluate(async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' })
  const chunks = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start()
  await new Promise((r) => setTimeout(r, 4000))
  await new Promise((r) => { rec.onstop = r; rec.stop() })
  stream.getTracks().forEach((t) => t.stop())
  const buf = await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer()
  let bin = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
})
fs.writeFileSync('scripts/_sample.webm', Buffer.from(b64, 'base64'))
console.log('webm 已保存 ' + Buffer.from(b64, 'base64').length + ' 字节')
await browser.close()