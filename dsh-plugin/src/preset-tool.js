import { readTool } from './tools/read.js'
import { writeTool } from './tools/write.js'
import { addRuleTool, addStyleTool } from './tools/proposals.js'
import { styleMaterialTool } from './tools/style-material.js'

export const name = 'writing-desk-tools'

export const inject = ['tools', 'writingDesk']

export function apply(ctx) {
  const desk = ctx.get('writingDesk')
  if (!desk) throw new Error('writingDesk 服务不可用:创作模式工具需要宿主工作台提供 Store')
  ctx.tools.register(readTool(desk))
  ctx.tools.register(writeTool(desk))
  ctx.tools.register(addRuleTool(desk))
  ctx.tools.register(addStyleTool(desk))
  ctx.tools.register(styleMaterialTool(desk, () => ctx.get('sessionQuery')))
}
