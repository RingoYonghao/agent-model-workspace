import { chromium } from "playwright-core"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const docsDir = resolve(scriptDir, "..", "docs")
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" })
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
await page.goto(`file:///${resolve(docsDir, "liuyao-design.html").replaceAll("\\", "/")}`, { waitUntil: "load", timeout: 30000 })
await page.waitForTimeout(1200)
const n = await page.evaluate(() => document.querySelectorAll(".phone").length)
console.log("手机屏数量:", n)
await page.screenshot({ path: resolve(docsDir, "liuyao-design.png"), fullPage: true })
await browser.close()
