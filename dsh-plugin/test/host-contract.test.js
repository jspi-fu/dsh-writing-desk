import assert from 'node:assert/strict'
import { test } from 'node:test'
import hostPlugin from '../src/host.js'

function hostRoutes() {
  const routes = [], effects = [], services = new Map()
  let released = false
  const ctx = {
    get: name => {
      assert.notEqual(name, 'connection', 'HTTP 准入由 WebServer 完成')
      return services.get(name)
    },
    provide: (name, value) => services.set(name, value),
    effect: (factory, label) => effects.push({ factory, label }),
    webServer: { register(route) { routes.push(route); return () => { released = true } } },
  }
  hostPlugin.apply(ctx)
  const dispose = effects.find(row => row.label.endsWith('/writing-desk routes')).factory()
  return { routes, services, dispose, released: () => released }
}

test('工作台路由显式要求认证,卸载释放 WebServer 注册', () => {
  const fixture = hostRoutes()
  assert.deepEqual(hostPlugin.inject, ['webServer'])
  assert.equal(fixture.routes.length, 1)
  assert.equal(fixture.routes[0].kind, 'prefix')
  assert.equal(fixture.routes[0].path, '/writing-desk')
  assert.equal(fixture.routes[0].auth, 'required')
  assert.equal(fixture.released(), false)
  fixture.dispose()
  assert.equal(fixture.released(), true)
})

test('工作台拒绝没有 owner principal 的 Peer,在读取或写入数据之前失败', async t => {
  const fixture = hostRoutes()
  t.after(fixture.dispose)
  const desk = fixture.services.get('writingDesk')
  desk.settings.read = async () => { assert.fail('未授权请求不能读取工作台') }
  desk.settings.update = async () => { assert.fail('未授权请求不能修改工作台') }
  desk.store.read = async () => { assert.fail('未授权请求不能读取文件') }
  for (const peer of [undefined, {}, { principal: { kind: 'viewer' } }]) {
    for (const [method, url] of [['GET', '/writing-desk/settings'], ['POST', '/writing-desk/settings'], ['GET', '/writing-desk/files/a.png'], ['GET', '/writing-desk/bridge/events']]) {
      let body
      const res = { setHeader() {}, end(value) { body = JSON.parse(value) } }
      await fixture.routes[0].handler({ method, url, headers: {} }, res, peer)
      assert.equal(res.statusCode, 403)
      assert.ok(body.error)
    }
  }
})

test('工作台使用 WebServer 已准入的 owner Peer,不再重复调用 Connection 认证', async t => {
  const fixture = hostRoutes()
  t.after(fixture.dispose)
  const desk = fixture.services.get('writingDesk')
  desk.settings.read = async () => ({ accountName: 'owner fixture' })
  let body
  const res = { setHeader() {}, end(value) { body = JSON.parse(value) } }
  await fixture.routes[0].handler({ method: 'GET', url: '/writing-desk/settings', headers: {} }, res, { principal: { kind: 'owner' } })
  assert.equal(res.statusCode, 200)
  assert.equal(body.accountName, 'owner fixture')
})
