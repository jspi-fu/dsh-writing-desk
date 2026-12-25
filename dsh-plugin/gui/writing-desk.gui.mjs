import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { launchBrowser, missingPrerequisite, openDesk, startDshGui } from './harness.mjs'

const skip = missingPrerequisite()
let instance
let browser
let page

const guiTest = (name, fn) => test(name, { skip, timeout: 180_000 }, fn)
const visibleTooltips = () => page.locator('.md-tooltip').evaluateAll(nodes => nodes.filter(node => !node.hidden).length)

before(async () => {
  if (skip) return
  instance = await startDshGui()
  browser = await launchBrowser()
  page = await openDesk(browser, instance.url)
})

after(async () => {
  await browser?.close()
  await instance?.stop()
})

guiTest('灵感墙渲染种子卡片', async () => {
  await page.waitForSelector('.md-tile', { timeout: 60_000 })
  assert.ok(await page.locator('.md-tile').count() >= 1)
})

guiTest('点卡片进入编辑弹层，Esc 关闭', async () => {
  await page.locator('.md-tile').first().click()
  await page.waitForSelector('.md-dialog .md-capture-form', { timeout: 15_000 })
  await page.keyboard.press('Escape')
  await page.waitForSelector('.md-dialog', { state: 'detached', timeout: 15_000 })
})

guiTest('标签输入与标题输入的左留白一致', async () => {
  await page.locator('.md-round.is-primary').click()
  await page.waitForSelector('.md-dialog .md-capture-form', { timeout: 15_000 })
  const padding = await page.evaluate(() => {
    const title = document.querySelector('#md-item-title')
    const chips = document.querySelector('.md-tags-field .md-tagchips')
    const tag = chips.querySelector('input')
    const left = element => parseFloat(getComputedStyle(element).paddingLeft)
    return { title: left(title), tag: left(chips) + left(tag), border: getComputedStyle(tag).borderLeftWidth }
  })
  assert.equal(padding.tag, padding.title, '标签占位文字的左留白应与标题一致')
  assert.equal(padding.border, '0px', '标签输入不应再套一层内边框')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.md-dialog', { state: 'detached', timeout: 15_000 })
})

guiTest('标签选中整行铺灰，且没有勾号', async () => {
  await page.locator('.md-dockbar-tags').click()
  await page.waitForSelector('.md-tagpanel', { timeout: 15_000 })
  await page.waitForTimeout(400)
  await page.locator('.md-tagrow').nth(1).locator('.md-tagrow-main').click()
  await page.waitForSelector('.md-tagpanel', { state: 'detached', timeout: 15_000 })

  await page.locator('.md-dockbar-tags').click()
  await page.waitForSelector('.md-tagrow.is-on', { timeout: 15_000 })
  await page.waitForTimeout(400)
  const selected = page.locator('.md-tagrow.is-on').first()
  const rowBox = await selected.boundingBox()
  const listBox = await page.locator('.md-tagpanel-list').boundingBox()
  const paint = await selected.evaluate(node => ({
    row: getComputedStyle(node).backgroundColor,
    main: getComputedStyle(node.querySelector('.md-tagrow-main')).backgroundColor,
  }))
  assert.notEqual(paint.row, 'rgba(0, 0, 0, 0)', '选中行要有底色')
  assert.equal(paint.main, 'rgba(0, 0, 0, 0)', '底色不能只落在文字按钮上')
  assert.ok(Math.abs(rowBox.width - listBox.width) < 2, '底色要铺满整行')
  assert.equal(await selected.locator('svg.lucide-check').count(), 0, '选中态不用勾号')

  await page.locator('.md-tagrow').first().locator('.md-tagrow-main').click()
})

guiTest('提示框悬浮出现，移出收起，点击过也不留', async () => {
  const trigger = page.locator('.md-wall-sort')
  await trigger.hover()
  await page.waitForTimeout(700)
  assert.equal(await visibleTooltips(), 1, '悬浮应出现提示')

  await page.mouse.move(4, 4)
  await page.waitForTimeout(400)
  assert.equal(await visibleTooltips(), 0, '移出应收起提示')

  await trigger.click()
  await page.keyboard.press('Escape')
  await trigger.hover()
  await page.waitForTimeout(700)
  await page.mouse.move(4, 4)
  await page.waitForTimeout(400)
  assert.equal(await visibleTooltips(), 0, '点击带来的焦点不应把提示钉住')
})

guiTest('轨栏“成稿”加号不被吸顶顶栏裁切', async () => {
  await page.locator('.md-rail-plus').first().hover()
  await page.waitForTimeout(200)
  const rects = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
    return {
      plus: box('.md-rail-plus'),
      head: box('.md-wallhead'),
      scroll: box('.md-railscroll'),
    }
  })
  assert.ok(rects.plus.top >= rects.head.bottom, '加号按钮顶部不应被顶栏遮挡')
  assert.ok(rects.plus.top >= rects.scroll.top, '加号按钮顶部不应被横滑容器裁切')
  await page.mouse.move(4, 4)
})

guiTest('风格页只有一个文风列表，平台绑定管理与横滑选择器可用', async () => {
  await page.getByText('风格', { exact: true }).filter({ visible: true }).first().click()
  await page.waitForSelector('.md-style-card', { timeout: 30_000 })
  assert.equal(await page.getByText('新建文风', { exact: true }).count(), 0, '不应再有新建文风按钮')
  assert.equal(await page.getByText('平台文风', { exact: true }).count(), 0, '不应再分平台文风')
  assert.equal(await page.locator('.md-style-section').count(), 1, '文风只留一个列表')

  await page.getByText('平台绑定管理', { exact: true }).click()
  await page.waitForSelector('.md-binding-dialog', { timeout: 15_000 })
  assert.ok(await page.locator('.md-binding-row').count() >= 6, '绑定管理按文风分行')
  assert.equal(await page.locator('.md-binding-unbound').count(), 1, '未绑定平台留在底部托盘')
  assert.equal(await page.locator('.md-binding-search input').count(), 1, '绑定管理提供搜索框')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.md-binding-dialog', { state: 'detached', timeout: 15_000 })

  await page.locator('.md-style-card').first().click()
  await page.waitForSelector('.md-source-dialog', { timeout: 15_000 })
  assert.ok(await page.locator('.md-platform-picker .md-platform-option').count() >= 21, '平台选择器列出全部内置平台')
  assert.ok(await page.locator('.md-picker-arrow').count() >= 6, '图标、颜色与平台选择器都有左右箭头')
  const arrows = await page.evaluate(() => {
    const style = selector => {
      const computed = getComputedStyle(document.querySelector(selector))
      return {
        width: computed.width,
        height: computed.height,
        borderRadius: computed.borderRadius,
        backgroundColor: computed.backgroundColor,
        boxShadow: computed.boxShadow,
        color: computed.color,
      }
    }
    return {
      icon: style('.md-icon-picker .md-picker-arrow'),
      platform: style('.md-platform-picker .md-picker-arrow'),
    }
  })
  assert.deepEqual(arrows.icon, arrows.platform, '图标与绑定平台的左右箭头样式一致')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.md-source-dialog', { state: 'detached', timeout: 15_000 })
})

guiTest('平台绑定管理支持把网站图标拖到另一张文风', async () => {
  await page.getByText('风格', { exact: true }).filter({ visible: true }).first().click()
  await page.waitForSelector('.md-style-card', { timeout: 30_000 })
  await page.getByText('平台绑定管理', { exact: true }).click()
  await page.waitForSelector('.md-binding-dialog')
  const source = page.locator('.md-binding-row').first().locator('.md-binding-icon').first()
  await source.dragTo(page.locator('.md-binding-row').nth(1))
  await page.waitForTimeout(800)
  const platforms = await page.evaluate(async () => {
    const data = await (await fetch('/writing-desk/state')).json()
    return data.state.styles.find(row => row.id === 'preset_rational').platforms
  })
  assert.ok(platforms.includes('weixin'), '拖拽后公众号归到理性论证')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.md-binding-dialog', { state: 'detached', timeout: 15_000 })
})
