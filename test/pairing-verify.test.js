import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { EXTENSION_ID, HOST_NAME } from '../native/helper.mjs'
import {
  PAIRING_VENDORS, ensurePairing, hostManifest, pairingPaths, readRegisteredManifest, registryKey, verifyPairing,
} from '../src/pairing.js'

const root = await mkdtemp(join(tmpdir(), 'dswritesync-pairing-'))

test.after(async () => { await rm(root, { recursive: true, force: true }) })

function fixture(name) {
  const home = join(root, name)
  const paths = pairingPaths({ home, pluginDir: join(root, name, 'plugin', 'native') })
  return { home, paths }
}

async function seedManifest(paths, overrides = {}) {
  const { mkdir } = await import('node:fs/promises')
  await mkdir(dirname(paths.manifest), { recursive: true })
  await writeFile(paths.manifest, JSON.stringify({ ...hostManifest({ helperBat: paths.helperBat }), ...overrides }))
}

function registryOutput(manifestPath) {
  return `\r\n${registryKey('Google\\Chrome')}\r\n    (Default)    REG_SZ    ${manifestPath}\r\n\r\n`
}

test('读回注册表:值里带空格和反斜杠也能取到 manifest 路径', async () => {
  const { paths } = fixture('readback')
  const seen = []
  const value = await readRegisteredManifest('Google\\Chrome', async (cmd, args) => {
    seen.push([cmd, args])
    return registryOutput(paths.manifest)
  })
  assert.equal(value, paths.manifest)
  assert.deepEqual(seen[0], ['reg', ['query', registryKey('Google\\Chrome'), '/ve']])
})

test('读回注册表:键不存在时返回 null 而不是抛错', async () => {
  const value = await readRegisteredManifest('Chromium', async () => { throw new Error('unable to find the specified registry key') })
  assert.equal(value, null)
})

test('读回注册表:控制台按 GBK 输出时中文路径不会变成乱码', async () => {
  const prefix = Buffer.from('\r\nHKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\app.dswritesync.plugin\r\n    (\u9ed8\u8ba4)    REG_SZ    D:\\', 'latin1')
  const gbkChinese = Buffer.from([0xd4, 0xb4, 0xd7, 0xd4, 0x43, 0xc5, 0xcc])
  const suffix = Buffer.from('\\dsh\\manifest.json\r\n\r\n', 'latin1')
  const value = await readRegisteredManifest('Google\\Chrome', async () => Buffer.concat([prefix, gbkChinese, suffix]))
  assert.equal(value, 'D:\\\u6e90\u81eaC\u76d8\\dsh\\manifest.json')
})

test('校验配对:注册表值与 manifest 只差路径分隔符大小写时仍算一致', async () => {
  const { paths } = fixture('verify-case')
  await seedManifest(paths)
  const slashy = paths.manifest.split(String.fromCharCode(92)).join('/').toLowerCase()
  const check = await verifyPairing({ paths, platform: 'win32', read: async () => slashy, exists: async () => true })
  assert.deepEqual(check.browsers, PAIRING_VENDORS)
  assert.equal(check.ok, true)
})

test('校验配对:manifest、helper、注册表读回三者一致才算成功', async () => {
  const { paths } = fixture('verify-ok')
  await seedManifest(paths)
  const check = await verifyPairing({
    paths,
    platform: 'win32',
    read: async vendor => (vendor === 'Google\\Chrome' ? paths.manifest : null),
    exists: async path => path === paths.helperBat,
  })
  assert.equal(check.ok, true)
  assert.equal(check.manifestOk, true)
  assert.equal(check.helperOk, true)
  assert.deepEqual(check.browsers, ['Google\\Chrome'])
  assert.equal(check.broken.length, PAIRING_VENDORS.length - 1)
})

test('校验配对:manifest 指向别的 helper 或扩展 ID 不匹配时判失败', async () => {
  const { paths } = fixture('verify-manifest')
  await seedManifest(paths, { path: 'C:/other/helper.bat' })
  const wrongHelper = await verifyPairing({ paths, platform: 'win32', read: async () => paths.manifest, exists: async () => true })
  assert.equal(wrongHelper.manifestOk, false)
  assert.equal(wrongHelper.ok, false)

  await seedManifest(paths, { allowed_origins: ['chrome-extension://someoneelse/'] })
  const wrongOrigin = await verifyPairing({ paths, platform: 'win32', read: async () => paths.manifest, exists: async () => true })
  assert.equal(wrongOrigin.manifestOk, false)

  await seedManifest(paths)
  const noHelper = await verifyPairing({ paths, platform: 'win32', read: async () => paths.manifest, exists: async () => false })
  assert.equal(noHelper.helperOk, false)
  assert.equal(noHelper.ok, false)
})

test('校验配对:注册表读回指向旧路径不算已配对(记录里的历史信息不作数)', async () => {
  const { paths } = fixture('verify-stale')
  await seedManifest(paths)
  const stale = await verifyPairing({
    paths,
    platform: 'win32',
    read: async () => 'D:/elsewhere/app.dswritesync.plugin.json',
    exists: async () => true,
  })
  assert.deepEqual(stale.browsers, [])
  assert.equal(stale.ok, false)
})

test('校验配对:非 Windows 平台直接判不支持', async () => {
  const { paths } = fixture('verify-darwin')
  const check = await verifyPairing({ paths, platform: 'darwin', read: async () => paths.manifest, exists: async () => true })
  assert.equal(check.supported, false)
  assert.equal(check.ok, false)
})

test('ensurePairing:注册表健在时不重复写注册表,只把读回结果落到记录里', async () => {
  const { home, paths } = fixture('ensure-healthy')
  await seedManifest(paths)
  const runs = []
  const result = await ensurePairing({
    paths,
    home,
    platform: 'win32',
    run: async (cmd, args) => { runs.push([cmd, args]) },
    read: async vendor => (vendor === 'Google\\Chrome' ? paths.manifest : null),
    exists: async () => true,
  })
  assert.deepEqual(runs, [])
  assert.equal(result.paired, true)
  assert.deepEqual(result.browsers, ['Google\\Chrome'])

  const record = JSON.parse(await readFile(paths.record, 'utf8'))
  assert.equal(record.hostName, HOST_NAME)
  assert.equal(record.extensionId, EXTENSION_ID)
  assert.equal(record.vendors['Google\\Chrome'], true)
  assert.equal(record.vendors.Chromium, false)
  assert.ok(record.verifiedAt)
})

test('ensurePairing:注册表被清掉时重新注册,并如实报告读回结果', async () => {
  const { home, paths } = fixture('ensure-repair')
  await seedManifest(paths)
  const runs = []
  let registered = false
  const result = await ensurePairing({
    paths,
    home,
    platform: 'win32',
    run: async (cmd, args) => { runs.push([cmd, args]); registered = true },
    read: async vendor => (registered && vendor === 'Chromium' ? paths.manifest : null),
    exists: async () => true,
  })
  assert.equal(runs.length, PAIRING_VENDORS.length)
  assert.equal(result.paired, true)
  assert.deepEqual(result.browsers, ['Chromium'])
})

test('ensurePairing:注册彻底失败时 paired 为 false,记录里没有一家浏览器可用', async () => {
  const { home, paths } = fixture('ensure-broken')
  await seedManifest(paths)
  const result = await ensurePairing({
    paths,
    home,
    platform: 'win32',
    run: async () => { throw new Error('access denied') },
    read: async () => { throw new Error('unable to find the specified registry key') },
    exists: async () => true,
  })
  assert.equal(result.paired, false)
  assert.deepEqual(result.browsers, [])
  const record = JSON.parse(await readFile(paths.record, 'utf8'))
  assert.equal(record.vendors[PAIRING_VENDORS[0]], false)
  assert.equal(record.supported, true)
})
