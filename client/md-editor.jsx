// 作品版式预览用的 Markdown 渲染件。
// 正文编辑本身走 md-cm.jsx 的同一编辑区（即写即渲染），这里只负责「把整篇按版式摊开看」。
import React from 'react'
import { renderMarkdown } from './util.js'

export function MarkdownPreview({ value = '', className = '' }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: renderMarkdown(value) }} />
}
