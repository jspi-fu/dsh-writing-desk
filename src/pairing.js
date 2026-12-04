import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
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
  await run('reg', [
    'add', `HKCU\\Software\\${vendor}\\NativeMessagingHosts\\${HOST_NAME}`,
    '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f',
  ])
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
