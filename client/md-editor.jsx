// 文章正文与风格/规则源文件共用的 Markdown 输入 + 实时渲染件。
import React from 'react'
import css from './md-editor.css'
import { renderMarkdown } from './util.js'

export function MarkdownSource({ value = '', onChange, placeholder, ariaLabel, className = '', ...rest }) {
  return (
    <textarea className={className} value={value} aria-label={ariaLabel} placeholder={placeholder}
      onChange={event => onChange?.(event.target.value)} spellCheck={false} {...rest} />
  )
}

export function MarkdownPreview({ value = '', className = '' }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: renderMarkdown(value) }} />
}

/** 左右分栏：左写右渲染，没有「原文/预览」切换。 */
export function MarkdownEditorPane({ value = '', onChange, placeholder, ariaLabel, className = '', sourceClass = '', previewClass = '', footer = null, preview = null }) {
  return (
    <div className={`md-md-editor ${className}`}>
      <style>{css}</style>
      <div className="md-md-editor-side">
        <MarkdownSource value={value} onChange={onChange} placeholder={placeholder} ariaLabel={ariaLabel} className={`md-md-editor-source ${sourceClass}`} />
        {footer}
      </div>
      <div className={`md-md-editor-side md-md-editor-preview ${previewClass}`}>
        {preview ?? <MarkdownPreview value={value} className="md-md-editor-render" />}
      </div>
    </div>
  )
}
