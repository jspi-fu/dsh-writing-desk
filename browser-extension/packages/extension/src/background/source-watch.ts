export interface SourceTab {
  id?: number
  url?: string
  active?: boolean
}

export interface SourceChange {
  tabId: number
  url: string
}

interface ListenerEvent<Args extends unknown[]> {
  addListener(listener: (...args: Args) => void): void
}

export interface SourceWatcher {
  tabs: {
    onActivated: ListenerEvent<[{ tabId: number; windowId: number }]>
    onUpdated: ListenerEvent<[number, { url?: string }, SourceTab]>
    get(tabId: number): Promise<SourceTab | null>
    queryActive(windowId: number): Promise<SourceTab[]>
  }
  windows: {
    onFocusChanged: ListenerEvent<[number]>
  }
  webNavigation: {
    onHistoryStateUpdated: ListenerEvent<[{ tabId: number; frameId: number; url: string }]>
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export function watchActiveSource(watcher: SourceWatcher, broadcast: (change: SourceChange) => void): void {
  const report = (tab: SourceTab | null | undefined): void => {
    if (typeof tab?.id !== 'number') return
    broadcast({ tabId: tab.id, url: tab.url ?? '' })
  }

  watcher.tabs.onActivated.addListener(async info => {
    report(await watcher.tabs.get(info.tabId))
  })

  watcher.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (!changeInfo.url || !tab.active) return
    report(tab)
  })

  watcher.windows.onFocusChanged.addListener(async windowId => {
    if (windowId < 0) return
    const [tab] = await watcher.tabs.queryActive(windowId)
    report(tab)
  })

  watcher.webNavigation.onHistoryStateUpdated.addListener(async details => {
    if (details.frameId !== 0 || !isHttpUrl(details.url)) return
    const tab = await watcher.tabs.get(details.tabId)
    if (!tab?.active) return
    report({ id: details.tabId, url: details.url })
  })
}