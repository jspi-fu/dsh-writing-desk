import React from 'react'
import { dispatchOps, EMPTY_LIST, fetchDispatchTargets, getDesk, pickImageFile, refreshState, setDesk, toast, uploadFile, useDesk } from './desk.js'
import { createTransferBatch, readStyleLink, showTransferFailures, useTransferRetry } from './transfer-batch.js'
import { openStyleSession, openStyleSessionFromWorks } from './session-link.js'
import { WorksPicker, workCandidates } from './works-picker.jsx'
import { t, useLang } from './i18n.js'
import { ConfirmAction, Dialog, Icon, openMenuAt, PickCreateField, Segmented, STYLE_ICON_NAMES } from './ui.jsx'
import { MarkdownEditorPane } from './md-cm.jsx'
import { parseFrontmatter, parseSkillMd, parseStyleMd, ruleKey, serializeFrontmatter, serializeSkillMd, serializeStyleMd, STYLE_BODY_FIELDS } from '../src/skill-package.js'
import styleEditorCss from './style-editor.css'
import { hash } from './util.js'
import { DEFAULT_STYLE_ID, STYLE_TONES, seedPresets } from '../src/style-presets.js'
import { RULE_DESCRIPTION } from '../src/skill-names.js'
import { platformEntries, siteInitial } from './platform-targets.js'
import { PLATFORM_ICON_SRC } from './platform-icons.js'

const EMOJI = /\p{Extended_Pictographic}/u

export function StyleGlyph({ style, size = 18 }) {
  if (typeof style.icon === 'string' && EMOJI.test(style.icon)) return <span aria-hidden="true">{style.icon}</span>
  const name = STYLE_ICON_NAMES.includes(style.icon) ? style.icon : 'pen'
  return <Icon name={name} size={size} />
}

export function styleTone(style) {
  const hit = STYLE_TONES.find(row => row.id === style?.color)
  return hit ?? STYLE_TONES[hash(style?.id ?? style?.name ?? '') % STYLE_TONES.length]
}
const toneVars = style => ({ '--style-tone': styleTone(style).paper })

function veinPaths(count, phase, step = 32) {
  return Array.from({ length: count }, (_, index) => {
    const base = 34 + index * step
    const amp = 22 + index * 4.5
    const points = []
    for (let x = -24; x <= 664; x += 16) {
      const y = base
        + Math.sin(x / 96 + phase + index * 0.4) * amp
        + Math.cos(x / 210 - phase - index * 0.48) * (amp * 0.45)
      points.push(`${points.length ? 'L' : 'M'}${x} ${y.toFixed(1)}`)
    }
    return points.join(' ')
  })
}

const MAX_FILES = 6
const styleName = row => row.name
const EMPTY_PROPOSALS = Object.freeze({})
const EMPTY_OBJECT = Object.freeze({})
const STYLE_PROPOSAL_FIELD_LABELS = {
  name: '风格名', icon: '图标', color: '颜色', platforms: '绑定平台', summary: '整体', tone: '语气', sentences: '句式',
  opening: '开头', structure: '结构', logic: '逻辑', story: '讲述', flow: '衔接',
  words: '常用词', avoid: '绝不要', samples: '样句', prose: '正文',
}

function proposalValue(value) {
  if (Array.isArray(value)) return value.join('、')
  if (value && typeof value === 'object') return JSON.stringify(value)
  return String(value ?? '')
}

export function StyleProposalBand({ proposals, styles, onAccept, onDrop }) {
  const rows = Object.entries(proposals ?? {})
  if (!rows.length) return null
  return (
    <section className="md-style-proposals" aria-label={t('待确认的风格候选')}>
      <div className="md-style-proposals-head">
        <div>
          <h2>{t('待确认的风格候选')} <span className="md-style-count">{rows.length}</span></h2>
          <p>{t('这些风格提案还没有写入风格文件。')}</p>
        </div>
      </div>
      <div className="md-style-proposals-list">
        {rows.map(([id, proposal]) => {
          const fields = Object.entries(proposal?.fields ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '')
          const source = proposal?.styleId ? styles.find(row => row.id === proposal.styleId) : null
          const name = proposal?.fields?.name || source?.name || id
          return (
            <details key={id} className="md-style-proposal" open>
              <summary>
                <span className="md-style-proposal-title">{name}</span>
                <span className="md-style-proposal-kind">{source ? t('迭代候选') : t('新风格候选')}</span>
              </summary>
              <div className="md-style-proposal-body">
                {fields.length ? (
                  <dl className="md-style-proposal-fields">
                    {fields.map(([key, value]) => (
                      <div key={key}>
                        <dt>{t(STYLE_PROPOSAL_FIELD_LABELS[key] ?? key)}</dt>
                        <dd>{proposalValue(value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="md-muted">{t('这份候选没有可查看的字段。')}</p>}
                <div className="md-style-proposal-actions">
                  <button type="button" className="md-style-band-act is-primary" onClick={() => onAccept(id)}>{t('接受')}</button>
                  <button type="button" className="md-style-band-act" onClick={() => onDrop(id)}>{t('不要')}</button>
                </div>
              </div>
            </details>
          )
        })}
      </div>
    </section>
  )
}

export function DistillDialog({ initialTab, initialIds = [], onClose }) {
  const [tab, setTab] = React.useState(initialTab)
  const [text, setText] = React.useState('')
  const [urls, setUrls] = React.useState('')
  const [files, setFiles] = React.useState([])
  const [fileOver, setFileOver] = React.useState(false)
  const works = workCandidates(useDesk(s => s.state?.works ?? EMPTY_LIST))
  const [ids, setIds] = React.useState(() => initialIds.filter(id => works.some(work => work.id === id)).slice(0, 6))
  const styles = useDesk(s => s.state?.styles ?? EMPTY_LIST)
  const mine = styles.filter(row => !row.sample)
  const [styleId, setStyleId] = React.useState('')
  const [name, setName] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const input = React.useRef(null)
  const submitting = React.useRef(false)
  const fileSequence = React.useRef(0)
  const batches = React.useMemo(() => ({ url: createTransferBatch(), text: createTransferBatch() }), [])
  const batch = tab === 'url' ? batches.url : batches.text
  const style = styleId ? { id: styleId, name: styles.find(row => row.id === styleId)?.name ?? '' } : { name }

  const commitStyle = (decision) => {
    if (decision.kind === 'none') { setStyleId(''); setName(''); return }
    if (decision.item) { setStyleId(decision.item.id); setName(decision.item.name ?? '') }
    else { setStyleId(''); setName(decision.name) }
  }

  const pushFiles = (picked) => {
    if (!picked.length || submitting.current) return
    const added = picked.map(file => ({ key: ++fileSequence.current, file }))
    setFiles(list => [...list, ...added].slice(0, MAX_FILES))
  }

  const submit = async (keys) => {
    if (submitting.current) return false
    submitting.current = true
    setBusy(true)
    try {
      if (tab === 'works') {
        if (!ids.length) { toast(t('先勾一篇作品')); return }
        if (await openStyleSessionFromWorks(ids, style)) onClose()
        return
      }
      const links = [...new Set(urls.trim().split(/\s+/).filter(Boolean))].slice(0, 5).map(name => ({ key: name, name }))
      const { completed, failures, pending } = tab === 'url'
        ? await batch.run(links, readStyleLink, keys)
        : await batch.run(files, async row => ({ name: row.file.name, src: (await uploadFile(row.file)).src }), keys)
      if (!batch.resume) return false
      if (failures.length) {
        showTransferFailures(batch, failures)
        return false
      }
      if (pending.length) return true
      const material = tab === 'url' ? completed.map(row => row.value).join('\n\n---\n\n') : text.trim()
      const uploaded = tab === 'text' ? completed.map(row => row.value) : []
      if (await openStyleSession(material, style, uploaded)) onClose()
    } catch (err) {
      toast(err?.message || String(err), { error: true })
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  useTransferRetry(batch, tab !== 'works' ? submit : null)

  const prefilled = React.useRef(ids.length)
  const dirty = Boolean(text || urls || files.length || name || styleId) || ids.length > prefilled.current
  return (
    <Dialog title={t('提炼自己的腔调')} onClose={onClose} width={600} className="md-distill" dirty={dirty}>
      <Segmented value={tab} onChange={value => { if (!submitting.current) setTab(value) }} label={t('提炼方式')}
        options={[
          { value: 'text', label: t('贴内容') },
          { value: 'url', label: t('贴链接') },
          { value: 'works', label: t('从作品提炼') },
        ]} />
      <form className="md-form" onSubmit={event => { event.preventDefault(); void submit() }}>
        {tab === 'text' ? (
          <>
            <label className="md-field">
              <span>{t('内容')}</span>
              <textarea disabled={busy} rows={6} value={text} onChange={e => setText(e.target.value)} placeholder={t('贴几篇你写过的稿子，越多越准。')} />
            </label>
            <button type="button" className={`md-dropzone ${fileOver ? 'is-over' : ''}`}
              onClick={() => input.current?.click()}
              onDragOver={event => { event.preventDefault(); setFileOver(true) }}
              onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFileOver(false) }}
              onDrop={event => { event.preventDefault(); setFileOver(false); pushFiles([...(event.dataTransfer?.files ?? [])]) }}>
              <Icon name="upload" size={18} />
              <span>{t('加上文件，或拖进来')}</span>
              <small>{t('文本类读成正文；其它只把路径交给会话。最多 {n} 个。', { n: MAX_FILES })}</small>
            </button>
            <input ref={input} type="file" hidden multiple onChange={event => { pushFiles([...(event.target.files ?? [])]); event.target.value = '' }} />
            {files.length ? (
              <div className="md-distill-files">
                {files.map((row, index) => (
                  <span key={row.key} className="md-distill-file">
                    <Icon name="folder" size={12} />{row.file.name}
                    <button type="button" disabled={busy} aria-label={t('移除 {name}', { name: row.file.name })} onClick={() => setFiles(list => list.filter((_, i) => i !== index))}><Icon name="close" size={10} /></button>
                  </span>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
        {tab === 'url' ? (
          <label className="md-field">
            <span>{t('链接')}</span>
            <textarea disabled={busy} rows={4} value={urls} onChange={e => setUrls(e.target.value)} placeholder={t('你自己发过的内容链接\n一行一个，最多 5 个')} />
            <small>{t('只读公开页面。需要登录才能看的内容，把文字直接贴进来。')}</small>
          </label>
        ) : null}
        {tab === 'works' ? <WorksPicker works={works} ids={ids} onChange={setIds} /> : null}
        <label className="md-field">
          <span>{t('写进哪张风格卡')}</span>
          <PickCreateField
            value={name}
            onChange={text => { setName(text); setStyleId('') }}
            onCommit={commitStyle}
            candidates={mine}
            nameOf={styleName}
            keyOf={row => row.id}
            placeholder={t('输入即检索，回车新建')}
            maxLength={40}
          />
          <small>{styleId ? t('在这张卡上迭代：只改有新证据的字段，不另起一张。') : t('提炼产出的都是候选卡，用不用由你在风格页定。')}</small>
        </label>
        <div className="md-form-foot">
          <span className="md-grow" />
          <button type="submit" className="md-btn is-primary" disabled={busy}>{busy ? <span className="md-shimmer">{t('正在打开…')}</span> : t('提炼')}</button>
        </div>
      </form>
    </Dialog>
  )
}

function useDragScroll() {
  const ref = React.useRef(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    let down = false
    let moved = false
    let startX = 0
    let startLeft = 0
    const onDown = event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      down = true
      moved = false
      startX = event.clientX
      startLeft = el.scrollLeft
    }
    const onMove = event => {
      if (!down) return
      const dx = event.clientX - startX
      if (Math.abs(dx) > 3) moved = true
      if (moved) el.scrollLeft = startLeft - dx
    }
    const onUp = () => { down = false }
    const onClick = event => { if (moved) { event.preventDefault(); event.stopPropagation(); moved = false } }
    const onWheel = event => {
      if (el.scrollWidth <= el.clientWidth + 1) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      el.scrollLeft += event.deltaY
      event.preventDefault()
    }
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    el.addEventListener('click', onClick, true)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      el.removeEventListener('click', onClick, true)
      el.removeEventListener('wheel', onWheel)
    }
  }, [])
  return ref
}

function PickerRow({ className = '', label, disabled, children }) {
  const ref = useDragScroll()
  const [edges, setEdges] = React.useState({ left: false, right: false })
  const measure = React.useCallback(() => {
    const el = ref.current
    if (!el) return
    setEdges({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    })
  }, [ref])
  React.useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [measure])
  const nudge = direction => {
    ref.current?.scrollBy({ left: direction * 144, behavior: 'smooth' })
  }
  return (
    <div className={`md-picker-shell ${className}`}>
      <button type="button" className={`md-picker-arrow is-left ${edges.left ? '' : 'is-off'}`} aria-label={t('向左浏览')}
        disabled={disabled || !edges.left} onClick={() => nudge(-1)}><Icon name="chevL" size={13} /></button>
      <div ref={ref} className="md-picker-row" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}>
        {children}
      </div>
      <button type="button" className={`md-picker-arrow is-right ${edges.right ? '' : 'is-off'}`} aria-label={t('向右浏览')}
        disabled={disabled || !edges.right} onClick={() => nudge(1)}><Icon name="chevR" size={13} /></button>
    </div>
  )
}

const STYLE_ICON_GRID = [
  'pen', 'book-open', 'newspaper', 'sparkles', 'lightbulb',
  'lamp', 'cpu', 'smartphone', 'chart-line', 'briefcase',
  'calendar', 'clock', 'map-pin', 'plane', 'moon',
  'flame', 'star', 'image', 'video', 'utensils',
]

const STYLE_ICON_LABELS = {
  pen: '笔', 'book-open': '书', newspaper: '报纸', sparkles: '火花', lightbulb: '点子',
  lamp: '灯', cpu: '技术', smartphone: '手机', 'chart-line': '数据', briefcase: '工作',
  calendar: '日历', clock: '时间', 'map-pin': '地点', plane: '旅行', moon: '夜色',
  flame: '热烈', star: '星标', image: '图像', video: '视频', utensils: '生活',
}

function PlatformGlyph({ entry, size = 20, label }) {
  if (entry.icon) {
    return <img className="md-platform-glyph" src={entry.icon} width={size} height={size} alt={label ?? ''}
      aria-hidden={label ? undefined : 'true'} data-tooltip={label} draggable="false" />
  }
  return (
    <span className={`md-platform-glyph is-letter ${entry.kind === 'site' ? 'is-site' : ''}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.46)) }}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'} data-tooltip={label}>
      {siteInitial(entry.name)}
    </span>
  )
}

function bindingEntries(targets, siteIcons, knownSites, styles) {
  return platformEntries(targets, siteIcons, PLATFORM_ICON_SRC, styles, knownSites)
}

function platformStatus(entry, targets) {
  if (entry.connected) return ''
  return entry.state === 'stale' ? t('已失效') : t('未连接')
}

function platformLabel(entry, targets) {
  const status = platformStatus(entry, targets)
  return status ? `${entry.name} · ${status}` : entry.name
}

function PlatformPill({ entry, targets }) {
  const label = platformLabel(entry, targets)
  return (
    <span className={`md-platform-chip ${entry.connected ? '' : 'is-offline'}`} role="img" aria-label={label} data-tooltip={label}>
      <PlatformGlyph entry={entry} size={18} />
    </span>
  )
}

function IconPicker({ value, onChange, disabled }) {
  return (
    <PickerRow className="md-icon-picker" label={t('图标')} disabled={disabled}>
      {STYLE_ICON_GRID.map(name => (
        <button type="button" key={name} role="radio" aria-checked={value === name} aria-label={t(STYLE_ICON_LABELS[name])} data-tooltip={t(STYLE_ICON_LABELS[name])}
          disabled={disabled} className={value === name ? 'is-on' : ''} onClick={() => onChange(name)}><Icon name={name} size={17} /></button>
      ))}
    </PickerRow>
  )
}

function TonePicker({ value, onChange, disabled }) {
  return (
    <PickerRow className="md-tone-picker" label={t('颜色')} disabled={disabled}>
      {STYLE_TONES.map(row => (
        <button type="button" key={row.id} role="radio" aria-checked={value === row.id} aria-label={t(row.name)} data-tooltip={t(row.name)}
          disabled={disabled} className={`md-tone-dot ${value === row.id ? 'is-on' : ''}`} style={{ '--tone': row.paper }} onClick={() => onChange(row.id)} />
      ))}
    </PickerRow>
  )
}

export function StyleSourceDialog({ style, targets, siteIcons, knownSites, onBindings, onClose }) {
  const [source, setSource] = React.useState(() => parseFrontmatter(serializeStyleMd(style)).body.replace(/^\n+/, ''))
  const baseline = React.useRef(serializeStyleMd(style))
  const initialSource = React.useRef(source)
  const [name, setName] = React.useState(style.name || '')
  const [icon, setIcon] = React.useState(style.icon || '')
  const [color, setColor] = React.useState(style.color || styleTone(style).id)
  const [confirm, setConfirm] = React.useState(null)
  const onSource = (text) => setSource(text)
  const dirty = source !== initialSource.current || JSON.stringify([name, icon, color]) !== JSON.stringify([style.name || '', style.icon || '', style.color || styleTone(style).id])
  const entries = React.useMemo(() => bindingEntries(targets, siteIcons, knownSites, [style]), [targets, siteIcons, knownSites, style])
  const platforms = (style.platforms ?? []).map(id => entries.find(entry => entry.id === id)).filter(Boolean)
  const write = () => {
    const full = serializeFrontmatter({
      id: style.id,
      name: name || style.name,
      icon,
      color,
      preset: Boolean(style.preset),
      sample: Boolean(style.sample),
      platforms: style.platforms?.length ? style.platforms.join(',') : undefined,
    }, source)
    const parsed = parseStyleMd(full)
    const payload = { op: 'update_style', id: style.id, name: name || parsed.name || style.name, icon, color }
    for (const key of STYLE_BODY_FIELDS) payload[key] = parsed[key] ?? (Array.isArray(style[key]) ? [] : '')
    payload.prose = parsed.prose ?? []
    dispatchOps([payload], { label: t('修改文风「{name}」', { name: payload.name }) })
    onClose()
  }
  const submit = async () => {
    await refreshState()
    const latest = getDesk().state?.styles?.find(row => row.id === style.id)
    if (latest && serializeStyleMd(latest) !== baseline.current) {
      setConfirm({ title: t('覆盖风格文件？'), message: t('风格文件在别处改过，还要用我的覆盖吗？'), confirmLabel: t('覆盖保存'), onConfirm: write })
      return
    }
    write()
  }
  const restore = () => {
    const seed = seedPresets().find(row => row.id === style.id)
    if (!seed) return
    setConfirm({
      title: t('恢复默认'),
      message: t('恢复成预设原本的内容？颜色与平台绑定会保留。'),
      confirmLabel: t('恢复默认'),
      onConfirm: () => {
        const payload = { op: 'update_style', id: style.id, name: seed.name, icon: seed.icon }
        for (const key of STYLE_BODY_FIELDS) payload[key] = seed[key] ?? (Array.isArray(style[key]) ? [] : '')
        payload.prose = []
        dispatchOps([payload], { label: t('恢复预设「{name}」', { name: seed.name }) })
        onClose()
      },
    })
  }
  const remove = () => setConfirm({
    title: t('删除风格'),
    message: style.preset
      ? t('删掉「{name}」这张文风卡？', { name: style.name })
      : t('删掉「{name}」这张文风卡？它的源文件也会一起删除。', { name: style.name }),
    confirmLabel: t('删除这张'),
    danger: true,
    onConfirm: () => {
      dispatchOps([{ op: 'delete_style', id: style.id }], { label: t('删除风格「{name}」', { name: style.name }) })
      onClose()
    },
  })
  return (
    <>
      <Dialog title={t('编辑文风')} onClose={onClose} width={600} className="md-source-dialog" dirty={dirty}>
      <div className="md-identity" style={toneVars({ color })}>
        <div className="md-identity-row">
          <label className="md-field md-identity-name">
            <span>{t('名字')}</span>
            <input value={name} onChange={e => setName(e.target.value)} placeholder={t('这张风格叫什么')} />
          </label>
          <div className="md-field md-identity-tone">
            <span>{t('颜色')}</span>
            <TonePicker value={color || styleTone(style).id} onChange={setColor} />
          </div>
        </div>
        <div className="md-field">
          <span>{t('图标')}</span>
          <IconPicker value={icon} onChange={setIcon} />
        </div>
      </div>
      <div className="md-field" style={toneVars({ color })}>
        <span>{t('绑定平台')}</span>
        <div className="md-source-platforms">
          {platforms.length
            ? platforms.map(entry => <PlatformPill key={entry.id} entry={entry} targets={targets} />)
            : <span className="md-source-platform-empty">{t('未专属平台')}</span>}
        </div>
        <button type="button" className="md-style-bind-link" onClick={() => onBindings(style.id)}>{t('去调整平台绑定')}</button>
      </div>
      <p className="md-source-hint">{t('这一个编辑区就是那张风格文件本身：光标停在哪一行，哪一行露出原文，其余行当场渲染。名字、图标与颜色会同步写进文件开头；平台绑定请在「平台绑定管理」里改。')}</p>
      <MarkdownEditorPane className="md-source-pane" value={source} onChange={onSource} ariaLabel={t('风格源文件')} placeholder={t('整体：…')} minHeight={340} />
      <div className="md-form-foot">
        <button type="button" className="md-style-remove" onClick={remove}>{t('删除这张')}</button>
        {style.preset
          ? <button type="button" className="md-style-restore" onClick={restore}>{t('恢复默认')}</button>
          : null}
        <span className="md-grow" />
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
      </Dialog>
      {confirm ? <ConfirmAction title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger={confirm.danger} onClose={() => setConfirm(null)} onConfirm={() => { confirm.onConfirm(); setConfirm(null) }} /> : null}
    </>
  )
}

async function shrinkIcon(file, size = 64) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(size / bitmap.width, size / bitmap.height)
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  canvas.getContext('2d').drawImage(bitmap, Math.round((size - width) / 2), Math.round((size - height) / 2), width, height)
  const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error(t('图标处理失败'))), 'image/png'))
  return new File([blob], 'site-icon.png', { type: 'image/png' })
}

export function PlatformBindingDialog({ styles, active, targets, siteIcons, knownSites, focusId, onClose }) {
  const entries = React.useMemo(() => bindingEntries(targets, siteIcons, knownSites, styles), [targets, siteIcons, knownSites, styles])
  const [query, setQuery] = React.useState('')
  const [overStyle, setOverStyle] = React.useState('')
  const [overUnbound, setOverUnbound] = React.useState(false)
  const rowRefs = React.useRef({})
  const ordered = active ? [active, ...styles.filter(row => row.id !== active.id)] : styles
  const ownerOf = id => styles.find(row => (row.platforms ?? []).includes(id))
  const boundOf = style => (style.platforms ?? []).map(id => entries.find(entry => entry.id === id)).filter(Boolean)
  const unbound = entries.filter(entry => !ownerOf(entry.id))
  const needle = query.trim().toLowerCase()
  const matches = text => Boolean(needle) && text.toLowerCase().includes(needle)
  const visible = ordered
    .map(style => ({ style, bound: boundOf(style), selfMatch: matches(style.name) }))
    .filter(({ bound, selfMatch }) => !needle || selfMatch || bound.some(entry => matches(entry.name)))
  const visibleUnbound = unbound.filter(entry => !needle || matches(entry.name))
  React.useEffect(() => {
    if (!focusId) return undefined
    rowRefs.current[focusId]?.scrollIntoView?.({ block: 'nearest' })
    return undefined
  }, [focusId])
  const bind = async (platformId, style) => {
    const platform = entries.find(entry => entry.id === platformId)
    const platforms = [...new Set([...(style.platforms ?? []), platformId])]
    const data = await dispatchOps([{ op: 'update_style', id: style.id, platforms, reassign: true }],
      { label: t('把「{platform}」绑定到《{name}》', { platform: platform?.name ?? platformId, name: style.name }), silent: true })
    if (data && !data.errors?.length) toast(t('「{platform}」已绑定到《{name}》', { platform: platform?.name ?? platformId, name: style.name }), { undo: true })
  }
  const unbind = async (platformId, style) => {
    const platform = entries.find(entry => entry.id === platformId)
    const data = await dispatchOps([{ op: 'update_style', id: style.id, platforms: (style.platforms ?? []).filter(id => id !== platformId) }],
      { label: t('解除「{name}」与「{platform}」的绑定', { name: style.name, platform: platform?.name ?? platformId }), silent: true })
    if (data && !data.errors?.length) toast(t('「{platform}」已解除绑定', { platform: platform?.name ?? platformId }), { undo: true })
  }
  const pickFor = (event, platformId) => {
    const owner = ownerOf(platformId)
    const items = ordered.filter(style => style.id !== owner?.id).map(style => ({ label: style.name, icon: 'pen', onSelect: () => bind(platformId, style) }))
    if (owner) items.push({ label: t('从《{name}》解除', { name: owner.name }), icon: 'close', danger: true, onSelect: () => unbind(platformId, owner) })
    openMenuAt(event, items, 'start')
  }
  const dragStart = (event, platformId) => {
    event.dataTransfer.setData('application/x-writing-desk-platform', platformId)
    event.dataTransfer.effectAllowed = 'move'
    event.currentTarget.classList.add('is-dragging')
  }
  const dragEnd = event => event.currentTarget.classList.remove('is-dragging')
  const dropOnStyle = (event, style) => {
    event.preventDefault()
    setOverStyle('')
    const platformId = event.dataTransfer?.getData('application/x-writing-desk-platform')
    const owner = ownerOf(platformId)
    if (!platformId || owner?.id === style.id) return
    void bind(platformId, style)
  }
  const dropOnUnbound = event => {
    event.preventDefault()
    setOverUnbound(false)
    const platformId = event.dataTransfer?.getData('application/x-writing-desk-platform')
    const owner = ownerOf(platformId)
    if (owner) void unbind(platformId, owner)
  }
  const setSiteIcon = async (event, entry) => {
    const items = [{ label: t('上传图标'), icon: 'upload', onSelect: async () => {
      try {
        const file = await pickImageFile()
        if (!file) return
        const uploaded = await uploadFile(await shrinkIcon(file))
        dispatchOps([{ op: 'set_site_icon', siteId: entry.id, src: uploaded.src }], { label: t('更新「{name}」的图标', { name: entry.name }) })
      } catch (err) {
        toast(err?.message || String(err), { error: true })
      }
    } }]
    if (siteIcons?.[entry.id]) items.push({ label: t('清除图标'), icon: 'close', danger: true, onSelect: () => dispatchOps([{ op: 'set_site_icon', siteId: entry.id, src: '' }], { label: t('清除「{name}」的图标', { name: entry.name }) }) })
    openMenuAt(event, items, 'start')
  }
  const chip = entry => (
    <span key={entry.id} className="md-binding-slot">
      <button type="button" className={`md-binding-chip ${entry.connected ? '' : 'is-offline'} ${matches(entry.name) ? 'is-match' : ''}`}
        aria-label={platformLabel(entry, targets)} data-tooltip={platformLabel(entry, targets)}
        draggable onDragStart={event => dragStart(event, entry.id)} onDragEnd={dragEnd} onClick={event => pickFor(event, entry.id)}>
        <PlatformGlyph entry={entry} size={18} />
      </button>
      {entry.kind === 'site' ? (
        <button type="button" className="md-binding-icon-edit" aria-label={t('更换「{name}」的图标', { name: entry.name })} data-tooltip={t('更换图标')} onClick={event => setSiteIcon(event, entry)}>
          <Icon name="image" size={9} />
        </button>
      ) : null}
    </span>
  )
  return (
    <Dialog title={t('平台绑定管理')} onClose={onClose} width={640} className="md-binding-dialog">
      <p className="md-binding-hint">{t('拖拽或点击平台图标即可改绑；改绑只影响之后新写或重写的稿件。')}</p>
      <div className="md-binding-default">
        <div className="md-binding-default-copy">
          <strong>{t('默认文风')}</strong>
          <small>{t('通用稿与未绑定平台使用它；要更换，在文风卡上点「设为默认」。')}</small>
        </div>
        <span className="md-binding-default-name">{active?.name ?? t('未设置')}</span>
      </div>
      <label className="md-binding-search">
        <Icon name="search" size={13} />
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('搜索文风或平台')} aria-label={t('搜索文风或平台')} />
        {query ? <span className="md-binding-match">{t('{n} 个匹配', { n: visible.length + visibleUnbound.length })}</span> : null}
        {query ? <button type="button" aria-label={t('清除搜索')} onClick={() => setQuery('')}><Icon name="close" size={11} /></button> : null}
      </label>
      <div className="md-binding-list">
        {visible.map(({ style, bound, selfMatch }) => (
          <section key={style.id} ref={node => { rowRefs.current[style.id] = node }} style={toneVars(style)}
            className={`md-binding-row ${overStyle === style.id ? 'is-over' : ''} ${focusId === style.id ? 'is-focus' : ''} ${selfMatch ? 'is-match' : ''}`}
            onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (overStyle !== style.id) setOverStyle(style.id) }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOverStyle('') }}
            onDrop={event => dropOnStyle(event, style)}>
            <header>
              <span className="md-binding-tone" aria-hidden="true" />
              <strong>{style.name}</strong>
              {style.id === active?.id ? <span className="md-binding-default-mark">{t('默认')}</span> : null}
            </header>
            {bound.length
              ? <div className="md-binding-icons">{bound.map(chip)}</div>
              : <p className="md-binding-empty">{t('未专属平台')}</p>}
          </section>
        ))}
        {!visible.length ? <p className="md-binding-empty">{t('没有匹配的文风或平台')}</p> : null}
      </div>
      {styles.length ? (
        <div className={`md-binding-unbound ${overUnbound ? 'is-over' : ''}`}
          onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOverUnbound(true) }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOverUnbound(false) }}
          onDrop={dropOnUnbound}>
          <h3>{t('未绑定平台')}<span className="md-style-count">{unbound.length}</span></h3>
          {visibleUnbound.length ? (
            <div className="md-binding-icons">{visibleUnbound.map(chip)}</div>
          ) : query ? <p className="md-binding-empty">{t('没有匹配的文风或平台')}</p> : <p className="md-binding-empty">{t('全部平台都已绑定')}</p>}
        </div>
      ) : <p className="md-binding-empty">{t('还没有文风。先提炼一张，再来分配平台。')}</p>}
    </Dialog>
  )
}

function RulesSourceDialog({ rules: input, onClose }) {
  const rules = input.filter(rule => !rule.sample)
  const proseNow = (getDesk().state?.skillProse ?? EMPTY_LIST)
  const [source, setSource] = React.useState(() => serializeSkillMd({ description: RULE_DESCRIPTION, rules, prose: proseNow }))
  const baseline = React.useRef(source)
  const initialSource = React.useRef(source)
  const [confirm, setConfirm] = React.useState(null)
  const dirty = source !== initialSource.current
  const write = () => {
    const parsed = parseSkillMd(source)
    const byKey = new Map(rules.map(rule => [ruleKey(rule), rule]))
    const kept = new Set()
    const ops = []
    for (const rule of parsed.rules) {
      const old = byKey.get(ruleKey(rule))
      if (old) {
        kept.add(old.id)
        ops.push({ op: 'update_skill', id: old.id, name: rule.name, rule: rule.rule })
      } else {
        ops.push({ op: 'add_skill', name: rule.name, rule: rule.rule, status: 'active', origin: 'manual' })
      }
    }
    for (const old of rules) if (!kept.has(old.id)) ops.push({ op: 'delete_skill', id: old.id })
    if (parsed.prose.join('\n') !== (getDesk().state?.skillProse ?? []).join('\n')) {
      ops.push({ op: 'set_skill_prose', prose: parsed.prose })
    }
    if (ops.length) dispatchOps(ops, { label: t('修改全局写作规则') })
    onClose()
  }
  const submit = async () => {
    await refreshState()
    const latest = (getDesk().state?.skills ?? []).filter(row => !row.sample && row.status !== 'proposed')
    const latestProse = (getDesk().state?.skillProse ?? EMPTY_LIST)
    if (serializeSkillMd({ description: RULE_DESCRIPTION, rules: latest, prose: latestProse }) !== baseline.current) {
      setConfirm({ title: t('覆盖规则文件？'), message: t('规则文件在别处改过，还要用我的覆盖吗？'), confirmLabel: t('覆盖保存'), onConfirm: write })
      return
    }
    write()
  }
  return (
    <>
      <Dialog title={t('编辑全局写作规则')} onClose={onClose} width={920} className="md-source-dialog" dirty={dirty}>
      <p className="md-source-hint">{t('这份文件对所有风格生效。每行一条规则，改名、改正文、增删行都会立刻写回。')}</p>
      <MarkdownEditorPane className="md-source-pane" value={source} onChange={setSource} ariaLabel={t('全局写作规则源文件')} placeholder="- **规则名**:规则正文" minHeight={320} />
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
      </Dialog>
      {confirm ? <ConfirmAction title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger={confirm.danger} onClose={() => setConfirm(null)} onConfirm={() => { confirm.onConfirm(); setConfirm(null) }} /> : null}
    </>
  )
}

export function StyleCover({ active, styles = [], rulesCount, proposedCount, onBindings, onDistill, onRules, onSwitch }) {
  const coverRef = React.useRef(null)
  const [inView, setInView] = React.useState(true)
  const [pageVisible, setPageVisible] = React.useState(() => typeof document === 'undefined' ? true : !document.hidden)
  React.useEffect(() => {
    const el = coverRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => setInView(entries.some(entry => entry.isIntersecting)), { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  React.useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  const switchDefault = event => {
    const items = styles.map(style => ({
      icon: style.id === active?.id ? 'check' : undefined,
      label: style.name,
      onSelect: () => onSwitch?.(style),
    }))
    if (items.length) openMenuAt(event, items, 'start')
  }
  const veinsA = veinPaths(7, 0.2)
  const veinsB = veinPaths(7, 2.5)
  const veinsTone = veinPaths(3, 1.1, 84)
  return (
    <aside ref={coverRef} aria-label={t('当前写作风格')} style={toneVars(active)} className={`md-style-cover ${inView && pageVisible ? 'is-lit' : ''}`}>
      <span className="md-style-cover-aura" aria-hidden="true" />
      <span className="md-style-cover-grain" aria-hidden="true" />
      <span className="md-style-ripple-field" key={`ripple-${active?.id ?? 'none'}`} aria-hidden="true">
        <svg viewBox="0 0 640 400" fill="none" focusable="false" preserveAspectRatio="none">
          <defs>
            <linearGradient id="md-vein-sheen" x1="0" y1="0" x2="640" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="var(--style-tone)" stopOpacity=".05" />
              <stop offset=".42" stopColor="var(--style-tone)" stopOpacity=".95" />
              <stop offset=".74" stopColor="#bccfc4" stopOpacity=".75" />
              <stop offset="1" stopColor="var(--style-tone)" stopOpacity=".18" />
            </linearGradient>
          </defs>
          <g className="md-style-ripple-a" stroke="currentColor" strokeWidth="1">
            {veinsA.map((d, index) => <path key={index} d={d} strokeOpacity={(.3 + (index % 3) * .1).toFixed(2)} />)}
          </g>
          <g className="md-style-ripple-b" stroke="#edece4" strokeWidth=".75">
            {veinsB.map((d, index) => <path key={index} d={d} strokeOpacity={(.18 + (index % 3) * .07).toFixed(2)} />)}
          </g>
          <g className="md-style-rings" transform="rotate(-18 520 96)">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(index => (
              <ellipse key={index} cx="520" cy="96" rx={64 + index * 54} ry={26 + index * 22}
                stroke={index % 2 ? 'var(--style-tone)' : '#bccfc4'}
                strokeWidth={index === 0 ? 2 : 1.2}
                strokeOpacity={(.9 - index * .085).toFixed(2)} />
            ))}
          </g>
          <g className="md-style-ripple-tone" stroke="url(#md-vein-sheen)" strokeWidth="2" strokeLinecap="round">
            {veinsTone.map((d, index) => <path key={index} d={d} strokeOpacity={(.98 - index * .18).toFixed(2)} />)}
          </g>
          <g className="md-style-specks" fill="#c4b28a">
            <circle cx="92" cy="118" r="1.5" opacity=".7" />
            <circle cx="244" cy="76" r="1.2" opacity=".55" />
            <circle cx="418" cy="164" r="1.6" opacity=".65" />
            <circle cx="556" cy="96" r="1.1" opacity=".5" />
            <circle cx="312" cy="218" r="1.2" opacity=".45" />
          </g>
        </svg>
      </span>
      <div className="md-style-cover-top">
        <div className="md-style-cover-default">
          <span className="md-style-default-dot" aria-hidden="true" />
          {t('当前默认')}
          <button type="button" className="md-style-switch" aria-label={t('切换默认文风')} data-tooltip={t('切换默认文风')} onClick={switchDefault}>
            <Icon name="shuffle" size={13} />
          </button>
        </div>
        <div className="md-style-cover-controls">
          <button type="button" className="md-style-cover-rule" onClick={onRules}>
            <Icon name="book-open" size={13} />
            {t('写作规则')}
            <span className="md-style-cover-rule-count">{rulesCount}</span>
            {proposedCount
              ? <span className="md-style-cover-rule-pending" role="img" aria-label={t('{n} 条待确认', { n: proposedCount })} />
              : null}
          </button>
        </div>
      </div>
      <div className="md-style-cover-hero" key={`hero-${active?.id ?? 'empty'}`} aria-live="polite" aria-atomic="true">
        {active ? (
          <>
            <div className="md-style-now">
              <span className="md-style-now-icon"><StyleGlyph style={active} size={22} /></span>
              <span className="md-style-now-copy">
                <strong>{active.name}</strong>
                {active.summary || active.samples?.[0]
                  ? <p className="md-style-now-desc">{active.summary || active.samples[0]}</p>
                  : null}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="md-style-now">
              <span className="md-style-now-icon"><Icon name="pen" size={22} /></span>
              <span className="md-style-now-copy">
                <em className="md-style-now-cat">{t('点任意一张卡就开始')}</em>
                <strong>{t('还没选风格')}</strong>
              </span>
            </div>
            <p className="md-style-quote md-style-quote-muted">{t('贴几篇你写过的稿子、几个链接或几件作品，从里面提炼你自己的腔调。')}</p>
          </>
        )}
      </div>
      <div className="md-style-cover-actions">
        <button type="button" className="md-style-bindings" onClick={onBindings}>
          <Icon name="link" size={14} />
          {t('平台绑定管理')}
        </button>
        <button type="button" className="md-style-learn-btn is-solid" onClick={onDistill}><Icon name="sparkles" size={13} />{t('提炼文风')}</button>
      </div>
      <div className="md-style-cover-foot">
        <span>{t('风格与规则都是能直接改的 md 文件')}</span>
        <span className="md-style-cover-seal" aria-hidden="true"><Icon name="book-open" size={13} /></span>
      </div>
    </aside>
  )
}

export function StyleCard({ style, active, entries, onEdit, onUse }) {
  const sample = style.samples?.[0]
  const platforms = (style.platforms ?? []).map(id => entries?.find(entry => entry.id === id)).filter(Boolean)
  const shownPlatforms = platforms.slice(0, 5)
  const hiddenPlatforms = platforms.length - shownPlatforms.length
  const platformNames = platforms.map(entry => entry.name).join('、')
  const open = () => { if (window.getSelection?.()?.toString()) return; onEdit(style) }
  return (
    <article
      role="button"
      tabIndex={0}
      style={toneVars(style)}
      className={'md-style-card' + (active ? ' is-active' : '')}
      aria-label={t('编辑「{name}」', { name: style.name })}
      onClick={open}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open() } }}
    >
      <header>
        <span className="md-style-card-icon" aria-hidden="true"><StyleGlyph style={style} size={16} /></span>
        <span className="md-style-card-title">
          <strong>{style.name}</strong>
        </span>
        {active ? <span className="md-style-default-tag">{t('默认')}</span> : null}
        {platforms.length || !active ? (
          <span className="md-style-card-tail">
            {platforms.length ? (
              <span className="md-style-platforms" role="group" aria-label={platformNames} data-tooltip={platformNames}>
                {shownPlatforms.map(entry => <PlatformGlyph key={entry.id} entry={entry} size={11} label={entry.name} />)}
                {hiddenPlatforms ? <span className="md-style-platform-more" aria-hidden="true">…</span> : null}
              </span>
            ) : null}
            {active ? null : (
              <button type="button" className="md-style-use" aria-label={t('设为默认「{name}」', { name: style.name })}
                onClick={event => { event.stopPropagation(); onUse?.(style) }}>{t('设为默认')}</button>
            )}
          </span>
        ) : null}
      </header>
      {sample
        ? <p className="md-style-voice">「<span className="md-style-wash">{sample}</span>」</p>
        : <p className="md-style-voice is-muted">{t('还没有试音句，进去写点什么，它就长出来了。')}</p>}
    </article>
  )
}

export function ProposedBand({ proposed, onTake, onTakeAll, onDrop }) {
  if (!proposed.length) return null
  return (
    <section className="md-style-band" aria-label={t('待确认的写作规则')}>
      <div className="md-style-band-head">
        <Icon name="sparkles" size={14} />
        <span>{t('这些写法在你的稿子里反复出现，要写成规则吗？')}</span>
        <span className="md-grow" />
        <button type="button" className="md-style-band-act" onClick={onTakeAll}>{t('全部用上')}</button>
      </div>
      {proposed.map(rule => (
        <div key={rule.id} className="md-style-band-row">
          <div className="md-style-band-copy">
            <p>{rule.rule}</p>
            {rule.observation ? <small>{rule.observation}</small> : null}
          </div>
          <div className="md-style-band-actions">
            <button type="button" className="md-style-band-act is-primary" onClick={() => onTake(rule)}>{t('用上')}</button>
            <button type="button" className="md-style-band-act" onClick={() => onDrop(rule)}>{t('不要')}</button>
          </div>
        </div>
      ))}
    </section>
  )
}

export function StyleView() {
  useLang()
  const styles = useDesk(s => s.state.styles ?? EMPTY_LIST)
  const activeId = useDesk(s => s.state.activeStyleId)
  const siteIcons = useDesk(s => s.state.siteIcons ?? EMPTY_OBJECT)
  const knownSites = useDesk(s => s.state.knownSites ?? EMPTY_LIST)
  const skills = useDesk(s => s.state.skills)
  const styleProposals = useDesk(s => s.state.styleProposals ?? EMPTY_PROPOSALS)
  const distill = useDesk(s => s.distill)
  const distillWorkIds = useDesk(s => s.distillWorkIds ?? EMPTY_LIST)
  const [editing, setEditing] = React.useState(null)
  const [rulesOpen, setRulesOpen] = React.useState(false)
  const [bindingsOpen, setBindingsOpen] = React.useState(false)
  const [bindingFocus, setBindingFocus] = React.useState('')
  const [targets, setTargets] = React.useState(null)
  React.useEffect(() => {
    let live = true
    fetchDispatchTargets().then(next => { if (live) setTargets(next) })
    return () => { live = false }
  }, [])
  const entries = React.useMemo(() => bindingEntries(targets, siteIcons, knownSites, styles), [targets, siteIcons, knownSites, styles])
  const closeDistill = () => setDesk({ distill: null, distillWorkIds: null })
  const openDistill = async (tab) => {
    await refreshState()
    setDesk({ distill: tab })
  }
  const active = styles.find(row => row.id === activeId) ?? styles.find(row => row.id === DEFAULT_STYLE_ID)
  const userRules = skills.filter(s => !s.sample)
  const proposed = userRules.filter(s => s.status === 'proposed')
  const rules = userRules.filter(s => s.status !== 'proposed')
  const proposedAll = skills.filter(s => s.status === 'proposed')

  const setDefault = style => dispatchOps([{ op: 'set_style', id: style.id }], { label: t('默认文风改为《{name}》', { name: style.name }) })
  const openBindings = (focusId = '') => {
    setBindingFocus(focusId)
    setBindingsOpen(true)
  }
  const opsForRule = (rule) => rule.sample
    ? [{ op: 'add_skill', name: rule.name, rule: rule.rule, status: 'active', origin: 'manual', observation: rule.observation ?? '', evidence: rule.evidence ?? '', support: rule.support ?? 0 },
       { op: 'delete_skill', id: rule.id }]
    : [{ op: 'update_skill', id: rule.id, status: 'active' }]
  const take = (rule) => dispatchOps(opsForRule(rule), { label: t('用上规则「{name}」', { name: rule.name }), silent: true })
  const takeAll = () => dispatchOps(proposedAll.flatMap(opsForRule), { label: t('全部用上规则'), silent: true })
  const drop = (rule) => dispatchOps([{ op: 'delete_skill', id: rule.id }], { label: t('不要规则「{name}」', { name: rule.name }) })
  const acceptStyleProposal = id => dispatchOps([{ op: 'accept_style_proposal', id }], { label: t('接受风格候选'), silent: true })
  const dropStyleProposal = id => dispatchOps([{ op: 'delete_style_proposal', id }], { label: t('不要风格候选') })

  const openSource = async (style) => {
    await refreshState()
    const latest = getDesk().state?.styles?.find(row => row.id === style.id) ?? style
    setEditing(latest)
  }
  const openCard = (style) => openSource(style)
  const openRules = async () => {
    await refreshState()
    setRulesOpen(true)
  }
  const section = (title, list, icon) => (
    <section key={title} className="md-style-section" aria-label={title}>
      <h2>
        {icon ? <Icon name={icon} size={13} /> : null}
        {title}
        <span className="md-style-count">{list.length}</span>
        <span className="md-style-hair" />
      </h2>
      <div className="md-style-grid">
        {list.map(style => <StyleCard key={style.id} style={style} active={style.id === active?.id} entries={entries} onEdit={openCard} onUse={setDefault} />)}
      </div>
    </section>
  )

  return (
    <div className="md-board-page">
      <style>{styleEditorCss}</style>
      <div className="md-style-page">
        <div className="md-style-layout">
          <StyleCover
            active={active}
            styles={styles}
            rulesCount={rules.length}
            proposedCount={proposedAll.length}
            onBindings={() => openBindings()}
            onDistill={() => openDistill('text')}
            onRules={openRules}
            onSwitch={setDefault}
          />
          <div className="md-style-main">
            <StyleProposalBand proposals={styleProposals} styles={styles} onAccept={acceptStyleProposal} onDrop={dropStyleProposal} />
            <ProposedBand proposed={proposedAll} onTake={take} onTakeAll={takeAll} onDrop={drop} />
            {styles.length
              ? section(t('文风'), styles, 'pen')
              : <p className="md-style-empty">{t('还没有文风。贴几篇你写过的稿子，从里面提炼第一张。')}</p>}
          </div>
        </div>
      </div>
      {distill ? <DistillDialog initialTab={distill} initialIds={distillWorkIds} onClose={closeDistill} /> : null}
      {editing ? <StyleSourceDialog style={editing} targets={targets} siteIcons={siteIcons} knownSites={knownSites} onBindings={id => { setEditing(null); openBindings(id) }} onClose={() => setEditing(null)} /> : null}
      {bindingsOpen ? <PlatformBindingDialog styles={styles} active={active} targets={targets} siteIcons={siteIcons} knownSites={knownSites} focusId={bindingFocus} onClose={() => setBindingsOpen(false)} /> : null}
      {rulesOpen ? <RulesSourceDialog rules={rules} onClose={() => setRulesOpen(false)} /> : null}
    </div>
  )
}
