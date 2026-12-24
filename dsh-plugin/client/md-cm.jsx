import React, { useEffect, useRef, useState } from 'react'
import css from './md-cm.css'
import { FENCE, fenceIndex, fenceOpenBefore } from './fence-state.js'
import { Annotation, Compartment, EditorState, Facet, RangeSetBuilder } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, drawSelection, highlightActiveLine, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'

const forceRefresh = Annotation.define()
const externalSync = Annotation.define()

const HEADING = /^(#{1,6}) /
const QUOTE = /^(>\s?)/
const BULLET = /^(\s*)[-*+]\s/
const ORDERED = /^\s*\d+\.\s/
const FRONTMATTER_EDGE = /^---\s*$/
const FRONTMATTER_LIMIT = 100

const sourceMode = Facet.define({ combine: values => values[values.length - 1] ?? false })

const RANK_LINE = 0
const RANK_REPLACE = 1
const RANK_MARK = 2

const HIDDEN = Decoration.replace({})

const headingLines = [null, 1, 2, 3, 4, 5, 6].map(level => (level ? Decoration.line({ class: `cm-md-h${level}` }) : null))
const QUOTE_LINE = Decoration.line({ class: 'cm-md-quote' })
const FENCE_LINE = Decoration.line({ class: 'cm-md-fence' })
const FENCE_MARK_LINE = Decoration.line({ class: 'cm-md-fence cm-md-fence-mark' })
const FRONTMATTER_LINE = Decoration.line({ class: 'cm-md-frontmatter' })
const TABLE_LINE = Decoration.line({ class: 'cm-md-table' })
const ORDERED_LINE = Decoration.line({ class: 'cm-md-li' })
const RAW_LINE = Decoration.line({ class: 'cm-md-raw' })
const STRONG_MARK = Decoration.mark({ class: 'cm-md-strong' })
const EM_MARK = Decoration.mark({ class: 'cm-md-em' })
const CODE_MARK = Decoration.mark({ class: 'cm-md-code' })
const LINK_MARK = Decoration.mark({ class: 'cm-md-link' })

const bulletLines = new Map()

function bulletLine(indent) {
  let deco = bulletLines.get(indent)
  if (!deco) {
    deco = Decoration.line({ class: 'cm-md-li cm-md-li-ul', attributes: { style: `--md-li-indent:${indent}ch` } })
    bulletLines.set(indent, deco)
  }
  return deco
}

function isFree(used, from, to) {
  for (let i = from; i < to; i++) if (used[i]) return false
  return true
}

function findFrontmatterEnd(state) {
  if (state.doc.lines < 2 || !FRONTMATTER_EDGE.test(state.doc.line(1).text)) return 0
  const last = Math.min(state.doc.lines, FRONTMATTER_LIMIT)
  for (let number = 2; number <= last; number++) {
    if (FRONTMATTER_EDGE.test(state.doc.line(number).text)) return number
  }
  return 0
}

function addInline(items, line, source) {
  const text = line.text
  const used = new Uint8Array(text.length)
  const mark = (deco, from, to) => items.push({ from: line.from + from, to: line.from + to, rank: RANK_MARK, deco })
  const hide = source ? () => {} : (from, to) => items.push({ from: line.from + from, to: line.from + to, rank: RANK_REPLACE, deco: HIDDEN })

  const code = /`([^`\n]+)`/g
  for (let match = code.exec(text); match; match = code.exec(text)) {
    const from = match.index
    const to = from + match[0].length
    if (!isFree(used, from, to)) continue
    used.fill(1, from, to)
    hide(from, from + 1)
    mark(CODE_MARK, from + 1, to - 1)
    hide(to - 1, to)
  }

  const link = /(^|[^!])\[([^\]\n]*)\]\(([^)\n]*)\)/g
  for (let match = link.exec(text); match; match = link.exec(text)) {
    const from = match.index + match[1].length
    const to = from + match[0].length - match[1].length
    if (!isFree(used, from, to)) continue
    used.fill(1, from, to)
    if (match[2]) {
      const label = from + 1
      mark(LINK_MARK, label, label + match[2].length)
      hide(label + match[2].length, to)
    } else {
      hide(from, to)
    }
  }

  const boldStar = /\*\*([^*\n]+)\*\*/g
  for (let match = boldStar.exec(text); match; match = boldStar.exec(text)) {
    const from = match.index
    const to = from + match[0].length
    if (!match[1].trim() || !isFree(used, from, to)) continue
    used.fill(1, from, to)
    hide(from, from + 2)
    mark(STRONG_MARK, from + 2, to - 2)
    hide(to - 2, to)
  }

  const boldUnderscore = /__([^_\n]+)__/g
  for (let match = boldUnderscore.exec(text); match; match = boldUnderscore.exec(text)) {
    const from = match.index
    const to = from + match[0].length
    if (!match[1].trim() || !isFree(used, from, to)) continue
    used.fill(1, from, to)
    hide(from, from + 2)
    mark(STRONG_MARK, from + 2, to - 2)
    hide(to - 2, to)
  }

  const em = /(^|[^*])\*([^*\n]+?)\*(?!\*)/g
  for (let match = em.exec(text); match; match = em.exec(text)) {
    const from = match.index + match[1].length
    const to = from + match[0].length - match[1].length
    if (!match[2].trim() || !isFree(used, from, to)) continue
    used.fill(1, from, to)
    hide(from, from + 1)
    mark(EM_MARK, from + 1, to - 1)
    hide(to - 1, to)
  }
}

function addLine(items, line, selection, frontmatterEnd, inFence, source) {
  const text = line.text
  const active = selection.some(range => range.from <= line.to && range.to >= line.from)
  const lineDeco = deco => items.push({ from: line.from, to: line.from, rank: RANK_LINE, deco })
  const hidePrefix = to => items.push({ from: line.from, to: line.from + to, rank: RANK_REPLACE, deco: HIDDEN })

  if (line.number <= frontmatterEnd) {
    lineDeco(FRONTMATTER_LINE)
    if (active) lineDeco(RAW_LINE)
    return
  }

  const fenceMarker = FENCE.test(text)
  if (fenceMarker || inFence) {
    lineDeco(fenceMarker ? FENCE_MARK_LINE : FENCE_LINE)
    if (active) lineDeco(RAW_LINE)
    return
  }

  const heading = HEADING.exec(text)
  const quote = QUOTE.exec(text)
  const bullet = BULLET.exec(text)
  if (heading) {
    lineDeco(headingLines[heading[1].length])
    if (!active && !source) hidePrefix(heading[0].length)
  } else if (quote) {
    lineDeco(QUOTE_LINE)
    if (!active && !source) hidePrefix(quote[0].length)
  } else if (bullet) {
    const indent = bullet[1].length
    lineDeco(bulletLine(indent))
    if (!active && !source) items.push({ from: line.from + indent, to: line.from + indent + 1, rank: RANK_REPLACE, deco: HIDDEN })
  } else if (ORDERED.test(text)) {
    lineDeco(ORDERED_LINE)
  } else if (text.includes('|')) {
    lineDeco(TABLE_LINE)
  }

  if (active && !source) lineDeco(RAW_LINE)
  else addInline(items, line, source)
}

function buildDecorations(view) {
  const state = view.state
  const selection = state.selection.ranges
  const frontmatterEnd = findFrontmatterEnd(state)
  const source = state.facet(sourceMode)
  const items = []

  for (const range of view.visibleRanges) {
    const first = state.doc.lineAt(range.from)
    let inFence = fenceOpenBefore(state, first, frontmatterEnd)
    let pos = range.from
    while (pos <= range.to) {
      const line = state.doc.lineAt(pos)
      addLine(items, line, selection, frontmatterEnd, inFence, source)
      if (line.number > frontmatterEnd && FENCE.test(line.text)) inFence = !inFence
      if (line.to >= state.doc.length) break
      pos = line.to + 1
    }
  }

  items.sort((a, b) => a.from - b.from || a.rank - b.rank)
  const builder = new RangeSetBuilder()
  for (const item of items) builder.add(item.from, item.to, item.deco)
  return builder.finish()
}

class LivePreview {
  constructor(view) {
    this.decorations = buildDecorations(view)
  }

  update(update) {
    if (update.view.composing) {
      this.decorations = this.decorations.map(update.changes)
      return
    }
    const forced = update.transactions.some(tr => tr.annotation(forceRefresh))
    const switched = update.transactions.some(tr => tr.reconfigured)
    if (forced || switched || update.docChanged || update.selectionSet || update.viewportChanged) {
      this.decorations = buildDecorations(update.view)
    }
  }
}

const livePreview = ViewPlugin.fromClass(LivePreview, { decorations: value => value.decorations })

function labelAttributes(label) {
  return EditorView.contentAttributes.of(label ? { 'aria-label': label } : {})
}

export const MarkdownEditorPane = React.forwardRef(function MarkdownEditorPane({ value = '', onChange, placeholder, ariaLabel, onScrollDOM, className = '', minHeight = 320, footer = null, readOnly = false, mode = 'rich' }, ref) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const handleRef = useRef(null)
  const compartmentRef = useRef(null)
  const modeCompartmentRef = useRef(null)
  const composingRef = useRef(false)
  const lastReportedRef = useRef(value ?? '')
  const pendingValueRef = useRef(null)
  // 组合开始时会话接受的正文；结束上报时让保存队列发现组合期间换过的远端基线
  const compositionBaseRef = useRef(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  React.useImperativeHandle(ref, () => (handleRef.current ??= {
    pane: null,
    wrap(before, after = before, placeholder = '') {
      const view = viewRef.current
      if (!view || view.destroyed || view.composing || composingRef.current) return
      const { from, to } = view.state.selection.main
      const selected = view.state.doc.sliceString(from, to)
      const unwrapped = selected.length >= before.length + after.length &&
        selected.startsWith(before) && selected.endsWith(after)
      const inner = unwrapped ? selected.slice(before.length, selected.length - after.length) : (selected || placeholder)
      const insert = unwrapped ? inner : before + inner + after
      view.dispatch({
        changes: { from, to, insert },
        selection: {
          anchor: from + (unwrapped ? 0 : before.length),
          head: from + (unwrapped ? inner.length : before.length + inner.length),
        },
        scrollIntoView: true,
      })
      view.focus()
    },
    line(prefix, strip) {
      const view = viewRef.current
      if (!view || view.destroyed || view.composing || composingRef.current) return
      const { from, to } = view.state.selection.main
      const first = view.state.doc.lineAt(from).number
      const last = view.state.doc.lineAt(to).number
      const changes = []
      for (let n = first; n <= last; n++) {
        const line = view.state.doc.line(n)
        const body = line.text.replace(strip, '')
        const next = prefix + body
        if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
      }
      if (changes.length) view.dispatch({ changes, scrollIntoView: true })
      view.focus()
    },
    insert(text) {
      const view = viewRef.current
      if (!view || view.destroyed) return
      const { from, to } = view.state.selection.main
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        scrollIntoView: true,
      })
      view.focus()
    },
    selection() {
      const view = viewRef.current
      if (!view || view.destroyed) return ''
      const { from, to } = view.state.selection.main
      return from === to ? '' : view.state.doc.sliceString(from, to)
    },
  }), [])

  const [empty, setEmpty] = useState((value ?? '') === '')
  const emptyRef = useRef((value ?? '') === '')
  const setDocEmpty = isEmpty => {
    if (emptyRef.current === isEmpty) return
    emptyRef.current = isEmpty
    setEmpty(isEmpty)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const labelCompartment = new Compartment()
    compartmentRef.current = labelCompartment
    const modeCompartment = new Compartment()
    modeCompartmentRef.current = modeCompartment
    const view = new EditorView({
      state: EditorState.create({
        doc: value ?? '',
        extensions: [
          history(),
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          drawSelection(),
          highlightActiveLine(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.lineWrapping,
          fenceIndex,
          livePreview,
          modeCompartment.of(sourceMode.of(mode === 'source')),
          labelCompartment.of(labelAttributes(ariaLabel)),
          EditorView.updateListener.of(update => {
            if (!update.docChanged) return
            const text = update.state.doc.toString()
            setDocEmpty(text.length === 0)
            if (update.transactions.some(tr => tr.annotation(externalSync))) {
              lastReportedRef.current = text
              return
            }
            if (update.view.composing || composingRef.current) return
            lastReportedRef.current = text
            onChangeRef.current?.(text)
          }),
        ],
      }),
      parent: host,
    })
    viewRef.current = view
    if (handleRef.current) handleRef.current.pane = host
    onScrollDOM?.(view.scrollDOM)

    const content = view.contentDOM
    let frame = 0
    let attempts = 0

    const applyPending = () => {
      const next = pendingValueRef.current
      pendingValueRef.current = null
      if (view.destroyed || next === null || next === view.state.doc.toString()) return
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
        annotations: externalSync.of(true),
      })
      lastReportedRef.current = next
    }

    const flushComposition = () => {
      if (view.destroyed) return
      if (view.composing && attempts++ < 10) {
        frame = requestAnimationFrame(flushComposition)
        return
      }
      const stillComposing = view.composing
      const typed = view.state.doc.toString() !== lastReportedRef.current
      composingRef.current = false
      setDocEmpty(view.state.doc.length === 0)
      if (!stillComposing) {
        if (typed) pendingValueRef.current = null
        else applyPending()
        view.dispatch({ annotations: forceRefresh.of(true) })
      }
      const text = view.state.doc.toString()
      if (text !== lastReportedRef.current) {
        const compositionBase = compositionBaseRef.current
        compositionBaseRef.current = null
        lastReportedRef.current = text
        onChangeRef.current?.(text, { compositionBase })
      }
    }

    const onCompositionStart = () => {
      composingRef.current = true
      compositionBaseRef.current = lastReportedRef.current
      setDocEmpty(false)
    }
    const onCompositionEnd = () => {
      attempts = 0
      frame = requestAnimationFrame(flushComposition)
    }

    content.addEventListener('compositionstart', onCompositionStart)
    content.addEventListener('compositionend', onCompositionEnd)

    return () => {
      cancelAnimationFrame(frame)
      content.removeEventListener('compositionstart', onCompositionStart)
      content.removeEventListener('compositionend', onCompositionEnd)
      onScrollDOM?.(null)
      view.destroy()
      viewRef.current = null
      compartmentRef.current = null
      modeCompartmentRef.current = null
      composingRef.current = false
    }
  }, [])

  useEffect(() => {
    const view = viewRef.current
    const compartment = modeCompartmentRef.current
    if (!view || !compartment) return
    view.dispatch({ effects: compartment.reconfigure(sourceMode.of(mode === 'source')) })
  }, [mode])

  useEffect(() => {
    const view = viewRef.current
    const compartment = compartmentRef.current
    if (!view || !compartment) return
    view.dispatch({ effects: compartment.reconfigure(labelAttributes(ariaLabel)) })
  }, [ariaLabel])

  useEffect(() => {
    const view = viewRef.current
    if (!view || view.destroyed) return
    const next = value ?? ''
    if (view.composing || composingRef.current) { pendingValueRef.current = next; return }
    pendingValueRef.current = null
    if (next === view.state.doc.toString()) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
      annotations: externalSync.of(true),
    })
  }, [value])

  const showPlaceholder = empty && Boolean(placeholder)
  return (
    <div className={`md-cm-pane ${className}`}>
      <style>{css}</style>
      <div className="md-cm-host" ref={hostRef} style={{ minHeight }}>
        {showPlaceholder ? <div className="md-cm-placeholder" aria-hidden="true">{placeholder}</div> : null}
      </div>
      {footer}
    </div>
  )
})
