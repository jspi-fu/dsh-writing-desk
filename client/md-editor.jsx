import React from 'react'
import { renderMarkdown } from './util.js'

export function MarkdownPreview({ value = '', className = '' }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: renderMarkdown(value) }} />
}
