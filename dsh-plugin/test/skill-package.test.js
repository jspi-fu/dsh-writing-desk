import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { ledgerPath, packageDir, skillPath, stylesDir, stylePath } from '../src/skill-paths.js'
import {
  parseFrontmatter, serializeFrontmatter,
  ruleToLine, lineToRule, ruleKey,
  parseSkillMd, serializeSkillMd,
  applyLedger, emptyLedger, ledgerFor, parseLedger, serializeLedger,
  parseStyleMd, serializeStyleMd,
  parseStyleBody, serializeStyleBody,
} from '../src/skill-package.js'

const HOME = '/fake/home'

test('路径落在单一 skill 包下', () => {
  assert.equal(packageDir(HOME), join(HOME, 'skills', 'writing-desk-voice'))
  assert.equal(skillPath(HOME), join(packageDir(HOME), 'SKILL.md'))
  assert.equal(stylesDir(HOME), join(packageDir(HOME), 'styles'))
  assert.equal(stylePath(HOME, 'st_abc'), join(stylesDir(HOME), 'st_abc.md'))
  assert.equal(ledgerPath(HOME), join(packageDir(HOME), 'rules.meta.json'))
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

test('规则行就是一句散文：没有隐藏注释，也没有分档数字', () => {
  const line = ruleToLine({
    id: 'sk_1', name: '开头先给数字', rule: '第一句抛出具体数字',
    origin: 'distilled', observation: '你在 4 篇里第一句都是数字', support: 4, evidence: '样本A L12',
  })
  assert.equal(line, '- **开头先给数字**:第一句抛出具体数字')
  assert.doesNotMatch(line, /meta|confidence|kind/, '程序字段一个字都不进散文')
})

test('规则行往返：名字与正文一致，程序字段不落盘', () => {
  const back = lineToRule('- **开头先给数字**:第一句抛出具体数字')
  assert.deepEqual(back, {
    id: '', name: '开头先给数字', rule: '第一句抛出具体数字',
    origin: 'manual', observation: '', evidence: '', support: 0,
  })
})

test('正文里的冒号与竖线不影响解析', () => {
  const back = lineToRule('- **判断:带边界**:A|B|C')
  assert.equal(back.name, '判断:带边界')
  assert.equal(back.rule, 'A|B|C')
})

test('非规则行不解析成规则', () => {
  assert.equal(lineToRule('- 普通列表项'), null)
  assert.equal(lineToRule('<!-- 普通注释 -->'), null)
  assert.equal(lineToRule(''), null)
  assert.equal(lineToRule(null), null)
})

test('SKILL.md 往返：散文读写一致，proposed 不落盘', () => {
  const rules = [
    { name: '先给数字', rule: '第一句抛出具体数字', status: 'active' },
    { name: '还没确认', rule: '不该出现在文件里', status: 'proposed' },
    { name: '短句收尾', rule: '结尾停在一个动作上', status: 'active' },
  ]
  const text = serializeSkillMd({ name: 'writing-desk-voice', description: '描述', rules })
  assert.doesNotMatch(text, /不该出现在文件里/)
  const back = parseSkillMd(text)
  assert.equal(back.name, 'writing-desk-voice')
  assert.equal(back.description, '描述')
  assert.deepEqual(back.rules.map(rule => rule.name), ['先给数字', '短句收尾'])
  assert.deepEqual(back.rules.map(rule => rule.rule), ['第一句抛出具体数字', '结尾停在一个动作上'])
})

test('磁盘规则 frontmatter 旧名 writing-desk-rules 迁移为 writing-desk-voice', () => {
  const legacy = '---\nname: writing-desk-rules\ndescription: 旧描述\n---\n\n# 写作规则\n'
  assert.equal(parseSkillMd(legacy).name, 'writing-desk-voice')
  const text = serializeSkillMd({ description: '描述' })
  assert.match(text, /^---\nname: writing-desk-voice\ndescription: 描述\n---\n/)
  assert.match(text, /^# 写作规则$/m)
})

test('解析旧文件的 SKILL.md：方括号标签与「依据:」丢弃，只留散文', () => {
  const text = `---\nname: writing-desk-voice\ndescription: 旧\n---\n\n## 写作规则\n\n- [硬规则·置信度高] **旧规则**:旧正文 依据:某证据\n`
  const back = parseSkillMd(text)
  assert.equal(back.rules.length, 1)
  assert.equal(back.rules[0].name, '旧规则')
  assert.equal(back.rules[0].rule, '旧正文')
})

test('账本往返：来源、观察、证据、样本数只落在 rules.meta.json', () => {
  const rules = [{
    name: '先给数字', rule: '第一句抛出具体数字',
    origin: 'distilled', observation: '你在 4 篇里第一句都是数字', support: 4,
    evidence: '《甲》发布稿第一句；《乙》发布稿第一句',
  }]
  const ledger = ledgerFor(rules)
  const text = serializeLedger(ledger)
  assert.match(text, /"version": 1/)
  const back = parseLedger(text)
  assert.deepEqual(back, ledger)
  assert.equal(back.rules[ruleKey(rules[0])].support, 4)
  assert.equal(back.rules[ruleKey(rules[0])].observation, '你在 4 篇里第一句都是数字')
})

test('账本贴回规则：键对得上就带回证据，对不上按手写处理', () => {
  const rules = [
    { name: '先给数字', rule: '第一句抛出具体数字' },
    { name: '改过的', rule: '我改了措辞' },
  ]
  const ledger = ledgerFor([{ ...rules[0], origin: 'distilled', evidence: '原文两处', support: 3 }])
  const merged = applyLedger(rules, ledger)
  assert.equal(merged[0].origin, 'distilled')
  assert.equal(merged[0].evidence, '原文两处')
  assert.equal(merged[1].origin, 'manual')
  assert.equal(merged[1].evidence, '')
})

test('账本坏了返回 null：调用方保留原文件，不拿空账本覆盖', () => {
  assert.equal(parseLedger('{ 不是 json'), null)
  assert.equal(parseLedger('null'), null)
  assert.deepEqual(parseLedger('{"rules": []}'), emptyLedger())
})

test('写回散文前把正文压成一行：多行规则不会被下一次解析截断', () => {
  assert.equal(ruleToLine({ name: ' 先给数字 ', rule: '第一句\n  第二句' }), '- **先给数字**:第一句 第二句')
  const rules = parseSkillMd(serializeSkillMd({ rules: [{ name: 'A', rule: '一\n二' }] })).rules
  assert.deepEqual(rules.map(r => r.rule), ['一 二'])
})

test('旧格式行尾的依据读进证据，不静默丢掉', () => {
  const [rule] = parseSkillMd('---\nname: x\n---\n\n- [硬规则·置信度高] **先承认**:先说对方的合理处 依据:三篇里都这么开头\n').rules
  assert.equal(rule.rule, '先说对方的合理处')
  assert.equal(rule.evidence, '三篇里都这么开头')
})

test('关联键归一化空白：粘贴时多一个空格不会丢证据', () => {
  assert.equal(ruleKey({ name: ' 先给数字 ', rule: '第一句  抛出具体数字' }), '先给数字: 第一句 抛出具体数字')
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

test('SKILL.md 里手写的散文往返：写回时还在，也不会被当成规则', () => {
  const rules = [{ name: '先给数字', rule: '第一句抛出具体数字', status: 'active' }]
  const prose = ['## 我自己的补充', '写科普时少用感叹号。', '引用别人的判断要给出来源。']
  const text = serializeSkillMd({ description: '描述', rules, prose })
  const back = parseSkillMd(text)
  assert.deepEqual(back.prose, prose)
  assert.deepEqual(back.rules.map(r => r.name), ['先给数字'])
})

test('风格 md 里手写的散文往返：字段与散文各归各位', () => {
  const style = {
    id: 'st_p', name: '我的风格', icon: 'pen', preset: false, sample: false,
    summary: '整体', tone: '', sentences: '', opening: '', structure: '', logic: '',
    story: '', flow: '', words: [], avoid: [], samples: [],
  }
  const prose = ['旅行稿先写地点。', '别用「绝美」这种词。']
  const back = parseStyleMd(serializeStyleMd({ ...style, prose }))
  assert.deepEqual(back.prose, prose)
  assert.equal(back.summary, '整体')
})
