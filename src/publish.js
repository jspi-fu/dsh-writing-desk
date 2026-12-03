// 发布交接(工单 #9、ADR 0009/0012):把成稿导出成发布包(article.md + images/)。
// 投递经本地助手(NM)下发浏览器扩展:work/export 路由先在这里落文件,再把
// 正文与图片路径写进 outbox 任务。只产出文件,不调用平台 API、不写已发布状态——
// 是否已发布由平台成功回执决定(ADR 0023)。命令字符串已随 CLI 退役。
import { mkdir, copyFile, lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { byLang, tr } from './i18n.js'
import { articleWithFigures, freeFolder } from './export.js'
import { publishImages } from './image-refs.js'

/**
 * 导出发布包:成稿正文写成 article.md,封面与配图落进 images/,引用用相对路径。
 * @param {object} production - 作品当前稿(workDoc 形状)。
 * @param {{filesDir: string, exportDir: string}} options - 素材目录与导出根目录。
 * @returns {Promise<{dir: string, articlePath: string, imageFiles: string[]}>}
 */
export async function exportPublishPackage(production, { filesDir, exportDir }) {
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

  const target = production.cliPath || freeFolder(join(exportDir, byLang('发布', 'publish')), production.title)
  await mkdir(join(target, 'images'), { recursive: true })
  for (const { ref, file } of plan) await copyFile(join(filesDir, file), join(target, ref))
  const articlePath = join(target, 'article.md')
  await writeFile(articlePath, articleWithFigures(production, plan.filter(row => row.image)))
  return { dir: target, articlePath, imageFiles: plan.map(row => row.ref) }
}
