import test from 'node:test'
import assert from 'node:assert/strict'
import { DISTILL_DESCRIPTION, DISTILL_NAME, distillBody } from '../src/distill-skill.js'
import { CRAFT_DESCRIPTION, CRAFT_NAME } from '../src/craft-skill.js'

test('从作品提炼按指针读取稿件与会话，并标识材料缺失', () => {
  const body = distillBody()
  assert.equal(DISTILL_NAME, 'writing-desk-distill')
  assert.match(body, /writing_desk_style_material/)
  assert.match(body, /workIds 取签名括号里的 ID/)
  assert.match(body, /目标未知/)
  assert.match(body, /没有读到的材料说明缺失|读不到的材料说明缺失/)
  assert.match(body, /\[文件\]/)
})

test('候选规则依赖可复核证据，并按作品而非稿件数计算支持', () => {
  const body = distillBody()
  assert.match(body, /可定位的观察/)
  assert.match(body, /两处作者原文/)
  assert.match(body, /作品、稿件或对话位置并逐字摘录/)
  assert.match(body, /support.*独立作品数/)
  assert.match(body, /平台专属结构.*不自动成为全局规则/)
  assert.match(body, /事实底稿.*不作风格证据/)
})

test('提炼只保存候选，列出缺证项并等待作者决定是否接受', () => {
  const body = distillBody()
  assert.match(body, /writing_desk_add_rule/)
  assert.match(body, /writing_desk_add_style/)
  assert.match(body, /activate=false/)
  assert.match(body, /候选不会改变已生效风格/)
  assert.match(body, /证据不足未保存的项/)
  assert.match(body, /接受与切换由作者决定/)
})

test('带已有风格 ID 时只提出有证据支持的字段迭代', () => {
  const body = distillBody()
  assert.match(body, /st- 开头的 ID/)
  assert.match(body, /传给 `styleId`/)
  assert.match(body, /没写到的字段留原样/)
  assert.match(body, /只有明确推翻的旧项才移除/)
  assert.match(body, /迭代涉及的字段/)
})

test('主入口与提炼技能提供独立调用路径', () => {
  assert.match(DISTILL_DESCRIPTION, /提炼腔调/)
  assert.match(DISTILL_DESCRIPTION, /写法|作品/)
  assert.match(DISTILL_DESCRIPTION, /writing-desk-rules/)
  assert.match(CRAFT_DESCRIPTION, /稿件状态/)
  assert.match(CRAFT_DESCRIPTION, /writing-desk-rules/)
  assert.notEqual(CRAFT_NAME, DISTILL_NAME)
  assert.ok(DISTILL_DESCRIPTION.length <= 160)
})
