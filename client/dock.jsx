import React from 'react'
import { addReferenceToCurrentSession, endRefDrag, registerDockRect, setComposer } from './session-link.js'
import { t, useLang } from './i18n.js'
import css from './dock.css'


function zoneRectOf(dock, surface) {
  if (!dock) return null
  const own = unionRect(dock.getBoundingClientRect(), surface ? surface.getBoundingClientRect() : dock.getBoundingClientRect())
  let node = dock.parentElement
  while (node && node !== document.body) {
    if (node.querySelector?.('textarea, input:not([type=hidden]), [contenteditable], [role="textbox"]')) {
      const rect = node.getBoundingClientRect()
      if (rect.height > 0 && rect.height < window.innerHeight * 0.75) return unionRect(own, rect)
    }
    node = node.parentElement
  }
  const reach = Math.min(Math.max(240, (own.height || 4) * 8), window.innerHeight * 0.4, Math.max(own.top, 0))
  return { left: own.left, right: own.right, top: own.top - reach, bottom: own.bottom }
}

function unionRect(a, b) {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

function pointIn(rect, event) {
  return Boolean(rect) && event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom
}

export function DockRail(props) {
  const useInput = props?.useInput
  return typeof useInput === 'function'
    ? <DockRailWithDraft {...props} useInput={useInput} />
    : <DockRailBody {...props} draft={props.input?.draft} />
}

function DockRailWithDraft({ useInput, ...props }) {
  return <DockRailBody {...props} draft={useInput(s => s.draft)} />
}

function DockRailBody({ sessionId, inputActions, draft }) {
  useLang()
  const draftRef = React.useRef(null)
  draftRef.current = draft
  const [phase, setPhase] = React.useState('dormant')
  const refRef = React.useRef(null)
  const elRef = React.useRef(null)
  const surfaceRef = React.useRef(null)

  React.useEffect(() => {
    const releaseComposer = setComposer({
      sessionId,
      getDraft: () => draftRef.current,
      setDraft: inputActions?.setDraft?.bind(inputActions),
      insertQuote: inputActions?.insertQuote?.bind(inputActions),
      captureInsertion: inputActions?.captureInsertion?.bind(inputActions),
      insertText: inputActions?.insertText?.bind(inputActions),
    })
    const releaseRect = registerDockRect(() => zoneRectOf(elRef.current, surfaceRef.current))
    return () => { releaseComposer(); releaseRect() }
  }, [sessionId, inputActions])

  const land = React.useCallback((entries) => {
    return Boolean(addReferenceToCurrentSession(entries))
  }, [])

  React.useEffect(() => {
    const inside = (event) => pointIn(zoneRectOf(elRef.current, surfaceRef.current), event)
    const takeLanding = (ids) => {
      if (!ids) return
      refRef.current = null
      land(ids)
      setPhase('dormant')
    }
    const onDragStart = (event) => { refRef.current = event.detail?.ids ?? null; setPhase('listening') }
    const onDragEnd = () => {
      refRef.current = null
      setPhase('dormant')
    }
    const onPointerUp = (event) => {
      if (phase !== 'listening' && phase !== 'armed') return
      if (!inside(event)) return
      const ids = refRef.current
      endRefDrag()
      takeLanding(ids)
    }
    const onPointerMove = (event) => {
      if (phase !== 'listening' && phase !== 'armed') return
      setPhase(inside(event) ? 'armed' : 'listening')
    }
    const resetHtml5 = () => setPhase(p => (p === 'armed' || p === 'listening' ? 'dormant' : p))
    const onWindowDragOver = (event) => {
      if (!collectDataTransfer(event.dataTransfer, true)) return
      if (pointIn(zoneRectOf(elRef.current, surfaceRef.current), event)) {
        event.preventDefault()
        setPhase('armed')
        return
      }
      setPhase(p => (p === 'dormant' ? 'listening' : p))
    }
    const onWindowDrop = (event) => {
      const refs = collectDataTransfer(event.dataTransfer)
      if (!refs) return
      if (!pointIn(zoneRectOf(elRef.current, surfaceRef.current), event)) return
      event.preventDefault()
      event.stopPropagation()
      takeLanding(refRef.current ?? refs)
    }
    window.addEventListener('wd-ref-dragstart', onDragStart)
    window.addEventListener('wd-ref-dragend', onDragEnd)
    window.addEventListener('dragend', resetHtml5)
    window.addEventListener('drop', onWindowDrop, true)
    window.addEventListener('drop', resetHtml5, true)
    window.addEventListener('dragover', onWindowDragOver, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointermove', onPointerMove, true)
    return () => {
      window.removeEventListener('wd-ref-dragstart', onDragStart)
      window.removeEventListener('wd-ref-dragend', onDragEnd)
      window.removeEventListener('dragend', resetHtml5)
      window.removeEventListener('drop', onWindowDrop, true)
      window.removeEventListener('drop', resetHtml5, true)
      window.removeEventListener('dragover', onWindowDragOver, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointermove', onPointerMove, true)
    }
  }, [phase, land])

  return (
    <>
      <style>{css}</style>
      <div
        ref={elRef}
        className={`md-dock is-${phase}`}
        data-input-dock-entry="writing-desk"
        onDragOver={(event) => {
          if (!collectDataTransfer(event.dataTransfer, true) && !refRef.current) return
          event.preventDefault()
          setPhase('armed')
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return
          setPhase(p => (p === 'armed' ? 'listening' : p))
        }}
      >
        <div ref={surfaceRef} className="md-dock-surface">
          <span className="md-dock-hint">{t('拖到这里，把素材写进对话')}</span>
        </div>
      </div>
    </>
  )
}

function collectDataTransfer(dt, typesOnly = false) {
  if (!dt) return null
  const types = [...(dt.types ?? [])]
  const hasRefs = types.includes('application/x-writing-desk-items')
  const hasItem = types.includes('text/writing-desk-item')
  const hasCapsule = types.includes('text/writing-desk-capsule')
  if (!hasRefs && !hasItem && !hasCapsule) return null
  if (typesOnly) return {}
  let itemIds = []
  if (hasRefs) {
    try {
      const parsed = JSON.parse(dt.getData('application/x-writing-desk-items'))
      if (Array.isArray(parsed)) itemIds = parsed.filter(row => typeof row === 'string')
    } catch {  }
  }
  const rows = (value) => String(value || '').split('\n').map(row => row.trim()).filter(Boolean)
  itemIds = itemIds.concat(rows(dt.getData('text/writing-desk-item')))
  const capsuleIds = rows(dt.getData('text/writing-desk-capsule'))
  return itemIds.length || capsuleIds.length ? { itemIds, capsuleIds } : null
}
