import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXTENSION_ID, HOST_NAME, writeJsonAtomic } from '../native/helper.mjs'
import { dshHome } from './store.js'

export const PAIRING_VENDORS = [
  'Google\\Chrome',
  'Microsoft\\Edge',
  'Chromium',
  'BraveSoftware\\Brave-Browser',
  'Vivaldi',
  'Opera Software',
  'Quark',
]

export function pairingPaths({ home = dshHome(), pluginDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'native') } = {}) {
  const root = join(home, 'writing-desk', 'bridge')
  return {
    root,
    helperBat: join(pluginDir, 'helper.bat'),
    manifest: join(pluginDir, `${HOST_NAME}.json`),
    record: join(root, 'native.json'),
  }
}

export function hostManifest({ helperBat, extensionId = EXTENSION_ID, hostName = HOST_NAME } = {}) {
  return {
    name: hostName,
    description: 'DSwritesync local helper for the writing desk bridge',
    path: helperBat,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  }
}

export async function registerVendor(vendor, manifestPath, run = execRun) {
  await run('reg', ['add', registryKey(vendor), '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'])
}

function execRun(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true }, error => (error ? reject(error) : resolve()))
  })
}

export async function applyPairing({
  vendors = PAIRING_VENDORS,
  run = execRun,
  paths = pairingPaths(),
  home = dshHome(),
  platform = process.platform,
} = {}) {
  const manifest = hostManifest({ helperBat: paths.helperBat })
  await writeJsonAtomic(paths.manifest, manifest)

  const browsers = []
  const failedVendors = []
  if (platform === 'win32') {
    for (const vendor of vendors) {
      try {
        await registerVendor(vendor, paths.manifest, run)
        browsers.push(vendor)
      } catch (error) {
        failedVendors.push(vendor)
      }
    }
  }

  const record = {
    v: 1,
    hostName: HOST_NAME,
    extensionId: EXTENSION_ID,
    manifestPath: paths.manifest,
    helperPath: paths.helperBat,
    supported: platform === 'win32',
    vendors: Object.fromEntries(vendors.map(vendor => [vendor, browsers.includes(vendor)])),
    registeredAt: new Date().toISOString(),
  }
  await writeJsonAtomic(paths.record, record)
  return {
    paired: browsers.length > 0,
    extensionId: EXTENSION_ID,
    manifestPath: paths.manifest,
    browsers,
    failedVendors,
    registeredAt: record.registeredAt,
  }
}

export async function readPairing({ home = dshHome() } = {}) {
  try {
    const raw = JSON.parse(await readFile(pairingPaths({ home }).record, 'utf8'))
    const browsers = Object.entries(raw.vendors ?? {}).filter(([, ok]) => ok === true).map(([vendor]) => vendor)
    return {
      paired: raw.supported === true && browsers.length > 0,
      extensionId: typeof raw.extensionId === 'string' ? raw.extensionId : null,
      registeredAt: typeof raw.registeredAt === 'string' ? raw.registeredAt : null,
      browsers,
    }
  } catch {
    return null
  }
}

const REG_SEP = String.fromCharCode(92)

export function registryKey(vendor) {
  return ['HKCU', 'Software', vendor, 'NativeMessagingHosts', HOST_NAME].join(REG_SEP)
}

function samePath(left, right) {
  const normalize = value => String(value ?? '').split(String.fromCharCode(92)).join('/').replace(/\/+$/, '').toLowerCase()
  return normalize(left) !== '' && normalize(left) === normalize(right)
}

async function fileExists(path) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

function decodeConsoleOutput(raw) {
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return bytes.toString('latin1')
    }
  }
}

function execQuery(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, encoding: 'buffer' }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })
}

export async function readRegisteredManifest(vendor, run = execQuery) {
  try {
    const output = decodeConsoleOutput(await run('reg', ['query', registryKey(vendor), '/ve']))
    const match = /REG_SZ\s+(\S.*?)\s*$/m.exec(output)
    return match ? match[1].trim() : null
  } catch {
    return null
  }
}

export async function verifyPairing({
  vendors = PAIRING_VENDORS,
  paths = pairingPaths(),
  platform = process.platform,
  read = readRegisteredManifest,
  exists = fileExists,
} = {}) {
  const supported = platform === 'win32'
  let manifestOk = false
  try {
    const manifest = JSON.parse(await readFile(paths.manifest, 'utf8'))
    manifestOk = manifest?.name === HOST_NAME
      && manifest?.type === 'stdio'
      && samePath(manifest?.path, paths.helperBat)
      && Array.isArray(manifest?.allowed_origins)
      && manifest.allowed_origins.includes(`chrome-extension://${EXTENSION_ID}/`)
  } catch {
    manifestOk = false
  }
  const helperOk = await exists(paths.helperBat)
  const browsers = []
  const broken = []
  if (supported) {
    for (const vendor of vendors) {
      let value = null
      try {
        value = await read(vendor)
      } catch {
        value = null
      }
      if (value && samePath(value, paths.manifest)) browsers.push(vendor)
      else broken.push(vendor)
    }
  }
  return { supported, manifestOk, helperOk, browsers, broken, ok: supported && manifestOk && helperOk && browsers.length > 0 }
}

export async function ensurePairing(options = {}) {
  const { paths = pairingPaths(), home = dshHome(), ...rest } = options
  let check = await verifyPairing({ ...rest, paths })
  let registeredAt = new Date().toISOString()
  if (!check.ok) {
    registeredAt = (await applyPairing({ ...options, paths, home })).registeredAt
    check = await verifyPairing({ ...rest, paths })
  }
  const record = {
    v: 1,
    hostName: HOST_NAME,
    extensionId: EXTENSION_ID,
    manifestPath: paths.manifest,
    helperPath: paths.helperBat,
    supported: check.supported,
    vendors: Object.fromEntries(PAIRING_VENDORS.map(vendor => [vendor, check.browsers.includes(vendor)])),
    registeredAt,
    verifiedAt: new Date().toISOString(),
  }
  await writeJsonAtomic(paths.record, record)
  return {
    paired: check.ok,
    extensionId: EXTENSION_ID,
    manifestPath: paths.manifest,
    browsers: check.browsers,
    broken: check.broken,
    manifestOk: check.manifestOk,
    helperOk: check.helperOk,
    registeredAt,
    verifiedAt: record.verifiedAt,
  }
}
