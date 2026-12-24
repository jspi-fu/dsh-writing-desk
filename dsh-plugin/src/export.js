import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { currentLang, tr } from './i18n.js'

export function defaultExportDir() {
  const zh = join(homedir(), 'Documents', '图文创作台')
  if (currentLang() !== 'en' || existsSync(zh)) return zh
  return join(homedir(), 'Documents', 'Writing Desk')
}

export function resolveExportDir(value) {
  const dir = String(value ?? '').trim()
  if (!dir) return defaultExportDir()
  return dir.startsWith('~/') ? join(homedir(), dir.slice(2)) : dir
}

export function folderName(title) {
  const clean = String(title ?? '').replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 60)
  return clean || tr('未命名')
}

export function freeFolder(exportDir, title) {
  const base = folderName(title)
  for (let n = 1; ; n++) {
    const dir = join(exportDir, n === 1 ? base : `${base} ${n}`)
    if (!existsSync(dir)) return dir
  }
}

function digest(text) {
  return createHash('sha256').update(text).digest('hex')
}

function stamp(date) {
  const two = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}

export async function copyAssetFile(asset, name, filesDir, dir) {
  const match = /^\/?writing-desk\/files\/([\w.-]+)$/.exec(asset?.src ?? '')
  if (!match) return null
  const file = `${name}${extname(match[1])}`
  await copyFile(join(filesDir, match[1]), join(dir, file))
  return file
}

export function articleWithFigures(production, figures) {
  const sections = String(production.article ?? '').split(/\n(?=##\s)/)
  const unplaced = []
  for (const { image, ref } of figures) {
    if (!ref) continue
    const line = `\n\n![${image.caption ?? ''}](${ref})`
    const at = sections.findIndex(part => image.anchor && part.startsWith(`## ${image.anchor}`))
    if (at >= 0) sections[at] = `${sections[at].trimEnd()}${line}\n`
    else unplaced.push(line)
  }
  return `# ${production.title}\n\n${sections.join('\n')}${unplaced.join('')}\n`
}

export async function saveProduction(production, { filesDir, exportDir, target: explicitTarget }) {
  const en = currentLang() === 'en'
  const names = en
    ? { cover: 'cover-original', figure: i => `figure-${i}`, script: 'script.md' }
    : { cover: '封面原图', figure: i => `配图${i}`, script: '文章.md' }
  const target = explicitTarget || production.savedPath || freeFolder(exportDir, production.title)
  await mkdir(target, { recursive: true })
  const files = []
  const hashes = {}
  const backups = []

  const writeText = async (file, text) => {
    const path = join(target, file)
    const old = await readFile(path, 'utf8').catch(() => null)
    if (old !== null && old !== text && digest(old) !== production.savedHashes?.[file]) {
      const backup = `${file.slice(0, -extname(file).length)}.${en ? 'edited' : '手改备份'}-${stamp(new Date())}${extname(file)}`
      await rename(path, join(target, backup))
      backups.push(backup)
    }
    await writeFile(path, text)
    hashes[file] = digest(text)
    files.push(file)
  }

  const copy = async (asset, name) => {
    const file = await copyAssetFile(asset, name, filesDir, target)
    if (file) files.push(file)
    return file
  }

  await copy(production.cover, names.cover)
  const figures = []
  for (const [i, image] of (production.images ?? []).entries()) {
    figures.push({ image, ref: await copy(image, names.figure(i + 1)) })
  }

  await writeText(names.script, articleWithFigures(production, figures))
  return { path: target, files, hashes, backups }
}
