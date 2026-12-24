import { chmod, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tr } from './i18n.js'

const DEFAULTS = { language: 'auto', exportDir: '', autoArchive: true, defaultTheme: 'serif', accountName: '烨笙总Yes', accountAvatar: '' }

export class Settings {
  constructor(root) {
    this.file = join(root, 'settings.json')
    this.value = null
  }

  async read() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      this.value = {
        language: ['auto', 'zh', 'en'].includes(saved.language) ? saved.language : 'auto',
        exportDir: typeof saved.exportDir === 'string' ? saved.exportDir : '',
        autoArchive: saved.autoArchive !== false,
        defaultTheme: typeof saved.defaultTheme === 'string' ? saved.defaultTheme : DEFAULTS.defaultTheme,
        accountName: typeof saved.accountName === 'string' ? saved.accountName : DEFAULTS.accountName,
        accountAvatar: typeof saved.accountAvatar === 'string' ? saved.accountAvatar : '',
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
      this.value = structuredClone(DEFAULTS)
    }
    return this.value
  }

  async update(patch) {
    const next = await this.read()
    if (patch.exportDir !== undefined) {
      if (typeof patch.exportDir !== 'string') throw Object.assign(new Error(tr('导出位置无效')), { status: 400 })
      next.exportDir = patch.exportDir.trim().slice(0, 500)
    }
    if (['auto', 'zh', 'en'].includes(patch.language)) next.language = patch.language
    if (typeof patch.autoArchive === 'boolean') next.autoArchive = patch.autoArchive
    if (typeof patch.defaultTheme === 'string') next.defaultTheme = patch.defaultTheme.slice(0, 40)
    if (typeof patch.accountName === 'string') next.accountName = patch.accountName.slice(0, 60)
    if (typeof patch.accountAvatar === 'string') next.accountAvatar = patch.accountAvatar.slice(0, 200)
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
    await chmod(tmp, 0o600)
    await rename(tmp, this.file)
    this.value = next
    return next
  }
}

export function publicSettings(settings) {
  return {
    language: settings.language,
    exportDir: settings.exportDir,
    autoArchive: settings.autoArchive !== false,
    defaultTheme: settings.defaultTheme ?? DEFAULTS.defaultTheme,
    accountName: settings.accountName ?? '',
    accountAvatar: settings.accountAvatar ?? '',
  }
}
