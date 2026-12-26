import React from 'react'
import { createPortal } from 'react-dom'
import {
  Archive, ArrowUp, ArrowUpDown, ArrowUpRight, Baby, Bold, BookOpen, Briefcase, Calendar, ChartLine, Check,
  ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Clock, Code, Copy, Cpu, Film, Filter, Flame,
  FileText, Folder, GitBranch, Heading1, Heading2, Heading3, Image, Italic, Lamp, LayoutDashboard, LayoutGrid,
  Lightbulb, Link2, List, ListTodo, MapPin, Monitor, Moon, Palette, MoreHorizontal, Newspaper, Pause,
  Pen, Pencil, Plane, Play, Plus, RefreshCw, Save, Search, Settings, Shirt, Shuffle, Smartphone,
  Send, Sparkles, Star, Strikethrough, TextQuote, Trash2, Utensils, Upload, Video, Wrench, X, Zap,
} from 'lucide-react'
import { closeMenu, openMenu, retryToast, setDesk, undo, useDesk } from './desk.js'
import { t } from './i18n.js'
import { matchPick, movePick, pickCommit, pickHint, PICK_LIMIT } from './pick-create.js'
import { attachTooltips } from './tooltip.js'
import tooltipCss from './tooltip.css'

const LUCIDE = {
  plus: Plus,
  close: X,
  send: Send,
  check: Check,
  chevL: ChevronLeft,
  chevR: ChevronRight,
  chevD: ChevronDown,
  search: Search,
  scatter: LayoutGrid,
  wall: LayoutDashboard,
  spark: Sparkles,
  pen: Pen,
  film: Film,
  branch: GitBranch,
  trash: Trash2,
  link: Link2,
  copy: Copy,
  upload: Upload,
  calendar: Calendar,
  play: Play,
  pause: Pause,
  bolt: Zap,
  refresh: RefreshCw,
  edit: Pencil,
  upRight: ArrowUpRight,
  image: Image,
  palette: Palette,
  clock: Clock,
  save: Save,
  folder: Folder,
  archive: Archive,
  more: MoreHorizontal,
  bold: Bold,
  italic: Italic,
  strike: Strikethrough,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  quote: TextQuote,
  code: Code,
  list: List,
  task: ListTodo,
  monitor: Monitor,
  filter: Filter,
  sort: ArrowUpDown,
  gear: Settings,
  shuffle: Shuffle,
  cpu: Cpu,
  smartphone: Smartphone,
  plane: Plane,
  utensils: Utensils,
  clapperboard: Clapperboard,
  lamp: Lamp,
  'book-open': BookOpen,
  'file-text': FileText,
  briefcase: Briefcase,
  wrench: Wrench,
  'chart-line': ChartLine,
  sparkles: Sparkles,
  shirt: Shirt,
  moon: Moon,
  baby: Baby,
  newspaper: Newspaper,
  'map-pin': MapPin,
  video: Video,
  lightbulb: Lightbulb,
  star: Star,
  flame: Flame,
}

export const ICON_NAMES = Object.keys(LUCIDE)

export const STYLE_ICON_NAMES = [
  'baby', 'pen', 'book-open', 'briefcase', 'calendar', 'chart-line', 'clapperboard', 'clock', 'cpu',
  'flame', 'folder', 'image', 'lamp', 'lightbulb', 'link', 'map-pin', 'moon', 'newspaper',
  'plane', 'shirt', 'smartphone', 'spark', 'sparkles', 'star', 'utensils', 'video', 'wrench',
]

export function Icon({ name, size = 16, className, fill = false, strokeWidth = 1.7, ...rest }) {
  const C = LUCIDE[name]
  if (!C) return null
  const paint = fill ? { fill: 'currentColor', stroke: 'none' } : {}
  const hidden = rest['aria-label'] ? {} : { 'aria-hidden': 'true' }
  return <C size={size} strokeWidth={strokeWidth} className={className} {...hidden} {...paint} {...rest} />
}

const PORTAL_SCOPE = React.createContext(null)

export function PortalScope({ scopeRef, children }) {
  return <PORTAL_SCOPE.Provider value={scopeRef}>{children}</PORTAL_SCOPE.Provider>
}

export function TooltipLayer({ scopeRef }) {
  const layerRef = React.useRef(null)
  const controller = React.useRef(null)
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    if (!scopeRef.current || !layerRef.current) return undefined
    const tooltips = attachTooltips(scopeRef.current, layerRef.current, setOpen)
    controller.current = tooltips
    return () => { controller.current = null; tooltips.dispose() }
  }, [scopeRef])
  useEscapeLayer(event => { event.preventDefault(); controller.current?.dismiss() }, open)
  return <><style>{tooltipCss}</style><div ref={layerRef} className="md-tooltip-layer" /></>
}

export function IconButton({ icon, label, onClick, active, tone, size = 16, className = '', title, tooltip = title ?? label, disabled, disabledReason, ...rest }) {
  return (
    <button type="button" className={`md-icon-btn ${active ? 'is-active' : ''} ${tone ? `is-${tone}` : ''} ${className}`} aria-label={label} data-tooltip={disabled && disabledReason ? disabledReason : tooltip}
      disabled={disabled && !disabledReason} aria-disabled={disabled && disabledReason ? true : undefined}
      onClick={event => { if (disabled) { event.preventDefault(); event.stopPropagation(); return } onClick?.(event) }} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}

export function openMenuAt(event, items, align = 'end') {
  event.preventDefault()
  event.stopPropagation()
  const el = event.currentTarget
  const root = el?.closest?.('.md-root')?.getBoundingClientRect()
  const rect = el?.getBoundingClientRect?.()
  const originX = root?.left ?? 0
  const originY = root?.top ?? 0
  const anchor = rect
    ? {
        left: Math.round(rect.left - originX),
        right: Math.round(rect.right - originX),
        top: Math.round(rect.top - originY),
        bottom: Math.round(rect.bottom - originY),
      }
    : null
  openMenu({
    x: Math.round((event.clientX || rect?.left || 0) - originX),
    y: Math.round((event.clientY || rect?.bottom || 0) - originY),
    anchor,
    align,
  }, items)
}

export function Menu() {
  const menu = useDesk(s => s.menu)
  const ref = React.useRef(null)
  useEscapeLayer(() => closeMenu(), Boolean(menu))
  React.useEffect(() => {
    if (!menu) return undefined
    const onPointerDown = event => { if (!ref.current?.contains(event.target)) closeMenu() }
    const onFocusIn = event => { if (!ref.current?.contains(event.target)) closeMenu() }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('resize', closeMenu)
    window.addEventListener('wheel', closeMenu, true)
    ref.current?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('resize', closeMenu)
      window.removeEventListener('wheel', closeMenu, true)
    }
  }, [menu])
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || !menu) return
    const root = el.closest('.md-root')?.getBoundingClientRect()
    const maxX = (root?.width ?? window.innerWidth) - el.offsetWidth - 8
    const maxY = (root?.height ?? window.innerHeight) - el.offsetHeight - 8
    let x = menu.x
    let y = menu.y
    if (menu.anchor) {
      x = menu.align === 'start' ? menu.anchor.left : menu.anchor.right - el.offsetWidth
      y = menu.anchor.bottom + 6
      if (y + el.offsetHeight > maxY) y = menu.anchor.top - el.offsetHeight - 6
    }
    el.style.left = `${Math.max(8, Math.min(x, Math.max(8, maxX)))}px`
    el.style.top = `${Math.max(8, Math.min(y, Math.max(8, maxY)))}px`
  }, [menu])
  if (!menu) return null
  return (
    <div className="md-menu" role="menu" ref={ref} style={{ left: menu.x, top: menu.y }}>
      {menu.items.map(item => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={item.danger ? 'is-danger' : ''}
          onClick={() => { if (item.disabled) return; closeMenu(); item.onSelect() }}
        >
          {item.icon ? <Icon name={item.icon} size={14} /> : null}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Segmented({ value, options, onChange, label }) {  return (
    <div className="md-seg" role="radiogroup" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={value === option.value ? 'is-on' : ''} onClick={() => onChange(option.value)} data-tooltip={option.title} aria-label={option.label ?? option.title}>
          {option.icon ? <Icon name={option.icon} size={15} /> : null}
          {option.label ? <span>{option.label}</span> : null}
        </button>
      ))}
    </div>
  )
}

let pickSeq = 0

function pickHintText(hint) {
  if (!hint) return ''
  if (hint.kind === 'choose') return t('回车 选择「{name}」', { name: hint.name })
  if (hint.kind === 'reuse') return t('回车 使用「{name}」', { name: hint.name })
  if (hint.kind === 'create') return t('回车 创建「{name}」', { name: hint.name })
  return t('回车自动创建')
}

export function PickCreateField({
  value, onChange, onCommit, candidates = [], nameOf = row => row, keyOf,
  renderOption, exclude = [], placeholder, disabled = false, className = '',
  maxLength, limit = PICK_LIMIT, commitKeys = [], onEmptyBackspace,
}) {
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  const [box, setBox] = React.useState(null)
  const inputRef = React.useRef(null)
  const original = React.useRef(value)
  const idRef = React.useRef(null)
  if (!idRef.current) idRef.current = `md-pick-${++pickSeq}`
  const listId = idRef.current

  const place = React.useCallback(() => {
    const el = inputRef.current
    if (!el || typeof el.getBoundingClientRect !== 'function') return
    const r = el.getBoundingClientRect()
    const room = window.innerHeight - r.bottom
    const up = room < 190 && r.top > room
    setBox({
      left: r.left,
      width: Math.max(r.width, 180),
      top: up ? undefined : r.bottom + 5,
      bottom: up ? window.innerHeight - r.top + 5 : undefined,
      maxHeight: Math.max(110, Math.min(224, (up ? r.top : room) - 16)),
    })
  }, [])
  React.useEffect(() => {
    if (!open) return undefined
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  const matched = React.useMemo(
    () => matchPick(value, candidates, { nameOf, exclude, limit }),
    [value, candidates, nameOf, exclude, limit],
  )
  const decision = pickCommit(value, matched, active, nameOf)
  const hint = open ? pickHint(decision, matched.length > 0) : null

  useEscapeLayer(() => {
    onChange(original.current)
    setOpen(false)
    setActive(-1)
  }, open)

  const commit = (next) => {
    setOpen(false)
    setActive(-1)
    onCommit(next)
  }
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActive(movePick(active, matched.length, 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActive(movePick(active, matched.length, -1))
      return
    }
    if (event.key === 'Enter' || commitKeys.includes(event.key)) {
      event.preventDefault()
      commit(pickCommit(value, matched, active, nameOf))
      return
    }
    if (event.key === 'Backspace' && !value && onEmptyBackspace) onEmptyBackspace()
  }
  const onBlur = () => {
    if (value.trim()) commit(pickCommit(value, matched, active, nameOf))
    else { setOpen(false); setActive(-1) }
  }

  return (
    <div className={`md-pick ${className}`.trim()}>
      <input
        ref={inputRef}
        value={value}
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onFocus={() => { original.current = value; setOpen(true); place() }}
        onChange={event => { onChange(event.target.value); setActive(-1); setOpen(true) }}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {open && box && (matched.length || hint) ? (
        <div className="md-pick-list" id={listId} role="listbox"
          style={{ position: 'fixed', left: box.left, width: box.width, top: box.top, bottom: box.bottom, maxHeight: box.maxHeight }}>
          {matched.map((row, index) => (
            <button
              type="button"
              key={keyOf ? keyOf(row) : nameOf(row)}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`md-pick-option ${index === active ? 'is-on' : ''}`}
              onMouseDown={event => event.preventDefault()}
              onClick={() => commit({ kind: 'pick', item: row, name: String(nameOf(row) ?? '') })}
            >
              {renderOption ? renderOption(row) : nameOf(row)}
            </button>
          ))}
          {hint ? <div className="md-pick-hint">{pickHintText(hint)}</div> : null}
        </div>
      ) : null}
    </div>
  )
}

const ESCAPE_LAYERS = []
export function useEscapeLayer(handler, enabled = true) {
  const ref = React.useRef(handler)
  ref.current = handler
  React.useEffect(() => {
    if (!enabled) return undefined
    const layer = (event) => ref.current(event)
    ESCAPE_LAYERS.push(layer)
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (ESCAPE_LAYERS[ESCAPE_LAYERS.length - 1] !== layer) return
      event.stopImmediatePropagation()
      layer(event)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      const at = ESCAPE_LAYERS.indexOf(layer)
      if (at >= 0) ESCAPE_LAYERS.splice(at, 1)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [enabled])
}

function ConfirmDiscard({ onConfirm, onCancel }) {
  useEscapeLayer(onCancel)
  return (
    <div className="md-dialog-mask is-confirm" onPointerDown={event => { if (event.target === event.currentTarget) onCancel() }}>
      <div className="md-dialog is-confirm" role="alertdialog" aria-modal="true" aria-label={t('放弃未保存的修改？')}>
        <div className="md-dialog-head"><h2>{t('放弃未保存的修改？')}</h2></div>
        <div className="md-form">
          <p>{t('这些内容还没有保存，关掉后不会保留。')}</p>
          <div className="md-form-foot">
            <span className="md-grow" />
            <button type="button" className="md-btn" onClick={onCancel}>{t('继续编辑')}</button>
            <button type="button" className="md-btn is-danger" onClick={onConfirm}>{t('放弃修改')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ConfirmAction({ title, message, confirmLabel, danger = false, onConfirm, onClose }) {
  return (
    <Dialog title={title} onClose={onClose} tier="confirm">
      <div className="md-form">
        <p>{message}</p>
        <div className="md-form-foot">
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
          <button type="button" className={`md-btn ${danger ? 'is-danger' : 'is-primary'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </Dialog>
  )
}

export function Dialog({ title, onClose, children, width = 440, className = '', dirty = false, tier = '' }) {
  const ref = React.useRef(null)
  const [confirming, setConfirming] = React.useState(false)
  const scope = React.useContext(PORTAL_SCOPE)
  const host = scope?.current ?? null
  const close = React.useRef(onClose)
  close.current = onClose
  const requestClose = () => dirty ? setConfirming(true) : close.current()
  useEscapeLayer(requestClose)
  React.useLayoutEffect(() => {
    const body = ref.current
    if (!body) return
    const doc = body.ownerDocument
    const opener = doc.activeElement
    const first = body.querySelector('[autofocus]') ?? body.querySelector('.md-dialog-head ~ * input, .md-dialog-head ~ * textarea, .md-dialog-head ~ * select') ?? body.querySelector('.md-dialog-head ~ * button, .md-dialog-head button')
    first?.focus()
    return () => {
      if (opener?.isConnected && (doc.activeElement === doc.body || body.contains(doc.activeElement))) opener.focus?.({ preventScroll: true })
    }
  }, [])
  const layer = node => host ? createPortal(node, host) : node
  const mask = (
    <div className={`md-dialog-mask${tier ? ` is-${tier}` : ''}`} onPointerDown={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <div className={`md-dialog ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title} style={{ width }} ref={ref}>
        <div className="md-dialog-head">
          <h2>{title}</h2>
          <IconButton icon="close" label={t('关闭')} onClick={requestClose} />
        </div>
        {children}
      </div>
    </div>
  )
  return (
    <>
      {layer(mask)}
      {confirming ? layer(<ConfirmDiscard onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); close.current() }} />) : null}
    </>
  )
}

export function FormDialog() {
  const dialog = useDesk(s => s.dialog)
  const [values, setValues] = React.useState({})
  React.useEffect(() => {
    if (dialog) setValues(dialog.initial ?? {})
  }, [dialog])
  if (!dialog) return null
  const close = () => setDesk({ dialog: null })
  const dirty = JSON.stringify(values) !== JSON.stringify(dialog.initial ?? {})
  const submit = (event) => {
    event.preventDefault()
    dialog.onSubmit(values)
    close()
  }
  return (
    <Dialog title={dialog.title} onClose={close} dirty={dirty}>
      <form onSubmit={submit} className="md-form">
        {dialog.fields.map((field) => {
          if (field.type === 'hidden') return <p key={field.name} className="md-muted">{field.label}</p>
          if (field.type === 'checkbox') {
            return (
              <label key={field.name} className="md-check">
                <input type="checkbox" checked={Boolean(values[field.name])} onChange={e => setValues(v => ({ ...v, [field.name]: e.target.checked }))} />
                <span>{field.label}</span>
              </label>
            )
          }
          return (
            <label key={field.name} className="md-field">
              <span>{field.label}</span>
              {field.type === 'textarea' ? (
                <textarea rows={field.rows ?? 3} value={values[field.name] ?? ''} placeholder={field.placeholder} required={field.required} onChange={e => setValues(v => ({ ...v, [field.name]: e.target.value }))} />
              ) : field.type === 'select' ? (
                <select value={values[field.name] ?? ''} required={field.required} onChange={e => setValues(v => ({ ...v, [field.name]: e.target.value }))}>
                  {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              ) : (
                <input type={field.type ?? 'text'} value={values[field.name] ?? ''} placeholder={field.placeholder} required={field.required} onChange={e => setValues(v => ({ ...v, [field.name]: e.target.value }))} />
              )}
              {field.hint ? <small>{field.hint}</small> : null}
            </label>
          )
        })}
        <div className="md-form-foot">
          {dialog.onDelete ? <button type="button" className="md-btn is-danger" onClick={() => { dialog.onDelete(); close() }}>{t('删除')}</button> : null}
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={close}>{t('取消')}</button>
          <button type="submit" className={`md-btn ${dialog.danger ? 'is-danger' : 'is-primary'}`}>{dialog.submitLabel ?? t('保存')}</button>
        </div>
      </form>
    </Dialog>
  )
}

export function Toast() {
  const toast = useDesk(s => s.toast)
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => setBusy(false), [toast?.key])
  if (!toast) return null
  const retry = async () => {
    if (!toast.retry || busy) return
    setBusy(true)
    try {
      await retryToast(toast)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div key={toast.key} className={`md-toast ${toast.error ? 'is-error' : ''}`} role={toast.error ? 'alert' : 'status'}>
      {toast.undo ? <Icon name="check" size={14} /> : null}
      <span>{toast.text}</span>
      {toast.undo ? <button type="button" onClick={undo}>{t('撤销')}</button> : null}
      {toast.error && toast.details?.length > 0 ? (
        <details className="md-toast-details">
          <summary>{t('查看全部')}</summary>
          <ul>{toast.details.map((row, index) => <li key={index}>{row}</li>)}</ul>
        </details>
      ) : null}
      {toast.retry ? <button type="button" disabled={busy} onClick={retry}>{busy ? t('重试中…') : t('重试')}</button> : null}
      {toast.error ? <button type="button" className="md-toast-close" aria-label={t('关闭')} onClick={() => setDesk({ toast: null })}><Icon name="close" size={13} /></button> : null}
    </div>
  )
}
