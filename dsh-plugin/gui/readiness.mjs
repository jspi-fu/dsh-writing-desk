export function classifyGuiState(state) {
  if (state.headings.some(heading => /^(连接到此 Host|Connect to this Host)$/i.test(heading))) return { kind: 'auth-required' }
  const dialog = state.dialogs.at(-1)
  if (dialog) {
    const ordinary = /欢迎|介绍|引导|可选|预览版说明|版本说明|更新说明|发布说明|release notes|what'?s new|welcome|introduction|intro\b|optional/i.test(`${dialog.title} ${dialog.text}`)
    const unsafe = /权限|授权|允许|配对|登录|令牌|删除|清空|移除|permission|authoriz|allow|pair|sign.?in|log.?in|token|delet|clear|remov/i.test(`${dialog.title} ${dialog.text} ${dialog.buttons.map(button => button.name).join(' ')}`)
    const dismiss = dialog.buttons.find(button => !button.disabled && /^(取消|关闭|稍后|稍后再说|跳过|cancel|close|later|not now|skip)$/i.test(button.name))
    const proceed = dialog.buttons.find(button => !button.disabled && /^(继续|知道了|continue|got it)$/i.test(button.name))
    const releaseNote = /预览版说明|版本说明|更新说明|发布说明|release notes|what'?s new/i.test(dialog.title)
    const choice = dismiss ?? (releaseNote ? proceed : undefined)
    if (ordinary && !unsafe && !dialog.hasForm && dialog.role !== 'alertdialog' && choice) return { kind: 'dismiss', selector: choice.selector }
    const pending = dialog.buttons.find(button => button.disabled && (releaseNote
      ? /^(继续|知道了|continue|got it)$/i.test(button.name)
      : /^(取消|关闭|稍后|稍后再说|跳过|cancel|close|later|not now|skip)$/i.test(button.name)))
    if (ordinary && !unsafe && !dialog.hasForm && dialog.role !== 'alertdialog' && pending) return { kind: 'loading' }
    return { kind: 'blocked' }
  }
  if (state.sidebarReady) return { kind: 'ready' }
  return { kind: 'loading' }
}

export function observeGuiState({ changedFrom } = {}) {
  const visible = node => {
    const style = getComputedStyle(node)
    const rect = node.getBoundingClientRect()
    return !node.closest('[hidden], [aria-hidden="true"]') && style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
  }
  const text = node => (node?.innerText ?? node?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const headings = [...document.querySelectorAll('h1, h2, h3, [role="heading"]')].filter(visible).map(text)
  const authRequired = headings.some(heading => /^(连接到此 Host|Connect to this Host)$/i.test(heading))
  const dialogSelector = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
  const dialogs = authRequired ? [] : [...document.querySelectorAll(dialogSelector)].filter(visible).map(node => {
    const labelledBy = node.getAttribute('aria-labelledby')?.split(/\s+/).map(id => text(document.getElementById(id))).join(' ')
    const selector = element => {
      const parts = []
      for (let current = element; current && current !== document.documentElement; current = current.parentElement) {
        parts.unshift(`${current.localName}:nth-child(${[...current.parentElement.children].indexOf(current) + 1})`)
      }
      return `html > ${parts.join(' > ')}`
    }
    return {
      title: labelledBy || node.getAttribute('aria-label') || text(node.querySelector('h1, h2, h3, [role="heading"]')),
      text: text(node),
      role: node.getAttribute('role') || 'dialog',
      hasForm: Boolean(node.querySelector('form, input:not([type="hidden"]), textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="checkbox"], [role="switch"]')),
      buttons: [...node.querySelectorAll('button, [role="button"]')].filter(visible).map(button => ({
        name: button.getAttribute('aria-label') || text(button),
        disabled: button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true',
        selector: selector(button),
      })),
    }
  })
  const sidebarReady = !authRequired && [...document.querySelectorAll('[data-sidebar-right-expand]')].some(node => visible(node) && !node.closest('[inert]') && !node.matches(':disabled'))
  const state = { headings, sidebarReady, dialogs }
  return changedFrom === undefined ? state : JSON.stringify(state) !== changedFrom
}

export async function waitForGuiReady(page, { timeout = 60_000 } = {}) {
  const deadline = Date.now() + timeout
  let dismissals = 0
  for (;;) {
    const state = await page.evaluate(observeGuiState)
    const next = classifyGuiState(state)
    if (next.kind === 'ready') return
    if (next.kind === 'auth-required') {
      throw Object.assign(new Error('GUI_AUTH_REQUIRED：此 Host 需要登录。请复用已登录的浏览器，或手动允许访问桌面 DSH 以直接测试；桌面窗口不显示“远程连接”设置。自动化不会读取令牌、申请配对或继续登录。'), { code: 'GUI_AUTH_REQUIRED' })
    }
    if (next.kind === 'blocked') throw Object.assign(new Error('GUI_BLOCKED_DIALOG：存在无法安全关闭的弹窗，请人工处理；未点击继续或发送 Escape。'), { code: 'GUI_BLOCKED_DIALOG' })
    if (next.kind === 'dismiss') {
      if (++dismissals > 5) throw Object.assign(new Error('GUI_BLOCKED_DIALOG：引导弹窗反复出现，已停止自动关闭。'), { code: 'GUI_BLOCKED_DIALOG' })
      await page.click(next.selector, { timeout: Math.max(1, deadline - Date.now()) })
    }
    const remaining = deadline - Date.now()
    try {
      if (remaining <= 0) throw new Error('deadline exceeded')
      await page.waitForFunction(observeGuiState, { changedFrom: JSON.stringify(state) }, { timeout: remaining })
    } catch (cause) {
      throw Object.assign(new Error('GUI_NOT_READY：等待可观测的就绪状态变化超时，未重复点击。', { cause }), { code: 'GUI_NOT_READY' })
    }
  }
}
