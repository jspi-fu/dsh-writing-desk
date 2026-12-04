import test from 'node:test'
import assert from 'node:assert/strict'
import { DISTILL_DESCRIPTION, DISTILL_NAME, distillBody } from '../src/distill-skill.js'
import { CRAFT_DESCRIPTION, CRAFT_NAME } from '../src/craft-skill.js'

test('distill skill 先要材料,并说明哪篇只读到发布稿', () => {
  const body = distillBody()
  assert.equal(DISTILL_NAME, 'writing-desk-distill')
  assert.match(body, /writing_desk_style_material/)
  assert.match(body, /workIds 取签名括号里的 ID/)
  assert.match(body, /只有发布稿没有创作对话时,只用发布稿判断/)
  assert.match(body, /\[文件\]/)
})

test('distill skill 观察在先,三条门槛都在', () => {
  const body = distillBody()
  assert.match(body, /每条候选先写一句观察/)
  assert.match(body, /在哪几篇里反复出现了什么现象/)
  assert.match(body, /「你文风简洁」指不到/)
  assert.match(body, /异质样本/)
  assert.match(body, /每条规则挂两处/)
  assert.match(body, /图片行/)
  assert.match(body, /凑不满两处的,这一条就先不提/)
  assert.match(body, /support 填这个特征出现在几篇样本里,一篇只算一次/)
  assert.match(body, /本次写作的主题、事实、数字、常识不是腔调/)
})

test('distill skill 只写候选,并给出可检验的收尾清单', () => {
  const body = distillBody()
  assert.match(body, /activate 传 false/)
  assert.match(body, /只写「待确认」/)
  assert.match(body, /给一份清单,四件事一件不漏/)
  assert.match(body, /哪些因为证据不足没写成/)
  assert.match(body, /输出止于这份清单/)
  assert.doesNotMatch(body, /evidence 写两处原文,support 写篇数,?observation 写/)
  assert.doesNotMatch(body, /置信度|kind=hard|软范式/)
})

test('distill skill 迭代已有风格卡:只改有证据的字段,不另起一张', () => {
  const body = distillBody()
  assert.match(body, /## 迭代一张卡/)
  assert.match(body, /\[风格卡\]/)
  assert.match(body, /st- 开头的 ID/)
  assert.match(body, /传给 styleId/)
  assert.match(body, /没写到的字段留原样/)
  assert.match(body, /旧条目只有在材料明确推翻时才删/)
  assert.match(body, /这次动了哪几个字段/)
  assert.match(body, /\[风格卡名字\]/)
})

test('三个 skill 的描述互不抢活:各自指路,词不重复', () => {
  assert.match(DISTILL_DESCRIPTION, /提炼腔调/)
  assert.match(DISTILL_DESCRIPTION, /提炼风格|学我的写法|从作品提炼/)
  assert.match(DISTILL_DESCRIPTION, /writing-desk-rules/)
  assert.match(CRAFT_DESCRIPTION, /小红书/)
  assert.match(CRAFT_DESCRIPTION, /writing-desk-rules/)
  assert.notEqual(CRAFT_NAME, DISTILL_NAME)
  assert.ok(DISTILL_DESCRIPTION.length <= 100, '描述是每轮都付的上下文,别写成长句')
})
