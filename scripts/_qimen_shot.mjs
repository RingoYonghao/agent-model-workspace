import { chromium } from "playwright-core"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const docsDir = resolve(scriptDir, "..", "docs")
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" })
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
await page.goto(`file:///${resolve(docsDir, "qimen-design.html").replaceAll("\\", "/")}`, { waitUntil: "load", timeout: 30000 })
await page.waitForTimeout(1200)
const n = await page.evaluate(() => document.querySelectorAll(".phone").length)
console.log("手机屏数量:", n)
const bad = await page.evaluate(() => {
  const phones = [...document.querySelectorAll(".phone")]
  return phones.map((p, i) => {
    const b = p.getBoundingClientRect()
    const inner = p.querySelector(".body")
    return { i, w: Math.round(b.width), h: Math.round(b.height), scrollable: inner ? inner.scrollHeight > inner.clientHeight : false }
  })
})
console.log("phone 尺寸/溢出:", JSON.stringify(bad))
await page.screenshot({ path: resolve(docsDir, "qimen-design.png"), fullPage: true })
await browser.close()
