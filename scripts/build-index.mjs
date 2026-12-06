import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { latestMarketVersion, reconcileDistTags } from './index-entry.mjs'

const INDEX_URL = 'https://raw.githubusercontent.com/jspi-fu/dsh-writing-desk/main/index.json'
const root = new URL('..', import.meta.url)
const indexPath = new URL('index.json', root)
const manifest = JSON.parse(readFileSync(new URL('dsh-plugin/package.json', root), 'utf8'))
const index = JSON.parse(readFileSync(indexPath, 'utf8'))

const plugin = index.plugins?.find(entry => entry.name === manifest.name)
if (!plugin) throw new Error(`index.json 里没有名为 ${manifest.name} 的插件`)

const response = await fetch(`https://registry.npmjs.org/${manifest.name}`, {
  headers: { accept: 'application/json' },
})
if (!response.ok) throw new Error(`npm registry 返回 ${response.status}：${manifest.name}`)
const registry = await response.json()

plugin.versions = [latestMarketVersion(registry)]
reconcileDistTags(plugin, plugin.versions)

parseMarketIndex(index, INDEX_URL)

const temporary = new URL('index.json.tmp', root)
writeFileSync(temporary, JSON.stringify(index, null, 2) + '\n')
renameSync(temporary, indexPath)

console.log(`index.json：${manifest.name}@${plugin.versions[0].version}，发布戳 ${plugin.versions[0].publishTimestamp}`)
