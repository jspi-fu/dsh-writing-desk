function bind(editor, doc) {
  const preview = doc.scrollingElement
  const win = doc.defaultView
  let frame = null
  let echo = null
  const sync = (source, target) => {
    if (source === echo?.element && source.scrollTop === echo.top) {
      echo = null
      return
    }
    win.cancelAnimationFrame(frame)
    frame = win.requestAnimationFrame(() => {
      const range = source.scrollHeight - source.clientHeight
      if (range <= 0) return
      target.scrollTop = source.scrollTop / range * (target.scrollHeight - target.clientHeight)
      echo = { element: target, top: target.scrollTop }
    })
  }
  const fromEditor = () => sync(editor, preview)
  const fromPreview = () => sync(preview, editor)
  editor.addEventListener('scroll', fromEditor, { passive: true })
  doc.addEventListener('scroll', fromPreview, { passive: true })
  return () => {
    win.cancelAnimationFrame(frame)
    editor.removeEventListener('scroll', fromEditor)
    doc.removeEventListener('scroll', fromPreview)
  }
}

export function createWorkScroll() {
  let editor, doc, wide, detach
  function connect(nextEditor, nextDoc, nextWide) {
    if (editor === nextEditor && doc === nextDoc && wide === nextWide) return
    detach?.()
    editor = nextEditor
    doc = nextDoc
    wide = nextWide
    detach = wide && editor && doc?.scrollingElement ? bind(editor, doc) : null
  }
  return {
    setEditor: el => connect(el, doc, wide),
    setDocument: document => connect(editor, document, wide),
    setWide: value => connect(editor, doc, value),
  }
}
