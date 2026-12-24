import { mkdir, mkdtemp, copyFile, lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { byLang, tr } from './i18n.js'
import { articleWithFigures, folderName, freeFolder } from './export.js'
import { publishImages } from './image-refs.js'

const pathSegment = value => `draft-${encodeURIComponent(String(value ?? 'general')).replace(/\./g, '%2E')}`

export async function exportPublishPackage(production, { filesDir, exportDir, immutable = false }) {
  const plan = publishImages(production)
  const missing = []
  for (const { ref, file } of plan) {
    try {
      if (file && (await lstat(join(filesDir, file))).isFile()) continue
    } catch (err) {
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err
    }
    missing.push(ref)
  }
  if (missing.length) throw Object.assign(new Error(tr('{refs} 引用的配图在素材库里找不到', { refs: missing.join('、') })), { status: 400 })

  const root = join(exportDir, byLang('发布', 'publish'), pathSegment(production.draftId))
  await mkdir(root, { recursive: true })
  const target = immutable
    ? await mkdtemp(join(root, `${folderName(production.title)}-`))
    : production.cliPath || freeFolder(root, production.title)
  await mkdir(join(target, 'images'), { recursive: true })
  for (const { ref, file } of plan) await copyFile(join(filesDir, file), join(target, ref))
  const articlePath = join(target, 'article.md')
  await writeFile(articlePath, articleWithFigures(production, plan.filter(row => row.image)))
  return { dir: target, articlePath, imageFiles: plan.map(row => row.ref) }
}
