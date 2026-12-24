import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../src/store.js'
import { buildSeed } from '../src/seed.js'
import {
  parseSkillMd, parseStyleMd, serializeSkillMd, serializeStyleMd,
} from '../src/skill-package.js'
import { packageDir, skillPath, stylePath, stylesDir } from '../src/skill-paths.js'
import { seedPresets } from '../src/style-presets.js'

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'wd-skillpkg-'))
  const home = join(base, 'home')
  const root = join(home, 'writing-desk')
  return { base, home, root }
}

const USER_STYLE = {
  id: 'st_mine', name: '我的风格', icon: 'pen', source: '手动', preset: false, sample: false,
  summary: '整体感', tone: '语气', sentences: '', opening: '', structure: '', logic: '', story: '', flow: '',
  words: ['哈哈'], avoid: [], samples: [],
}
const CONFIRMED_RULE = {
  id: 'sk_mine', name: '手写规则', rule: '我自己写的规则', origin: 'manual', status: 'active',
  observation: '', evidence: '', support: 0,
}

const styleFiles = async home => (await readdir(stylesDir(home))).filter(name => name.endsWith('.md')).sort()

test('首次启动：六张预设文风都落 md，state.json 不存非示例文风副本', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    const state = await store.read()
    assert.equal(state.styles.length, 6)
    assert.deepEqual(await styleFiles(home), seedPresets().map(style => `${style.id}.md`).sort())
    for (const name of await styleFiles(home)) {
      const style = parseStyleMd(await readFile(join(stylesDir(home), name), 'utf8'))
      assert.deepEqual([style.preset, style.sample], [true, false])
    }
    const json = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'))
    assert.deepEqual(json.styles, [], '非示例文风不进 state.json')
    assert.equal(state.activeStyleId, 'preset_deep_story')
    assert.equal(state.skills.length, 0, '首装不再自带示例规则')
    assert.ok(existsSync(skillPath(home)))
    const { rules } = parseSkillMd(await readFile(skillPath(home), 'utf8'))
    assert.equal(rules.length, 0, '示例规则不能落盘')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('一次性迁移：state.json 里的用户风格/已确认规则写到 skill 包', async () => {
  const { base, home, root } = await fixture()
  try {
    await mkdir(root, { recursive: true })
    const seed = buildSeed(new Date())
    seed.styles = [USER_STYLE]
    seed.skills = [CONFIRMED_RULE]
    seed.activeStyleId = 'st_mine'
    await writeFile(join(root, 'state.json'), JSON.stringify(seed))
    const store = new Store(root, { home })
    const state = await store.read()
    assert.equal(state.styles.find(s => s.id === 'st_mine').name, '我的风格')
    assert.equal(parseSkillMd(await readFile(skillPath(home), 'utf8')).rules.length, 1)
    assert.equal(parseStyleMd(await readFile(stylePath(home, 'st_mine'), 'utf8')).icon, 'pen')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('升级迁移：state.json 的初始卡连同改动、颜色与绑定写进 md，先备份且幂等', async () => {
  const { base, home, root } = await fixture()
  try {
    await mkdir(root, { recursive: true })
    await mkdir(packageDir(home), { recursive: true })
    await writeFile(skillPath(home), serializeSkillMd({ description: 'desc', rules: [], prose: [] }))
    await mkdir(stylesDir(home), { recursive: true })
    const seed = buildSeed(new Date())
    const deep = seed.styles.find(style => style.id === 'preset_deep_story')
    deep.name = '我的深度叙事'
    deep.color = 'tone-2'
    deep.summary = '我改过的整体'
    deep.platforms = ['weixin', 'sspai', 'yuque', 'cms_old']
    const raw = JSON.stringify(seed)
    await writeFile(join(root, 'state.json'), raw)

    const state = await new Store(root, { home }).read()
    const md = parseStyleMd(await readFile(stylePath(home, 'preset_deep_story'), 'utf8'))
    assert.equal(md.name, '我的深度叙事')
    assert.equal(md.color, 'tone-2')
    assert.equal(md.summary, '我改过的整体')
    assert.deepEqual(md.platforms, ['weixin', 'sspai', 'yuque', 'cms_old'])
    assert.equal(md.preset, true)
    assert.equal(state.activeStyleId, 'preset_deep_story')
    assert.deepEqual(state.styles.find(style => style.id === 'preset_deep_story').platforms, ['weixin', 'sspai', 'yuque', 'cms_old'])
    const json = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'))
    assert.equal(json.styles.length, 0, '迁移后 state.json 不再存非示例文风')
    assert.equal(await readFile(join(root, 'state.json.bak'), 'utf8'), raw)
    const before = await readFile(stylePath(home, 'preset_deep_story'), 'utf8')
    const restarted = await new Store(root, { home }).read()
    assert.equal(await readFile(stylePath(home, 'preset_deep_story'), 'utf8'), before)
    assert.deepEqual((await readdir(root)).filter(name => name.endsWith('.bak')), ['state.json.bak'])
    assert.deepEqual(restarted.styles.map(style => style.id).sort(), state.styles.map(style => style.id).sort())
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('迁移时同名 md 已存在则以磁盘为准', async () => {
  const { base, home, root } = await fixture()
  try {
    await mkdir(root, { recursive: true })
    const seed = buildSeed(new Date())
    seed.styles.find(style => style.id === 'preset_deep_story').name = 'state 里的名字'
    await writeFile(join(root, 'state.json'), JSON.stringify(seed))
    await mkdir(stylesDir(home), { recursive: true })
    const disk = seedPresets().find(style => style.id === 'preset_deep_story')
    disk.name = '磁盘上的名字'
    disk.summary = '磁盘上的整体'
    await writeFile(stylePath(home, 'preset_deep_story'), serializeStyleMd(disk))
    const state = await new Store(root, { home }).read()
    assert.equal(state.styles.find(style => style.id === 'preset_deep_story').name, '磁盘上的名字')
    assert.equal(state.styles.find(style => style.id === 'preset_deep_story').summary, '磁盘上的整体')
    assert.deepEqual(JSON.parse(await readFile(join(root, 'state.json'), 'utf8')).styles, [])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('迁移时同名 md 的 platforms 与 state 卡冲突则报错，不静默丢绑定', async () => {
  const { base, home, root } = await fixture()
  try {
    await mkdir(root, { recursive: true })
    const seed = buildSeed(new Date())
    seed.styles.find(style => style.id === 'preset_deep_story').platforms = ['weixin', 'sspai', 'yuque', 'cms_old']
    const raw = JSON.stringify(seed)
    await writeFile(join(root, 'state.json'), raw)
    await mkdir(stylesDir(home), { recursive: true })
    await writeFile(stylePath(home, 'preset_deep_story'), serializeStyleMd(seedPresets().find(style => style.id === 'preset_deep_story')))
    await assert.rejects(new Store(root, { home }).read(), /平台「cms_old」同时绑定在《深度叙事》和《深度叙事（styles\/preset_deep_story\.md）》上/)
    assert.equal(await readFile(join(root, 'state.json'), 'utf8'), raw)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('迁移遇平台冲突时报可读错误，不静默抢绑也不改 state.json', async () => {
  const { base, home, root } = await fixture()
  try {
    await mkdir(root, { recursive: true })
    const seed = buildSeed(new Date())
    seed.styles.push({ ...USER_STYLE, platforms: ['weixin'] })
    const raw = JSON.stringify(seed)
    await writeFile(join(root, 'state.json'), raw)
    await assert.rejects(new Store(root, { home }).read(), /平台「公众号」同时绑定在《深度叙事》和《我的风格》上/)
    assert.equal(await readFile(join(root, 'state.json'), 'utf8'), raw)
    assert.equal(existsSync(stylesDir(home)), false)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('state.json 只留 proposed 规则与示例，用户风格/已确认规则只在文件里', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.mutate('加风格', state => {
      state.styles.push(USER_STYLE)
      state.activeStyleId = 'st_mine'
    })
    await store.mutate('加规则', state => {
      state.skills.push(CONFIRMED_RULE)
      state.skills.push({ ...CONFIRMED_RULE, id: 'sk_prop', name: '待确认', status: 'proposed' })
    })
    const json = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'))
    assert.deepEqual(json.styles, [], '非示例文风都不进 state.json')
    assert.ok(!json.skills.some(s => s.id === 'sk_mine'), '已确认规则不进 state.json')
    assert.ok(json.skills.some(s => s.id === 'sk_prop'), 'proposed 留在 state.json')
    const { rules } = parseSkillMd(await readFile(skillPath(home), 'utf8'))
    assert.equal(rules.length, 1)
    assert.equal(rules[0].name, '手写规则')
    assert.equal(rules[0].rule, '我自己写的规则')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('外部改文件：refresh 后 state 反映文件里的新规则与新风格', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.mutate('加风格', state => { state.styles.push(USER_STYLE) })
    const other = {
      ...CONFIRMED_RULE, name: '外部写入', rule: '直接改文件',
    }
    const current = parseSkillMd(await readFile(skillPath(home), 'utf8'))
    await writeFile(skillPath(home), serializeSkillMd({ ...current, rules: [...current.rules, other] }))
    await writeFile(stylePath(home, 'st_mine'), serializeStyleMd({ ...USER_STYLE, name: '外部改名' }))
    const fresh = new Store(root, { home })
    const state = await fresh.read()
    assert.ok(state.skills.some(s => s.name === '外部写入'))
    assert.equal(state.styles.find(s => s.id === 'st_mine').name, '外部改名')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('外部手改预设 md 的 platforms 后重启生效', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.read()
    const file = stylePath(home, 'preset_deep_story')
    const style = parseStyleMd(await readFile(file, 'utf8'))
    await writeFile(file, serializeStyleMd({ ...style, platforms: [...style.platforms, 'cms_news'] }))
    const fresh = await new Store(root, { home }).read()
    assert.deepEqual(fresh.styles.find(row => row.id === 'preset_deep_story').platforms, ['weixin', 'sspai', 'yuque', 'cms_news'])
    assert.equal(JSON.parse(await readFile(join(root, 'state.json'), 'utf8')).styles.length, 0)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('删除风格：写回时清掉对应的 md 文件', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.mutate('加风格', state => { state.styles.push(USER_STYLE) })
    assert.ok(existsSync(stylePath(home, 'st_mine')))
    await store.mutate('删风格', state => {
      state.styles = state.styles.filter(s => s.id !== 'st_mine')
    })
    assert.ok(!existsSync(stylePath(home, 'st_mine')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('撤销：undo 后文件回到撤销前的状态', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.mutate('加规则', state => {
      state.skills.push({ ...CONFIRMED_RULE, id: 'sk_undo', name: '待撤销' })
    })
    assert.ok(parseSkillMd(await readFile(skillPath(home), 'utf8')).rules.some(r => r.name === '待撤销'))
    await store.undoLast()
    assert.ok(!parseSkillMd(await readFile(skillPath(home), 'utf8')).rules.some(r => r.name === '待撤销'))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('用户在编辑器里手写的散文：UI 再写别的时留在文件里，不被静默丢掉', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.mutate('加风格', state => { state.styles.push(USER_STYLE) })

    const skill = parseSkillMd(await readFile(skillPath(home), 'utf8'))
    await writeFile(skillPath(home), serializeSkillMd({ ...skill, prose: ['结尾别说「总之」。'] }))
    const file = stylePath(home, 'st_mine')
    const style = parseStyleMd(await readFile(file, 'utf8'))
    await writeFile(file, serializeStyleMd({ ...style, prose: ['旅行稿先写地点。'] }))

    await store.mutate('加规则', state => {
      state.skills.push({ ...CONFIRMED_RULE, id: 'sk_after', name: '后来写的', rule: '另一条规则' })
    })
    await store.mutate('改风格', state => {
      state.styles.find(row => row.id === 'st_mine').summary = '改过的整体'
    })

    assert.match(await readFile(skillPath(home), 'utf8'), /结尾别说「总之」/)
    assert.match(await readFile(file, 'utf8'), /旅行稿先写地点/)
    const fresh = await new Store(root, { home }).read()
    assert.ok(fresh.skillProse.includes('结尾别说「总之」。'))
    assert.ok(fresh.styles.find(row => row.id === 'st_mine').prose.includes('旅行稿先写地点。'))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('旧的全局规则文件名在读取时迁成 writing-desk-voice 并留备份', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    await store.read()
    const old = (await readFile(skillPath(home), 'utf8')).replace('name: writing-desk-voice', 'name: writing-desk-rules')
    await writeFile(skillPath(home), old)
    const reopened = new Store(root, { home })
    await reopened.read()
    assert.match(await readFile(skillPath(home), 'utf8'), /^---\nname: writing-desk-voice/m)
    assert.ok(existsSync(`${skillPath(home)}.bak`))
    assert.match(await readFile(`${skillPath(home)}.bak`, 'utf8'), /name: writing-desk-rules/)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
