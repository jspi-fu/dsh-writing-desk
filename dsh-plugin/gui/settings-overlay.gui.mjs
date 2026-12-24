import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { launchBrowser, missingPrerequisite, openDesk, startDshGui } from './harness.mjs'

const skip = missingPrerequisite({ readOnly: true })
const shot = process.env.DSH_GUI_SHOT ?? join(tmpdir(), 'dsh-settings-overlay.png')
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

test('设置里点清空示例数据，确认框压在最上层且可点', { skip, timeout: 240_000 }, async () => {
  const gear = page.locator('.md-topbar button.md-icon-btn').last()
  assert.ok((await gear.count()) >= 1, '顶栏要有设置齿轮')
  await gear.click()

  const clear = page.locator('.md-data-actions button.is-danger').first()
  await clear.waitFor({ state: 'visible', timeout: 15_000 })
  await clear.click()

  const confirm = page.locator('.md-dialog').filter({ hasNot: page.locator('.md-data-actions') })
  const action = confirm.locator('.md-form-foot button').last()
  await action.waitFor({ state: 'attached', timeout: 15_000 })

  const box = await action.boundingBox()
  await page.screenshot({ path: shot })
  assert.ok(box, `确认框的确认按钮没有布局盒；截图：${shot}`)
  assert.equal(await page.locator('.md-dialog').count(), 2, '设置仍要开着，确认框与它并存')

  const topmost = await confirm.evaluate((node, point) => {
    const element = document.elementFromPoint(point.x, point.y)
    return element && node.contains(element)
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })

  assert.ok(topmost, `确认框被压在下面，按不到；截图：${shot}`)
})
