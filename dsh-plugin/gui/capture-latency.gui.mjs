import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { launchBrowser, missingPrerequisite, openDesk, startDshGui } from './harness.mjs'

const BUDGET_MS = 1_000
const INGEST_MS = 5_000
const skip = missingPrerequisite()
let instance
let browser
let page
let bridge

async function waitFor(check, timeoutMs, intervalMs = 40) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
  return false
}

before(async () => {
  if (skip) return
  instance = await startDshGui()
  if (!instance.home) return
  bridge = join(instance.home, 'writing-desk', 'bridge')
  browser = await launchBrowser()
  page = await openDesk(browser, instance.url)
})

after(async () => {
  await browser?.close()
  await instance?.stop()
})

test('浏览器收录的内容一秒内出现在灵感墙上', { skip, timeout: 240_000 }, async t => {
  if (!bridge) return t.skip('需要自己启动实例才能定位投递箱（DSH_GUI_URL 模式不适用）')
  await mkdir(join(bridge, 'inbox'), { recursive: true })

  const title = `延迟验收 ${Date.now().toString(36)}`
  const operationId = randomUUID()
  const started = performance.now()
  await writeFile(join(bridge, 'inbox', `import-${operationId}.json`), JSON.stringify({
    operationId,
    url: `https://example.com/latency/${operationId}`,
    title,
    body: '这行正文用来确认卡片真的来自这次收录。',
    siteName: 'example.com',
    tags: ['延迟验收'],
    captureMethod: 'page',
  }))

  const receipt = join(bridge, 'receipts', `import-${operationId}.json`)
  let ingested = null
  await waitFor(async () => {
    if (!existsSync(receipt)) return false
    ingested = JSON.parse(await readFile(receipt, 'utf8'))
    return true
  }, INGEST_MS)
  assert.ok(ingested?.ok === true, `投递箱 ${INGEST_MS}ms 内没有被消化成灵感（回执：${JSON.stringify(ingested)}）`)

  const shown = await page.waitForFunction(
    needle => document.body.innerText.includes(needle),
    title,
    { timeout: INGEST_MS, polling: 40 },
  ).then(() => true, () => false)
  const elapsed = Math.round(performance.now() - started)
  await page.screenshot({ path: join(process.env.TEMP ?? '.', 'dsh-capture-latency.png') })
  assert.ok(shown, `已经消化成灵感（回执 ok），但墙面 ${INGEST_MS}ms 内没有渲染出这张卡（用时 ${elapsed}ms，截图 dsh-capture-latency.png）`)
  assert.ok(elapsed <= BUDGET_MS, `收录到上墙用了 ${elapsed}ms，预算 ${BUDGET_MS}ms`)
})