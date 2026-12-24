import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { launchBrowser, missingPrerequisite, openDesk, startDshGui } from './harness.mjs'

const skip = missingPrerequisite({ readOnly: true })
const shot = process.env.DSH_GUI_SHOT ?? join(tmpdir(), 'dsh-overlay-portal.png')
let instance
let browser
let page

before(async () => {
  if (skip) return
  instance = await startDshGui({ readOnly: true })
  browser = await launchBrowser()
  page = await openDesk(browser, instance.url)
})

after(async () => {
  await browser?.close()
  await instance?.stop()
})

test('风格页滚动后打开的浮层仍在视口内、不被顶部栏压住', { skip, timeout: 240_000 }, async () => {
  await page.locator('.md-nav button').filter({ hasText: '风格' }).first().click()
  const board = page.locator('.md-board-page').first()
  await board.waitFor({ state: 'visible', timeout: 30_000 })
  await board.evaluate(node => { node.scrollTop = 320 })
  await page.waitForTimeout(200)

  const card = page.locator('.md-style-card').first()
  assert.ok((await card.count()) >= 1, '风格页要有风格卡')
  await card.click()

  const dialog = page.locator('.md-dialog').first()
  await dialog.waitFor({ state: 'visible', timeout: 15_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: shot })

  const panel = await page.locator('.md-root').first().boundingBox()
  const box = await dialog.boundingBox()
  assert.ok(panel && box, `浮层或面板没有布局盒；截图：${shot}`)

  const inside = box.y >= panel.y - 1 && box.y + box.height <= panel.y + panel.height + 1
  assert.ok(inside, `滚动后浮层跑出面板视口：浮层 y=${Math.round(box.y)}..${Math.round(box.y + box.height)}，面板 y=${Math.round(panel.y)}..${Math.round(panel.y + panel.height)}；截图：${shot}`)

  const hitDialog = await dialog.evaluate((node, point) => {
    const element = document.elementFromPoint(point.x, point.y)
    return Boolean(element && node.contains(element))
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  assert.ok(hitDialog, `浮层中心命中的不是自己（被别的层压住）；截图：${shot}`)

  const hitMask = await page.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y)
    return Boolean(element?.closest?.('.md-dialog-mask'))
  }, { x: panel.x + panel.width / 2, y: panel.y + 6 })
  assert.ok(hitMask, '遮罩没有覆盖到面板顶端（被顶部栏压住）')
})
