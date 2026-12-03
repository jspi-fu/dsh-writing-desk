// 通用小组件：图标、按钮、对话框、提示。
import React from 'react'
// 图标统一走 lucide-react：只 import 用到的图标，esbuild 会把其余摇掉。
import {
  ArrowUp, ArrowUpDown, ArrowUpRight, Baby, Bold, BookOpen, Briefcase, Calendar, ChartLine, Check,
  ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Clock, Code, Copy, Cpu, Film, Filter, Flame,
  Folder, GitBranch, Heading1, Heading2, Heading3, Image, Italic, Lamp, LayoutDashboard, LayoutGrid,
  Lightbulb, Link2, List, ListTodo, MapPin, Monitor, Moon, Palette, MoreHorizontal, Newspaper, Pause,
  Pen, Pencil, Plane, Play, Plus, RefreshCw, Save, Search, Settings, Shirt, Shuffle, Smartphone,
  Sparkles, Star, Strikethrough, TextQuote, Trash2, Utensils, Upload, Video, Wrench, X, Zap,
} from 'lucide-react'
import { closeMenu, openMenu, retryToast, setDesk, undo, useDesk } from './desk.js'
import { t } from './i18n.js'
import { matchPick, movePick, pickCommit, pickHint, PICK_LIMIT } from './pick-create.js'

// 图标名 → lucide 组件。键名就是原有的 API，全站调用点不用改。
// 上半段是界面在用的名字；下半段给风格预设与分类用，键名本身就是 lucide 名。
const LUCIDE = {
  plus: Plus,
  close: X,
  send: ArrowUp,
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
  more: MoreHorizontal,
  // 格式工具条的字形:线形图标,不用字母/汉字;键名与工具 id 对齐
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
  // 作品编辑器预览栏的「桌面」形态：手机/桌面是一对，成对才有意义
  monitor: Monitor,
  filter: Filter,
  sort: ArrowUpDown,
  gear: Settings,
  // 风格页「换一个」按钮用的 shuffle，调用点已存在，名字收进表里才算配齐。
  shuffle: Shuffle,
  // 风格预设与分类的图标（会写进用户风格文件，所以名字必须真实存在于 lucide）
  cpu: Cpu,
  smartphone: Smartphone,
  plane: Plane,
  utensils: Utensils,
  clapperboard: Clapperboard,
  lamp: Lamp,
  'book-open': BookOpen,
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

// 界面在用的全部图标名（含工具栏别名）；渲染旧数据时用它判断名字是否可解析。
export const ICON_NAMES = Object.keys(LUCIDE)

// 可以作为「风格图标」写进用户 md 的 lucide 名：只收有语义、不指向界面动作的那些。
// 选择器用它，避免把 send/trash/upload 这类动作图标写进用户的风格文件。
export const STYLE_ICON_NAMES = [
  'baby', 'pen', 'book-open', 'briefcase', 'calendar', 'chart-line', 'clapperboard', 'clock', 'cpu',
  'flame', 'folder', 'image', 'lamp', 'lightbulb', 'link', 'map-pin', 'moon', 'newspaper',
  'plane', 'shirt', 'smartphone', 'spark', 'sparkles', 'star', 'utensils', 'video', 'wrench',
]

// strokeWidth 默认 1.7，保持原来自绘图标那种发丝感；颜色照旧由 currentColor 继承。
export function Icon({ name, size = 16, className, fill = false, strokeWidth = 1.7, ...rest }) {
  const C = LUCIDE[name]
  if (!C) return null
  // 旧调用点还有 fill 的写法（卡片上的播放三角），填色时不要描边，和自绘版一致。
  const paint = fill ? { fill: 'currentColor', stroke: 'none' } : {}
  // 图标默认是装饰：旁边通常已有文字或按钮自己的 aria-label，不让读屏逐颗念图标名。
  const hidden = rest['aria-label'] ? {} : { 'aria-hidden': 'true' }
  return <C size={size} strokeWidth={strokeWidth} className={className} {...hidden} {...paint} {...rest} />
}

export function IconButton({ icon, label, onClick, active, tone, size = 16, className = '', ...rest }) {
  return (
    <button type="button" className={`md-icon-btn ${active ? 'is-active' : ''} ${tone ? `is-${tone}` : ''} ${className}`} aria-label={label} title={label} onClick={onClick} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}

// ⋯ 菜单:锚在触发按钮上——优先贴在按钮下方,下方放不下就翻到上方,
// 左右按根容器夹取。这样浮窗既不会盖住按钮本身,也不会被顶部固定条或容器边缘切掉。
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
          className={item.danger ? 'is-danger' : ''}
          onClick={() => { closeMenu(); item.onSelect() }}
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
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={value === option.value ? 'is-on' : ''} onClick={() => onChange(option.value)} title={option.title ?? option.label}>
          {option.icon ? <Icon name={option.icon} size={15} /> : null}
          {option.label ? <span>{option.label}</span> : null}
        </button>
      ))}
    </div>
  )
}

let pickSeq = 0

/** 底部那行弱提示:让「回车会发生什么」在按之前就知道。 */
function pickHintText(hint) {
  if (!hint) return ''
  if (hint.kind === 'choose') return t('回车 选择「{name}」', { name: hint.name })
  if (hint.kind === 'reuse') return t('回车 使用「{name}」', { name: hint.name })
  if (hint.kind === 'create') return t('回车 创建「{name}」', { name: hint.name })
  return t('回车自动创建')
}

/**
 * 输入即检索、上下键切换、回车选已有的或新建(ADR 0030)。标签与风格卡共用。
 * 决定全在 pick-create.js 里,这里只负责键盘/焦点与候选框的呈现。
 */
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

  // 候选框贴着输入框,但用 fixed 定位:对话框自己是滚动容器,absolute 会被裁掉。
  // 下方空间不够时翻到上方,和原生下拉一样。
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

  // Esc 只关候选框并撤销这次输入,不该连整个对话框一起关掉。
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
    // 失焦时还有没确认的字:按回车语义落地,保持标签框原来的「失焦即提交」手感。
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

/**
 * Esc 只归最上面那一层。浮层叠浮层时（发布框叠在作品编辑器上），同一次按键
 * 会同时被两层的 capture 监听器看到——只有层栈能判断谁该响应(审计 2026-11-26 五-4)。
 */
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
      layer()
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
    <Dialog title={title} onClose={onClose}>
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

export function Dialog({ title, onClose, children, width = 440, className = '', dirty = false }) {
  const ref = React.useRef(null)
  const [confirming, setConfirming] = React.useState(false)
  // onClose 每次渲染都可能是新函数；放进 ref，免得每打一个字焦点就被抢走
  const close = React.useRef(onClose)
  close.current = onClose
  const requestClose = () => dirty ? setConfirming(true) : close.current()
  useEscapeLayer(requestClose)
  React.useLayoutEffect(() => {
    const body = ref.current
    if (!body) return
    const doc = body.ownerDocument
    const opener = doc.activeElement
    const first = body.querySelector('.md-dialog-head ~ * input, .md-dialog-head ~ * textarea, .md-dialog-head ~ * select') ?? body.querySelector('.md-dialog-head ~ * button, .md-dialog-head button')
    first?.focus()
    return () => {
      if (opener?.isConnected && (doc.activeElement === doc.body || body.contains(doc.activeElement))) opener.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <>
      <div className="md-dialog-mask" onPointerDown={(event) => { if (event.target === event.currentTarget) requestClose() }}>
        <div className={`md-dialog ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title} style={{ width }} ref={ref}>
          <div className="md-dialog-head">
            <h2>{title}</h2>
            <IconButton icon="close" label={t('关闭')} onClick={requestClose} />
          </div>
          {children}
        </div>
      </div>
      {confirming ? <ConfirmDiscard onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); close.current() }} /> : null}
    </>
  )
}

/** 字段驱动的通用编辑框，风格、规则和数据都用它。 */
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
