const { readFile } = await import('node:fs/promises')
const { waitForGuiReady } = await import(new URL('../gui/readiness.mjs', import.meta.url))

const local = await readFile(new URL('local.json', import.meta.url), 'utf8').then(text => JSON.parse(text)).catch(() => ({}))
const guiUrl = process.env.DSH_GUI_URL || local.guiUrl
if (!guiUrl || !local.taskSpaceId) throw new Error('GUI_CONFIG_REQUIRED：请在 local.json 指定 guiUrl 与当前目标的 taskSpaceId；不会创建服务器、profile 或新空间。')
const DESK_TAB = '图文创作台'

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const assert = (name, ok, detail) => {
  check(name, ok, detail)
  if (!ok) throw new Error(`断言失败：${name}${detail ? `（${detail}）` : ''}`)
}

const entry = (await listTaskSpaces()).find(space => space.id === local.taskSpaceId)
if (!entry || entry.ownership !== 'agent') throw new Error('GUI_USER_CONTROL_REQUIRED：当前空间不由自动化控制；请先由用户确认接回同一空间。')
const task = await taskSpace(local.taskSpaceId)
const page = task.page('p1')

let failed = false
try {
  if (await page.url() !== guiUrl) await page.goto(guiUrl, { timeout: 60000 })
  await waitForGuiReady(page)
  await page.click('[data-sidebar-right-expand]')
  await page.click(`text="${DESK_TAB}"`)
  await page.waitForSelector('.md-root', { state: 'visible', timeout: 30000 })

  await page.waitForSelector('.md-tile', { state: 'visible', timeout: 60000 })
  const cards = await page.evaluate(() => document.querySelectorAll('.md-tile').length)
  assert('灵感墙渲染种子卡片', cards >= 1, `${cards} 张`)

  await page.click('.md-tile >> nth=0')
  await page.waitForSelector('.md-dialog .md-capture-form', { state: 'visible', timeout: 15000 })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.md-dialog'), undefined, { timeout: 15000 })
  assert('点卡片进入编辑弹层，Esc 关闭', true)

  await page.click('.md-dockbar-tags')
  await page.waitForSelector('.md-tagpanel', { state: 'visible', timeout: 15000 })
  await page.waitForTimeout(400)
  await page.evaluate(() => document.querySelectorAll('.md-tagrow')[1]?.querySelector('.md-tagrow-main')?.click())
  await page.waitForFunction(() => !document.querySelector('.md-tagpanel'), undefined, { timeout: 15000 })

  await page.click('.md-dockbar-tags')
  await page.waitForSelector('.md-tagrow.is-on', { state: 'visible', timeout: 15000 })
  await page.waitForTimeout(400)
  const paint = await page.evaluate(() => {
    const row = document.querySelector('.md-tagrow.is-on')
    const main = row?.querySelector('.md-tagrow-main')
    const list = document.querySelector('.md-tagpanel-list')
    return {
      rowBg: row ? getComputedStyle(row).backgroundColor : '',
      mainBg: main ? getComputedStyle(main).backgroundColor : '',
      rowWidth: row ? Math.round(row.getBoundingClientRect().width) : 0,
      listWidth: list ? Math.round(list.getBoundingClientRect().width) : -1,
      checks: row ? row.querySelectorAll('svg.lucide-check').length : -1,
    }
  })
  assert('标签底色落在整行', paint.rowBg !== 'rgba(0, 0, 0, 0)' && Math.abs(paint.rowWidth - paint.listWidth) < 2, JSON.stringify(paint))
  assert('标签按钮自身透明', paint.mainBg === 'rgba(0, 0, 0, 0)')
  assert('标签选中无勾号', paint.checks === 0)
  await page.evaluate(() => document.querySelectorAll('.md-tagrow')[0]?.querySelector('.md-tagrow-main')?.click())

  await page.hover('.md-wall-sort')
  await page.waitForTimeout(700)
  const shown = await page.evaluate(() => [...document.querySelectorAll('.md-tooltip')].filter(node => !node.hidden).length)
  assert('提示框悬浮出现', shown === 1, `${shown}`)
  await page.mouse.move(4, 4)
  await page.waitForTimeout(400)
  const hidden = await page.evaluate(() => [...document.querySelectorAll('.md-tooltip')].filter(node => !node.hidden).length)
  assert('提示框移出收起', hidden === 0, `${hidden}`)

  await page.click('.md-wall-sort')
  await page.keyboard.press('Escape')
  await page.hover('.md-wall-sort')
  await page.waitForTimeout(700)
  await page.mouse.move(4, 4)
  await page.waitForTimeout(400)
  const pinned = await page.evaluate(() => [...document.querySelectorAll('.md-tooltip')].filter(node => !node.hidden).length)
  assert('点击过也不留', pinned === 0, `${pinned}`)
} catch (error) {
  failed = true
  console.log(String(error?.stack ?? error))
} finally {
  if (failed) {
    console.log('测试已停止，未 finish 空间、关闭标签或变更用户控制权。')
  } else {
    console.log('沿用的空间保持打开，交由调用方结束本轮。')
  }
}

console.log(results.length ? `${results.filter(row => row.ok).length}/${results.length} 通过` : '未执行工作台断言')
if (failed) process.exit(1)
