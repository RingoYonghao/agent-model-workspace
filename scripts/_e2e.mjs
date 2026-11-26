import { chromium } from 'playwright-core'
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
})
const ctx = await browser.newContext({ viewport: { width: 400, height: 820 }, permissions: ['microphone'] })
const page = await ctx.newPage()
await page.goto('http://localhost:3100/h5/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForTimeout(7000)
await page.locator('.tab-row .tab-item').first().click()
await page.waitForTimeout(1500)
await page.getByText('语音', { exact: true }).first().click()
await page.waitForTimeout(800)
await page.locator('.voice-entry').click()
await page.waitForTimeout(900)
await page.locator('.mask .btn.solid').click()
await page.waitForTimeout(3000)
await page.locator('.mask .btn.solid').click()
console.log('已提交录音，等待多套降级…')
for (let i = 0; i < 16; i++) {
  await page.waitForTimeout(3000)
  const title = (await page.locator('.mask .title').textContent().catch(() => '')) || ''
  const res = (await page.locator('.mask .result-main').textContent().catch(() => '')) || ''
  console.log('[' + (i + 1) * 3 + 's] 标题=' + title.trim() + (res ? ' 结果=' + res.trim().slice(0, 80) : ''))
  if (title.includes('识别') || title.includes('失败') || title.includes('已识别')) break
}
await browser.close()