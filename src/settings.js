// 工作台设置。写作与生图都发生在创作会话侧(ADR 0006),插件只剩界面语言与导出位置。
// 语言偏好独立存放,文件权限 600,也不会返回给浏览器之外的地方。
import { chmod, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tr } from './i18n.js'

// autoArchive：发布时是否自动进归档页（ADR 0023）。发布时固化到 publication.autoArchived，之后切开关不追溯移动作品。
// defaultTheme：新作品默认用哪套模板（ADR 0024），空串表示用内置默认套。
// accountName/accountAvatar：预览阅读视图头部的默认署名；作品自己填了 accountName 就用它。
const DEFAULTS = { language: 'auto', exportDir: '', autoArchive: true, defaultTheme: '', accountName: '烨笙总Yes', accountAvatar: '' }

export class Settings {
  constructor(root) {
    this.file = join(root, 'settings.json')
    this.value = null
  }

  async read() {
    // 每次都读文件：桌面版和 Web 版可能同时运行
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      // 旧设置里的生图/分镜等字段随流水线退役,读取时直接丢掉
      this.value = {
        language: ['auto', 'zh', 'en'].includes(saved.language) ? saved.language : 'auto',
        exportDir: typeof saved.exportDir === 'string' ? saved.exportDir : '',
        autoArchive: saved.autoArchive !== false,
        defaultTheme: typeof saved.defaultTheme === 'string' ? saved.defaultTheme : '',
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

/** 发给浏览器的版本。 */
export function publicSettings(settings) {
  return {
    language: settings.language,
    exportDir: settings.exportDir,
    autoArchive: settings.autoArchive !== false,
    defaultTheme: settings.defaultTheme ?? '',
    accountName: settings.accountName ?? '',
    accountAvatar: settings.accountAvatar ?? '',
  }
}
