import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

export const sha256 = value => createHash('sha256').update(value).digest('hex')

export const readText = file => readFileSync(file, 'utf8')
export const readJson = file => JSON.parse(readText(file))

export function writeText(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

export const writeJson = (file, value) => writeText(file, `${JSON.stringify(value, null, 2)}\n`)

export function walkFiles(root) {
  if (!existsSync(root)) return []
  const files = []
  const visit = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) visit(absolute)
      else if (entry.isFile()) files.push(relative(root, absolute).replace(/\\/g, '/'))
    }
  }
  visit(root)
  return files.sort()
}

export function instructionFiles(root) {
  const candidates = [
    'AGENTS.md',
    ...walkFiles(join(root, '.agents/skills')).map(path => `.agents/skills/${path}`),
    ...walkFiles(join(root, 'docs/agents')).map(path => `docs/agents/${path}`),
  ]
  return candidates.filter((path, index) => candidates.indexOf(path) === index)
}

export function describeFiles(root, paths) {
  const rows = []
  for (const path of paths) {
    const absolute = join(root, path)
    if (!existsSync(absolute)) continue
    const bytes = readFileSync(absolute)
    rows.push({ path, bytes: bytes.length, sha256: sha256(bytes) })
  }
  return rows
}

export const fileBytes = file => readFileSync(file)

export function ensureDir(directory) {
  mkdirSync(directory, { recursive: true })
}
