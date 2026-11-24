import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { packageDir, skillPath, stylesDir, stylePath } from '../src/skill-paths.js'
import {
  parseFrontmatter, serializeFrontmatter,
  ruleToLine, lineToRule,
  parseSkillMd, serializeSkillMd,
  parseStyleMd, serializeStyleMd,
  parseStyleBody, serializeStyleBody,
} from '../src/skill-package.js'

const HOME = '/fake/home'

test('路径落在单一 skill 包下', () => {
  assert.equal(packageDir(HOME), join(HOME, 'skills', 'writing-desk-voice'))
  assert.equal(skillPath(HOME), join(packageDir(HOME), 'SKILL.md'))
  assert.equal(stylesDir(HOME), join(packageDir(HOME), 'styles'))
  assert.equal(stylePath(HOME, 'st_abc'), join(stylesDir(HOME), 'st_abc.md'))
})

test('frontmatter 往返：name + description', () => {
  const text = serializeFrontmatter({ name: 'writing-desk-rules', description: '作者本人的腔调与规则' }, '# 正文\n内容')
  assert.match(text, /^---\nname: writing-desk-rules\ndescription: 作者本人的腔调与规则\n---\n/)
  const back = parseFrontmatter(text)
  assert.equal(back.data.name, 'writing-desk-rules')
  assert.equal(back.data.description, '作者本人的腔调与规则')
  assert.equal(back.body.trim(), '# 正文\n内容')
})

test('frontmatter 缺字段时给出安全默认，不抛异常', () => {
  const back = parseFrontmatter('随便一段没有 frontmatter 的文字')
  assert.deepEqual(back.data, {})
  assert.equal(back.body, '随便一段没有 frontmatter 的文字')
})

test('规则行往返：元数据藏在行尾 HTML 注释，渲染时不可见', () => {
  const rule = {
    id: 'sk_1', name: '开头先给数字', rule: '第一句抛出具体数字',
    kind: 'hard', confidence: 0.82, status: 'active', source: 'distilled',
    evidence: '样本A L12、样本B L8',
  }
  const line = ruleToLine(rule)
  assert.match(line, /^- \*\*开头先给数字\*\*:第一句抛出具体数字 <!-- meta: /)
  assert.doesNotMatch(line, /依据:/)
  const back = lineToRule(line)
  assert.deepEqual(back, rule)
})

test('规则行忽略正文里的冒号与竖线（元数据用 JSON 编码）', () => {
  const rule = {
    id: 'sk_2', name: '判断:带边界', rule: 'A|B|C',
    kind: 'soft', confidence: 0.5, status: 'active', source: 'manual', evidence: '',
  }
  const line = ruleToLine(rule)
  assert.doesNotMatch(line, /proposed/, '文件里没有可见性元数据')
  assert.deepEqual(lineToRule(line), rule)
})

test('用户直接改可见文字即生效，meta 只管不可见的分类字段', () => {
  const line = ruleToLine({
    id: 'sk_9', name: '首发平台', rule: '同一选题优先在一个平台首发。',
    kind: 'hard', confidence: 0.8, status: 'active', source: 'distilled', evidence: '样本A L1',
  })
  const edited = line.replace('同一选题优先在一个平台首发。', '外部改过的规则。')
  const back = lineToRule(edited)
  assert.equal(back.rule, '外部改过的规则。', '可见正文是权威，不再被隐藏 meta 覆盖')
  assert.equal(back.kind, 'hard')
  assert.equal(back.confidence, 0.8)
  assert.equal(back.evidence, '样本A L1')
})

test('手写规则行没有 meta 也生效，天然 source:manual 且 confirmed', () => {
  const back = lineToRule('- **我的规则**:标题不超过 20 字')
  assert.equal(back.name, '我的规则')
  assert.equal(back.rule, '标题不超过 20 字')
  assert.equal(back.source, 'manual')
  assert.equal(back.status, 'active')
  assert.equal(back.kind, 'hard')
})

test('非规则行与非 meta 注释不解析成规则', () => {
  assert.equal(lineToRule('- 普通列表项'), null)
  assert.equal(lineToRule('<!-- 普通注释 -->'), null)
  assert.equal(lineToRule(''), null)
})

test('SKILL.md 往返：全局规则读写一致，proposed 不落盘', () => {
  const rules = [
    { id: 'sk_1', name: '硬规则', rule: '照做', kind: 'hard', confidence: 0.9, status: 'active', source: 'distilled', evidence: '证据' },
    { id: 'sk_2', name: '手写', rule: '我自己写的', kind: 'soft', confidence: 0.5, status: 'active', source: 'manual', evidence: '' },
  ]
  const text = serializeSkillMd({ name: 'writing-desk-rules', description: '描述', rules })
  const back = parseSkillMd(text)
  assert.equal(back.name, 'writing-desk-rules')
  assert.equal(back.description, '描述')
  assert.deepEqual(back.rules, rules)
})

test('解析旧导出格式的 SKILL.md：无 meta 注释的行仍可读成规则', () => {
  const text = `---\nname: writing-desk-voice\ndescription: 旧\n---\n\n## 写作规则\n\n- [硬规则·置信度高] **旧规则**:旧正文 依据:某证据\n`
  const back = parseSkillMd(text)
  assert.equal(back.rules.length, 1)
  assert.equal(back.rules[0].name, '旧规则')
  assert.equal(back.rules[0].status, 'active')
})

test('风格卡正文往返：全字段一致（含数组）', () => {
  const style = {
    id: 'st_1', name: '我的风格', icon: 'pen', preset: false, sample: false,
    summary: '整体', tone: '语气', sentences: '句式', opening: '开头',
    structure: '结构', logic: '逻辑', story: '讲述', flow: '衔接',
    words: ['哈哈', '其实'], avoid: ['首先', '其次'], samples: ['金句一', '金句二'],
  }
  const body = serializeStyleBody(style)
  assert.deepEqual(parseStyleBody(body), {
    summary: '整体', tone: '语气', sentences: '句式', opening: '开头',
    structure: '结构', logic: '逻辑', story: '讲述', flow: '衔接',
    words: ['哈哈', '其实'], avoid: ['首先', '其次'], samples: ['金句一', '金句二'],
  })
})

test('风格 md 往返：name/icon/id 在 frontmatter，字段在 body', () => {
  const style = {
    id: 'st_1', name: '我的风格', icon: 'pen', preset: false, sample: false,
    summary: '整体', tone: '语气', sentences: '句式', opening: '开头',
    structure: '结构', logic: '逻辑', story: '讲述', flow: '衔接',
    words: [], avoid: [], samples: [],
  }
  const text = serializeStyleMd(style)
  const back = parseStyleMd(text)
  assert.equal(back.id, 'st_1')
  assert.equal(back.name, '我的风格')
  assert.equal(back.icon, 'pen')
  assert.equal(back.preset, false)
  assert.equal(back.summary, '整体')
})

test('样句支持"样句："后跟无序列表写法', () => {
  const body = '整体：abc\n\n样句：\n- 第一句\n- 第二句\n'
  const parsed = parseStyleBody(body)
  assert.deepEqual(parsed.samples, ['第一句', '第二句'])
  assert.equal(parsed.summary, 'abc')
})
