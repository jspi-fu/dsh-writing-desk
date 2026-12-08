import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBridgeMonitor } from '../client/bridge-monitor.js'

const drain = async () => { for (let n = 0; n < 12; n++) await Promise.resolve() }
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function target(extra = {}) {
  const listeners = new Map()
  return { ...extra,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    emit(type) { for (const fn of listeners.get(type) ?? []) fn() },
    count() { return [...listeners.values()].reduce((sum, rows) => sum + rows.size, 0) },
  }
}
function harness(fetchStatus = async () => ({ connected: true }), reducedMotion = false) {
  let time = 0, sequence = 0
  const timers = new Map(), changes = [], feeds = [], requests = []
  const ownerDocument = target({ visibilityState: 'visible' }), ownerWindow = target()
  const monitor = createBridgeMonitor({
    fetchStatus: signal => { requests.push(signal); return fetchStatus(signal) },
    subscribeStatus: callbacks => {
      const feed = { ...callbacks, stopped: false }
      feeds.push(feed)
      return () => { feed.stopped = true }
    },
    onChange: state => changes.push({ ...state }),
    ownerDocument, ownerWindow, reducedMotion: () => reducedMotion, now: () => time,
    setTimer: (fn, delay) => { const id = ++sequence; timers.set(id, { fn, at: time + delay }); return id },
    clearTimer: id => timers.delete(id),
  })
  return { monitor, changes, feeds, requests, ownerDocument, ownerWindow, timers,
    get state() { return changes.at(-1) },
    async advance(amount) {
      const end = time + amount
      for (;;) {
        const next = [...timers.entries()].filter(([, row]) => row.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        time = next[1].at; timers.delete(next[0]); next[1].fn(); await drain()
      }
      time = end; await drain()
    },
  }
}

test('设置订阅首个快照和变化，长时间空闲不轮询GET', async () => {
  const h = harness()
  h.monitor.start(); await drain()
  assert.equal(h.feeds.length, 1)
  h.feeds[0].onStatus({ connected: true })
  assert.equal(h.state.bridge.connected, true)
  await h.advance(120000)
  assert.equal(h.requests.length, 0)
  assert.equal(h.feeds.length, 1)
  h.feeds[0].onStatus({ connected: false })
  assert.equal(h.state.bridge.connected, false)
  h.monitor.stop()
  assert.equal(h.feeds[0].stopped, true)
})

test('断流立即未知，退避重连恢复，不复用旧在线与旧订阅回调', async () => {
  const h = harness()
  h.monitor.start(); h.feeds[0].onStatus({ connected: true })
  h.feeds[0].onError(new Error('closed'))
  assert.equal(h.state.bridge, null)
  assert.equal(h.state.error, true)
  assert.equal(h.feeds[0].stopped, true)
  await h.advance(999); assert.equal(h.feeds.length, 1)
  await h.advance(1); assert.equal(h.feeds.length, 2)
  h.feeds[1].onError(new Error('offline'))
  await h.advance(1999); assert.equal(h.feeds.length, 2)
  await h.advance(1); assert.equal(h.feeds.length, 3)
  h.feeds[2].onStatus({ connected: false })
  h.feeds[0].onStatus({ connected: true })
  assert.equal(h.state.bridge.connected, false)
  assert.equal(h.state.error, false)
  assert.equal(h.requests.length, 0)
  h.monitor.stop(); assert.equal(h.timers.size, 0)
})

test('手动刷新即时忙碌、响应即时显示、650ms至少一圈且防重复', async () => {
  const pending = deferred()
  const h = harness(() => pending.promise)
  h.monitor.start(); h.feeds[0].onStatus({ connected: true })
  h.monitor.refresh(); h.monitor.refresh(); await drain()
  assert.equal(h.requests.length, 1)
  assert.equal(h.state.refreshing, true)
  pending.resolve({ connected: false }); await drain()
  assert.equal(h.state.bridge.connected, false)
  assert.equal(h.state.refreshing, true)
  await h.advance(649); assert.equal(h.state.refreshing, true)
  await h.advance(1); assert.equal(h.state.refreshing, false)
  await h.advance(10000); assert.equal(h.requests.length, 1)
  h.monitor.stop()
})

test('刷新期间即使推送断流，重复点击也不强制重复建连接', async () => {
  const pending = deferred()
  const h = harness(() => pending.promise)
  h.monitor.start(); h.feeds[0].onStatus({ connected: true })
  h.monitor.refresh(); await drain()
  h.feeds[0].onError(new Error('closed'))
  h.monitor.refresh(); h.monitor.refresh()
  assert.equal(h.feeds.length, 1)
  assert.equal(h.requests.length, 1)
  pending.resolve({ connected: true }); await drain()
  assert.equal(h.state.bridge, null)
  assert.equal(h.state.error, true)
  h.monitor.stop()
})

test('慢请求继续忙碌，超时显示未知并终止请求', async () => {
  const h = harness(() => new Promise(() => {}))
  h.monitor.start(); h.feeds[0].onStatus({ connected: true }); h.monitor.refresh(); await drain()
  await h.advance(700); assert.equal(h.state.refreshing, true)
  await h.advance(2300)
  assert.equal(h.requests[0].aborted, true)
  assert.equal(h.state.bridge, null)
  assert.equal(h.state.error, true)
  assert.equal(h.state.refreshing, false)
  h.monitor.stop()
})

test('推送晚于刷新开始时，旧GET结果及错误不覆盖较新状态', async () => {
  const first = deferred(), second = deferred()
  let calls = 0
  const h = harness(() => (++calls === 1 ? first : second).promise)
  h.monitor.start(); h.feeds[0].onStatus({ connected: false })
  h.monitor.refresh(); await drain()
  h.feeds[0].onStatus({ connected: true })
  first.resolve({ connected: false }); await drain()
  assert.equal(h.state.bridge.connected, true)
  await h.advance(650)
  h.monitor.refresh(); await drain()
  h.feeds[0].onStatus({ connected: false })
  second.reject(new Error('old request')); await drain()
  assert.equal(h.state.bridge.connected, false)
  assert.equal(h.state.error, false)
  h.monitor.stop()
})

test('隐藏终止流与请求，恢复立即校准，旧响应无效且关闭彻底清理', async () => {
  const stale = deferred(); let calls = 0
  const h = harness(() => (++calls === 1 ? stale.promise : Promise.resolve({ connected: false })))
  h.monitor.start(); h.feeds[0].onStatus({ connected: true })
  h.monitor.refresh(); await drain()
  h.ownerDocument.visibilityState = 'hidden'; h.ownerDocument.emit('visibilitychange')
  assert.equal(h.requests[0].aborted, true)
  assert.equal(h.feeds[0].stopped, true)
  await h.advance(8000); assert.equal(calls, 1); assert.equal(h.feeds.length, 1)
  h.ownerDocument.visibilityState = 'visible'; h.ownerDocument.emit('visibilitychange'); await drain()
  assert.equal(calls, 2); assert.equal(h.feeds.length, 2)
  assert.equal(h.state.bridge.connected, false)
  stale.resolve({ connected: true }); h.feeds[0].onStatus({ connected: true }); await drain()
  assert.equal(h.state.bridge.connected, false)
  const count = h.changes.length
  h.monitor.stop(); h.feeds[1].onError(new Error('late')); await h.advance(10000)
  assert.equal(h.changes.length, count)
  assert.equal(h.timers.size, 0)
  assert.equal(h.ownerDocument.count() + h.ownerWindow.count(), 0)
})

test('焦点与pageshow恢复重新订阅，减少动态模式不等待旋转', async () => {
  const h = harness(async () => { throw new Error('offline') }, true)
  h.monitor.start(); h.feeds[0].onStatus({ connected: true })
  h.ownerWindow.emit('focus'); await drain()
  assert.equal(h.feeds[0].stopped, true); assert.equal(h.feeds.length, 2)
  h.feeds[1].onStatus({ connected: true })
  h.monitor.refresh(); await drain()
  assert.equal(h.state.error, true); assert.equal(h.state.refreshing, false)
  h.ownerWindow.emit('pageshow'); await drain()
  assert.equal(h.feeds[1].stopped, true); assert.equal(h.feeds.length, 3)
  h.monitor.stop(); assert.equal(h.timers.size, 0)
})

test('无效推送按未知处理，关闭后不重连，隐藏启动不建连接', async () => {
  const h = harness()
  h.ownerDocument.visibilityState = 'hidden'; h.monitor.start()
  assert.equal(h.feeds.length, 0)
  h.ownerDocument.visibilityState = 'visible'; h.ownerDocument.emit('visibilitychange'); await drain()
  h.feeds[0].onStatus({ connected: 'yes' })
  assert.equal(h.state.bridge, null); assert.equal(h.state.error, true)
  h.monitor.stop(); await h.advance(20000)
  assert.equal(h.feeds.length, 1)
  assert.equal(h.timers.size, 0)
})
