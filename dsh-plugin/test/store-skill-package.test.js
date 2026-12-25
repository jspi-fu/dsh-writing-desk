import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../src/store.js'
import { buildSeed } from '../src/seed.js'
import {
  parseSkillMd, parseStyleMd, serializeSkillMd, serializeStyleMd,
} from '../src/skill-package.js'
import { skillPath, stylePath } from '../src/skill-paths.js'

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

test('首次启动：seed 只有预设/示例，不产生用户风格或规则文件', async () => {
  const { base, home, root } = await fixture()
  try {
    const store = new Store(root, { home })
    const state = await store.read()
    assert.ok(state.styles.some(s => s.preset))
    assert.equal(state.skills.length, 0, '首装不再自带示例规则')
    assert.ok(existsSync(skillPath(home)))
    const skillText = await readFile(skillPath(home), 'utf8')
    assert.match(skillText, /^user-invocable: false$/m)
    assert.match(skillText, /^disable-model-invocation: true$/m)
    const { rules } = parseSkillMd(skillText)
    assert.equal(rules.length, 0, '示例规则不能落盘')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('旧 SKILL.md 缺隐藏标记时，启动会补写', async () => {
  const { base, home, root } = await fixture()
  try {
    const first = new Store(root, { home })
    await first.read()
    const path = skillPath(home)
    const old = (await readFile(path, 'utf8')).replace(/^user-invocable: false\n/m, '').replace(/^disable-model-invocation: true\n/m, '')
    await writeFile(path, old)
    const second = new Store(root, { home })
    await second.read()
    const text = await readFile(path, 'utf8')
    assert.match(text, /^user-invocable: false$/m)
    assert.match(text, /^disable-model-invocation: true$/m)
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

test('state.json 只留预设与 proposed，用户风格/已确认规则只在文件里', async () => {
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
    assert.ok(!json.styles.some(s => s.id === 'st_mine'), '用户风格不进 state.json')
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
