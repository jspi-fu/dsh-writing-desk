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
import { BRIDGE_ADAPTERS } from '../src/platforms.js'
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
          <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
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

function PlatformGlyph({ entry, size = 20 }) {
  if (entry.icon) return <img className="md-platform-glyph" src={entry.icon} width={size} height={size} alt="" aria-hidden="true" draggable="false" />
  return (
    <span className={`md-platform-glyph is-letter ${entry.kind === 'site' ? 'is-site' : ''}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.46)) }} aria-hidden="true">
      {siteInitial(entry.name)}
    </span>
  )
}

function PlatformPicker({ value, entries, ownerOf, onChange, disabled }) {
  return (
    <PickerRow className="md-platform-picker" label={t('绑定平台')} disabled={disabled}>
      {entries.map(entry => {
        const on = value.includes(entry.id)
        const owner = ownerOf(entry.id)
        const hint = owner ? t('{platform} · 已由《{name}》绑定', { platform: entry.name, name: owner.name }) : entry.name
        return (
          <button type="button" key={entry.id} role="checkbox" aria-checked={on} aria-label={hint} data-tooltip={hint}
            disabled={disabled} className={`md-platform-option ${on ? 'is-on' : ''} ${owner ? 'is-taken' : ''} ${entry.connected ? '' : 'is-offline'}`}
            onClick={() => onChange(entry.id)}>
            <PlatformGlyph entry={entry} size={20} />
            {owner && !on ? <span className="md-platform-taken-dot" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </PickerRow>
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

export function StyleSourceDialog({ style, targets, siteIcons, onClose }) {
  const [source, setSource] = React.useState(() => parseFrontmatter(serializeStyleMd(style)).body.replace(/^\n+/, ''))
  const baseline = React.useRef(serializeStyleMd(style))
  const initialSource = React.useRef(source)
  const [platforms, setPlatforms] = React.useState(() => Array.isArray(style.platforms) ? [...style.platforms] : [])
  const initialIdentity = React.useRef(JSON.stringify([style.name || '', style.icon || '', style.color || styleTone(style).id, platforms]))
  const [name, setName] = React.useState(style.name || '')
  const [icon, setIcon] = React.useState(style.icon || '')
  const [color, setColor] = React.useState(style.color || styleTone(style).id)
  const [confirm, setConfirm] = React.useState(null)
  const onSource = (text) => setSource(text)
  const dirty = source !== initialSource.current || JSON.stringify([name, icon, color, platforms]) !== initialIdentity.current
  const entries = React.useMemo(() => platformEntries(targets, siteIcons, PLATFORM_ICON_SRC), [targets, siteIcons])
  const ownerOf = id => (getDesk().state?.styles ?? []).find(row => row.id !== style.id && (row.platforms ?? []).includes(id))
  const conflictPlatforms = platforms.filter(id => ownerOf(id))
  const conflictLines = conflictPlatforms.map(id => t('平台「{platform}」将从《{owner}》移出，改绑到「{target}」', { platform: entries.find(entry => entry.id === id)?.name ?? BRIDGE_ADAPTERS[id] ?? id, owner: ownerOf(id)?.name ?? '', target: name || style.name })).join('；')
  const togglePlatform = id => setPlatforms(list => list.includes(id) ? list.filter(row => row !== id) : [...list, id])
  const write = (reassign = false) => {
    const full = serializeFrontmatter({
      id: style.id,
      name: name || style.name,
      icon,
      color,
      preset: Boolean(style.preset),
      sample: Boolean(style.sample),
      platforms: platforms.length ? platforms.join(',') : undefined,
    }, source)
    const parsed = parseStyleMd(full)
    const payload = { op: 'update_style', id: style.id, name: name || parsed.name || style.name, icon, color, platforms, ...(reassign ? { reassign: true } : {}) }
    for (const key of STYLE_BODY_FIELDS) payload[key] = parsed[key] ?? (Array.isArray(style[key]) ? [] : '')
    payload.prose = parsed.prose ?? []
    dispatchOps([payload], { label: t('修改文风「{name}」', { name: payload.name }) })
    onClose()
  }
  const submit = async () => {
    await refreshState()
    const latest = getDesk().state?.styles?.find(row => row.id === style.id)
    if (latest && serializeStyleMd(latest) !== baseline.current) {
      setConfirm({ title: t('覆盖风格文件？'), message: t('风格文件在别处改过，还要用我的覆盖吗？'), confirmLabel: t('覆盖保存'), onConfirm: () => write(false) })
      return
    }
    if (conflictPlatforms.length) {
      setConfirm({
        title: t('改绑平台？'),
        message: conflictLines,
        confirmLabel: t('确认改绑'),
        onConfirm: () => write(true),
      })
      return
    }
    write(false)
  }
  const restore = () => {
    const seed = seedPresets().find(row => row.id === style.id)
    if (!seed) return
    setConfirm({
      title: t('恢复默认'),
      message: t('恢复成预设原本的内容？你在这张卡上的改动会丢掉。'),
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
        <PlatformPicker value={platforms} entries={entries} ownerOf={ownerOf} onChange={togglePlatform} />
        {conflictPlatforms.length ? <p className="md-style-platform-note">{t('保存时会把这些平台从原文风移出，确认后才改绑。')}</p> : null}
      </div>
      <p className="md-source-hint">{t('这一个编辑区就是那张风格文件本身：光标停在哪一行，哪一行露出原文，其余行当场渲染。名字、图标、颜色与平台绑定会同步写进文件开头。')}</p>
      <MarkdownEditorPane className="md-source-pane" value={source} onChange={onSource} ariaLabel={t('风格源文件')} placeholder={t('整体：…')} minHeight={340} />
      <div className="md-form-foot">
        <button type="button" className="md-style-remove" onClick={remove}>{t('删除这张')}</button>
        {style.preset
          ? <button type="button" className="md-style-restore" onClick={restore}>{t('恢复默认')}</button>
          : null}
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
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

export function PlatformBindingDialog({ styles, active, targets, siteIcons, onClose }) {
  const entries = React.useMemo(() => platformEntries(targets, siteIcons, PLATFORM_ICON_SRC), [targets, siteIcons])
  const [query, setQuery] = React.useState('')
  const [overStyle, setOverStyle] = React.useState('')
  const [overUnbound, setOverUnbound] = React.useState(false)
  const ordered = active ? [active, ...styles.filter(row => row.id !== active.id)] : styles
  const ownerOf = id => styles.find(row => (row.platforms ?? []).includes(id))
  const unbound = entries.filter(entry => !ownerOf(entry.id))
  const needle = query.trim().toLowerCase()
  const boundOf = style => entries.filter(entry => (style.platforms ?? []).includes(entry.id))
  const visible = ordered
    .map(style => ({ style, bound: boundOf(style) }))
    .filter(({ style, bound }) => !needle || style.name.toLowerCase().includes(needle) || bound.some(entry => entry.name.toLowerCase().includes(needle)))
  const visibleUnbound = unbound.filter(entry => !needle || entry.name.toLowerCase().includes(needle))
  const bind = (platformId, style) => {
    const platform = entries.find(entry => entry.id === platformId)
    const platforms = [...new Set([...(style.platforms ?? []), platformId])]
    dispatchOps([{ op: 'update_style', id: style.id, platforms, reassign: true }],
      { label: t('把「{platform}」绑定到《{name}》', { platform: platform?.name ?? platformId, name: style.name }) })
  }
  const unbind = (platformId, style) => {
    const platform = entries.find(entry => entry.id === platformId)
    dispatchOps([{ op: 'update_style', id: style.id, platforms: (style.platforms ?? []).filter(id => id !== platformId) }],
      { label: t('解除「{name}」与「{platform}」的绑定', { name: style.name, platform: platform?.name ?? platformId }) })
  }
  const pickFor = (event, platformId) => {
    const owner = ownerOf(platformId)
    const items = ordered.filter(style => style.id !== owner?.id).map(style => ({ label: style.name, icon: 'pen', onSelect: () => bind(platformId, style) }))
    if (owner) items.push({ label: t('从《{name}》解除', { name: owner.name }), icon: 'close', danger: true, onSelect: () => unbind(platformId, owner) })
    openMenuAt(event, items, 'start')
  }
  const pickDefault = event => openMenuAt(event, ordered.map(style => ({
    label: style.name, icon: style.id === active?.id ? 'check' : 'pen', onSelect: () => dispatchOps([{ op: 'set_style', id: style.id }], { label: t('默认文风改为《{name}》', { name: style.name }), silent: true }),
  })), 'start')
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
    bind(platformId, style)
  }
  const dropOnUnbound = event => {
    event.preventDefault()
    setOverUnbound(false)
    const platformId = event.dataTransfer?.getData('application/x-writing-desk-platform')
    const owner = ownerOf(platformId)
    if (owner) unbind(platformId, owner)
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
  return (
    <Dialog title={t('平台绑定管理')} onClose={onClose} width={640} className="md-binding-dialog">
      <p className="md-binding-hint">{t('拖拽平台图标到另一张文风即可改绑；也可以点图标从列表里选。')}</p>
      <div className="md-binding-default">
        <div className="md-binding-default-copy">
          <strong>{t('默认文风')}</strong>
          <small>{t('通用稿、自建站和未绑定平台使用它')}</small>
        </div>
        <button type="button" className="md-binding-pick" onClick={pickDefault}>
          {active?.name ?? t('未设置')}
          <Icon name="chevD" size={12} />
        </button>
      </div>
      <label className="md-binding-search">
        <Icon name="search" size={13} />
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('搜索文风或平台')} aria-label={t('搜索文风或平台')} />
        {query ? <button type="button" aria-label={t('清除搜索')} onClick={() => setQuery('')}><Icon name="close" size={11} /></button> : null}
      </label>
      <div className="md-binding-list">
        {visible.map(({ style, bound }) => {
          return (
            <section key={style.id} className={`md-binding-row ${overStyle === style.id ? 'is-over' : ''}`} style={toneVars(style)}
              onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (overStyle !== style.id) setOverStyle(style.id) }}
              onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOverStyle('') }}
              onDrop={event => dropOnStyle(event, style)}>
              <header>
                <span className="md-binding-tone" aria-hidden="true" />
                <strong>{style.name}</strong>
                {style.id === active?.id ? <span className="md-binding-default-mark">{t('默认')}</span> : null}
              </header>
              {bound.length ? (
                <div className="md-binding-icons">
                  {bound.map(entry => (
                    <span key={entry.id} className="md-binding-slot">
                      <button type="button" className={`md-binding-icon ${entry.connected ? '' : 'is-offline'}`} aria-label={entry.name} data-tooltip={entry.name}
                        draggable onDragStart={event => dragStart(event, entry.id)} onDragEnd={dragEnd} onClick={event => pickFor(event, entry.id)}>
                        <PlatformGlyph entry={entry} size={22} />
                      </button>
                      {entry.kind === 'site' ? (
                        <button type="button" className="md-binding-icon-edit" aria-label={t('更换「{name}」的图标', { name: entry.name })} data-tooltip={t('更换图标')} onClick={event => setSiteIcon(event, entry)}>
                          <Icon name="image" size={9} />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : <p className="md-binding-empty">{t('未绑定平台')}</p>}
            </section>
          )
        })}
        {!visible.length ? <p className="md-binding-empty">{t('没有匹配的文风或平台')}</p> : null}
      </div>
      {styles.length ? (
        <div className={`md-binding-unbound ${overUnbound ? 'is-over' : ''}`}
          onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOverUnbound(true) }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOverUnbound(false) }}
          onDrop={dropOnUnbound}>
          <h3>{t('未绑定平台')}<span className="md-style-count">{unbound.length}</span></h3>
          {visibleUnbound.length ? (
            <div className="md-binding-icons">
              {visibleUnbound.map(entry => (
                <span key={entry.id} className="md-binding-slot">
                  <button type="button" className={`md-binding-icon ${entry.connected ? '' : 'is-offline'}`} aria-label={entry.name} data-tooltip={entry.name}
                    draggable onDragStart={event => dragStart(event, entry.id)} onDragEnd={dragEnd} onClick={event => pickFor(event, entry.id)}>
                    <PlatformGlyph entry={entry} size={22} />
                  </button>
                  {entry.kind === 'site' ? (
                    <button type="button" className="md-binding-icon-edit" aria-label={t('更换「{name}」的图标', { name: entry.name })} data-tooltip={t('更换图标')} onClick={event => setSiteIcon(event, entry)}>
                      <Icon name="image" size={9} />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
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
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
      </Dialog>
      {confirm ? <ConfirmAction title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger={confirm.danger} onClose={() => setConfirm(null)} onConfirm={() => { confirm.onConfirm(); setConfirm(null) }} /> : null}
    </>
  )
}

export function StyleCover({ active, rulesCount, proposedCount, onBindings, onAdd, onLearn, onRules }) {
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
  return (
    <aside ref={coverRef} aria-label={t('当前写作风格')} style={toneVars(active)} className={`md-style-cover ${inView && pageVisible ? 'is-lit' : ''}`}>
      <span className="md-style-cover-grain" aria-hidden="true" />
      <span className="md-style-ripple-field" key={`ripple-${active?.id ?? 'none'}`} aria-hidden="true">
        <svg viewBox="0 336 640 300" fill="none" focusable="false" preserveAspectRatio="none">
          <g className="md-style-ripple-a" stroke="currentColor" strokeWidth="1">
            <path d="M593.4 904.1C591.9 903.0 587.5 899.7 584.7 897.4C581.9 895.1 579.1 892.7 576.4 890.2C573.7 887.8 571.0 885.2 568.5 882.6C565.9 880.0 563.4 877.3 561.0 874.5C558.6 871.8 556.3 868.9 554.0 866.0C551.8 863.1 549.6 860.2 547.6 857.1C545.5 854.1 543.5 851.0 541.6 847.8C539.7 844.7 537.9 841.5 536.2 838.2C534.5 835.0 532.9 831.7 531.4 828.3C529.9 825.0 528.5 821.6 527.2 818.1C525.9 814.7 524.6 811.2 523.5 807.7C522.4 804.2 521.4 800.7 520.4 797.2C519.5 793.6 518.7 790.1 517.9 786.5C517.2 782.9 516.5 779.3 516.0 775.6C515.4 772.0 514.9 768.4 514.6 764.7C514.2 761.1 513.9 757.5 513.7 753.8C513.5 750.1 513.4 746.5 513.4 742.8C513.4 739.2 513.5 735.5 513.6 731.8C513.8 728.2 514.1 724.5 514.4 720.9C514.8 717.2 515.2 713.6 515.8 710.0C516.3 706.4 516.9 702.7 517.7 699.2C518.4 695.6 519.2 692.0 520.1 688.4C521.0 684.9 522.1 681.4 523.2 677.9C524.3 674.4 525.5 670.9 526.8 667.5C528.1 664.1 529.5 660.7 531.0 657.3C532.5 654.0 534.1 650.6 535.8 647.4C537.5 644.1 539.2 640.9 541.1 637.8C543.0 634.6 545.0 631.5 547.0 628.5C549.1 625.4 551.2 622.5 553.4 619.6C555.7 616.7 558.0 613.8 560.4 611.0C562.8 608.3 565.2 605.6 567.8 602.9C570.3 600.3 572.9 597.8 575.6 595.3C578.3 592.8 581.0 590.4 583.8 588.1C586.6 585.8 589.5 583.5 592.4 581.4C595.4 579.2 598.3 577.1 601.4 575.1C604.4 573.1 607.4 571.2 610.6 569.3C613.7 567.5 616.8 565.7 620.0 564.0C623.2 562.3 626.5 560.7 629.7 559.1C633.0 557.6 636.3 556.1 639.6 554.7C642.9 553.3 646.3 552.0 649.7 550.8C653.1 549.5 656.5 548.4 660.0 547.3C663.4 546.2 666.9 545.2 670.4 544.3C673.9 543.3 677.4 542.5 680.9 541.7C684.4 541.0 689.8 540.1 691.6 539.7" />
            <path d="M570.1 933.9C568.4 932.6 563.2 928.6 559.9 925.8C556.7 923.0 553.4 920.1 550.3 917.2C547.2 914.2 544.2 911.1 541.2 907.9C538.3 904.8 535.4 901.5 532.7 898.2C529.9 894.8 527.3 891.4 524.7 887.9C522.2 884.5 519.7 880.9 517.4 877.3C515.0 873.7 512.8 870.0 510.6 866.2C508.5 862.5 506.4 858.7 504.5 854.8C502.5 851.0 500.7 847.1 499.0 843.2C497.2 839.2 495.6 835.2 494.1 831.2C492.5 827.2 491.1 823.1 489.8 819.0C488.4 814.9 487.2 810.8 486.1 806.7C485.0 802.5 484.0 798.3 483.0 794.1C482.1 789.9 481.3 785.7 480.6 781.5C479.9 777.2 479.3 773.0 478.8 768.7C478.3 764.4 477.9 760.1 477.7 755.9C477.4 751.6 477.2 747.3 477.2 743.0C477.1 738.7 477.2 734.4 477.4 730.1C477.6 725.8 477.9 721.5 478.3 717.2C478.7 712.9 479.2 708.6 479.9 704.4C480.5 700.1 481.3 695.9 482.2 691.7C483.1 687.4 484.1 683.3 485.3 679.1C486.4 675.0 487.7 670.8 489.1 666.8C490.4 662.7 491.9 658.6 493.5 654.7C495.2 650.7 496.9 646.7 498.7 642.9C500.6 639.0 502.5 635.1 504.6 631.4C506.6 627.6 508.8 623.9 511.1 620.3C513.3 616.6 515.7 613.1 518.2 609.6C520.6 606.0 523.2 602.6 525.8 599.3C528.4 595.9 531.2 592.6 534.0 589.4C536.8 586.2 539.7 583.0 542.6 580.0C545.6 576.9 548.6 573.9 551.7 571.0C554.8 568.1 558.0 565.3 561.2 562.5C564.4 559.8 567.7 557.1 571.1 554.5C574.4 551.9 577.9 549.4 581.3 546.9C584.8 544.5 588.3 542.1 591.9 539.8C595.5 537.5 599.1 535.3 602.8 533.2C606.4 531.1 610.2 529.1 613.9 527.1C617.7 525.2 621.5 523.3 625.4 521.6C629.3 519.8 633.2 518.1 637.1 516.5C641.1 515.0 645.1 513.5 649.1 512.1C653.1 510.7 657.2 509.4 661.3 508.3C665.4 507.1 669.6 506.0 673.8 505.1C677.9 504.1 684.3 503.0 686.4 502.6" />
            <path d="M547.4 962.9C545.5 961.3 539.7 956.6 536.1 953.3C532.4 950.0 528.7 946.5 525.2 943.0C521.7 939.5 518.3 935.9 515.0 932.2C511.7 928.6 508.5 924.8 505.4 920.9C502.3 917.1 499.3 913.1 496.4 909.1C493.5 905.1 490.7 901.0 488.0 896.9C485.3 892.7 482.7 888.5 480.3 884.2C477.8 880.0 475.4 875.6 473.2 871.2C470.9 866.9 468.7 862.4 466.7 857.9C464.7 853.4 462.7 848.9 460.9 844.3C459.1 839.7 457.4 835.1 455.8 830.4C454.2 825.7 452.8 821.0 451.4 816.2C450.1 811.5 448.9 806.7 447.8 801.9C446.7 797.1 445.7 792.2 444.9 787.4C444.1 782.5 443.4 777.6 442.8 772.7C442.3 767.8 441.8 762.9 441.6 757.9C441.3 753.0 441.1 748.0 441.1 743.1C441.1 738.2 441.3 733.2 441.5 728.3C441.8 723.4 442.2 718.4 442.8 713.5C443.4 708.6 444.1 703.7 444.9 698.9C445.8 694.0 446.8 689.2 447.9 684.4C449.0 679.6 450.3 674.8 451.7 670.1C453.1 665.4 454.6 660.7 456.3 656.1C457.9 651.5 459.7 646.9 461.6 642.3C463.5 637.8 465.6 633.4 467.7 628.9C469.8 624.5 472.1 620.2 474.4 615.9C476.8 611.6 479.2 607.4 481.8 603.2C484.4 599.1 487.0 595.0 489.8 590.9C492.5 586.9 495.4 582.9 498.3 579.1C501.3 575.2 504.3 571.3 507.4 567.6C510.5 563.8 513.7 560.2 517.0 556.6C520.3 553.0 523.6 549.4 527.1 546.0C530.5 542.5 534.0 539.2 537.6 535.9C541.2 532.6 544.9 529.4 548.7 526.2C552.4 523.1 556.3 520.1 560.2 517.2C564.1 514.2 568.0 511.4 572.1 508.6C576.2 505.9 580.3 503.2 584.5 500.7C588.7 498.1 592.9 495.7 597.3 493.4C601.6 491.1 606.0 488.9 610.5 486.8C614.9 484.7 619.5 482.7 624.0 480.9C628.6 479.1 633.2 477.4 637.9 475.8C642.6 474.2 647.3 472.8 652.1 471.5C656.9 470.2 661.7 469.0 666.5 468.0C671.4 467.0 678.7 465.8 681.1 465.4" />
            <path d="M525.8 990.6C523.7 988.7 517.2 983.4 513.1 979.7C508.9 975.9 504.9 972.1 500.9 968.1C497.0 964.2 493.1 960.2 489.4 956.0C485.6 951.9 482.0 947.7 478.5 943.4C474.9 939.1 471.5 934.7 468.2 930.2C464.9 925.7 461.6 921.2 458.6 916.5C455.5 911.9 452.5 907.2 449.6 902.4C446.8 897.6 444.0 892.8 441.4 887.9C438.8 882.9 436.4 877.9 434.0 872.9C431.7 867.8 429.5 862.7 427.4 857.5C425.3 852.4 423.4 847.1 421.6 841.8C419.8 836.6 418.2 831.2 416.7 825.8C415.2 820.5 413.9 815.1 412.7 809.6C411.6 804.2 410.5 798.7 409.7 793.2C408.8 787.7 408.1 782.1 407.6 776.6C407.1 771.0 406.7 765.5 406.5 759.9C406.3 754.4 406.2 748.8 406.3 743.2C406.4 737.7 406.7 732.1 407.1 726.6C407.5 721.1 408.1 715.5 408.8 710.0C409.5 704.5 410.4 699.1 411.4 693.6C412.4 688.2 413.5 682.8 414.8 677.4C416.1 672.0 417.5 666.7 419.1 661.4C420.7 656.1 422.3 650.8 424.2 645.6C426.0 640.4 427.9 635.2 430.0 630.1C432.0 625.0 434.2 620.0 436.5 615.0C438.8 610.0 441.2 605.0 443.7 600.1C446.2 595.2 448.8 590.4 451.6 585.6C454.3 580.8 457.1 576.1 460.1 571.5C463.1 566.8 466.1 562.2 469.3 557.7C472.5 553.2 475.7 548.8 479.1 544.4C482.5 540.0 486.0 535.8 489.6 531.6C493.2 527.4 496.9 523.3 500.7 519.2C504.6 515.2 508.5 511.3 512.5 507.5C516.5 503.7 520.7 499.9 524.9 496.3C529.1 492.7 533.5 489.2 537.9 485.9C542.4 482.5 546.9 479.3 551.5 476.1C556.1 473.0 560.9 470.0 565.7 467.2C570.5 464.4 575.4 461.6 580.3 459.1C585.3 456.5 590.4 454.1 595.5 451.8C600.6 449.6 605.8 447.5 611.0 445.5C616.3 443.5 621.6 441.7 626.9 440.1C632.2 438.4 637.7 436.9 643.1 435.6C648.5 434.2 654.0 433.1 659.5 432.0C665.0 431.0 673.3 429.8 676.1 429.4" />
          </g>
          <g className="md-style-ripple-b" stroke="currentColor" strokeWidth="1">
            <path d="M504.4 1018.0C502.0 1016.0 494.8 1010.1 490.1 1006.0C485.5 1001.9 480.9 997.7 476.4 993.4C472.0 989.1 467.6 984.7 463.4 980.1C459.2 975.6 455.1 971.0 451.1 966.2C447.1 961.5 443.2 956.6 439.5 951.7C435.7 946.7 432.1 941.6 428.7 936.5C425.2 931.3 421.9 926.1 418.7 920.8C415.5 915.4 412.5 910.0 409.6 904.5C406.8 899.0 404.1 893.4 401.5 887.8C399.0 882.1 396.6 876.4 394.3 870.6C392.1 864.8 390.1 858.9 388.2 853.0C386.3 847.1 384.6 841.2 383.0 835.2C381.5 829.2 380.1 823.1 378.9 817.0C377.7 811.0 376.7 804.9 375.9 798.7C375.0 792.6 374.3 786.5 373.8 780.3C373.3 774.2 372.9 768.0 372.7 761.9C372.5 755.7 372.5 749.5 372.6 743.4C372.7 737.2 373.0 731.1 373.4 724.9C373.8 718.8 374.4 712.7 375.1 706.6C375.8 700.5 376.7 694.4 377.7 688.3C378.7 682.3 379.9 676.3 381.2 670.3C382.4 664.3 383.9 658.3 385.4 652.4C387.0 646.4 388.7 640.5 390.5 634.7C392.3 628.8 394.3 623.0 396.4 617.2C398.5 611.4 400.7 605.7 403.1 600.0C405.5 594.3 408.0 588.7 410.6 583.1C413.3 577.6 416.1 572.1 419.0 566.6C421.9 561.2 425.0 555.8 428.2 550.5C431.4 545.2 434.8 540.0 438.3 534.9C441.8 529.8 445.4 524.8 449.2 519.8C452.9 514.9 456.9 510.1 460.9 505.3C465.0 500.6 469.2 496.0 473.5 491.5C477.8 487.1 482.3 482.7 486.9 478.5C491.4 474.2 496.1 470.1 501.0 466.2C505.8 462.3 510.8 458.4 515.8 454.8C520.9 451.1 526.0 447.6 531.3 444.2C536.6 440.9 541.9 437.7 547.4 434.6C552.8 431.6 558.4 428.7 564.0 426.0C569.6 423.3 575.3 420.7 581.1 418.3C586.8 415.9 592.7 413.7 598.6 411.6C604.4 409.5 610.4 407.6 616.3 405.8C622.3 404.1 628.4 402.5 634.4 401.0C640.5 399.6 646.6 398.3 652.7 397.2C658.8 396.0 668.1 394.7 671.1 394.3" />
            <path d="M482.5 1046.0C479.9 1043.8 471.8 1037.5 466.6 1033.0C461.5 1028.5 456.4 1023.9 451.5 1019.2C446.6 1014.4 441.8 1009.6 437.1 1004.5C432.5 999.5 427.9 994.4 423.6 989.1C419.2 983.9 415.0 978.5 410.9 973.0C406.9 967.5 403.0 961.9 399.2 956.2C395.5 950.4 391.9 944.6 388.5 938.7C385.1 932.8 381.9 926.7 378.8 920.6C375.8 914.5 372.9 908.4 370.2 902.1C367.5 895.8 364.9 889.5 362.6 883.1C360.2 876.7 358.0 870.3 356.0 863.8C354.0 857.3 352.2 850.7 350.5 844.2C348.8 837.6 347.3 830.9 346.0 824.3C344.7 817.6 343.5 810.9 342.5 804.2C341.5 797.5 340.7 790.8 340.0 784.1C339.3 777.3 338.8 770.6 338.5 763.8C338.1 757.1 337.9 750.3 337.8 743.5C337.8 736.7 337.9 730.0 338.2 723.2C338.4 716.4 338.9 709.7 339.4 702.9C340.0 696.2 340.7 689.4 341.6 682.7C342.5 676.0 343.6 669.2 344.8 662.6C346.0 655.9 347.4 649.2 348.9 642.6C350.5 635.9 352.2 629.3 354.1 622.8C356.0 616.2 358.0 609.7 360.2 603.2C362.5 596.8 364.9 590.4 367.4 584.0C370.0 577.7 372.8 571.4 375.7 565.2C378.6 559.0 381.8 552.9 385.0 546.8C388.3 540.8 391.8 534.9 395.4 529.0C399.1 523.2 402.9 517.4 406.9 511.8C410.8 506.2 415.0 500.7 419.3 495.3C423.6 490.0 428.1 484.7 432.7 479.6C437.3 474.5 442.1 469.5 447.0 464.7C452.0 459.9 457.0 455.2 462.2 450.6C467.4 446.1 472.7 441.7 478.2 437.5C483.6 433.3 489.2 429.2 494.8 425.3C500.5 421.4 506.3 417.6 512.1 414.0C518.0 410.4 524.0 407.0 530.0 403.7C536.1 400.4 542.2 397.3 548.4 394.4C554.6 391.4 560.9 388.6 567.2 386.0C573.6 383.4 580.0 380.9 586.4 378.6C592.9 376.3 599.4 374.1 606.0 372.2C612.5 370.2 619.1 368.3 625.8 366.7C632.4 365.0 639.1 363.5 645.9 362.2C652.6 360.9 662.8 359.3 666.1 358.8" />
            <path d="M460.5 1074.2C457.6 1071.8 448.9 1064.8 443.3 1059.8C437.7 1054.9 432.2 1049.8 426.9 1044.6C421.6 1039.3 416.4 1033.9 411.4 1028.4C406.4 1022.9 401.6 1017.2 396.9 1011.4C392.2 1005.6 387.7 999.6 383.4 993.6C379.0 987.5 374.8 981.4 370.8 975.1C366.8 968.8 363.0 962.5 359.3 956.0C355.7 949.5 352.2 943.0 348.9 936.3C345.5 929.7 342.4 923.0 339.4 916.2C336.4 909.4 333.6 902.5 331.0 895.6C328.3 888.7 325.8 881.7 323.5 874.7C321.2 867.6 319.1 860.5 317.1 853.4C315.1 846.3 313.3 839.1 311.6 831.9C310.0 824.6 308.5 817.4 307.2 810.1C305.9 802.8 304.7 795.4 303.8 788.1C302.8 780.7 302.0 773.3 301.4 765.9C300.7 758.5 300.3 751.1 300.0 743.7C299.7 736.2 299.7 728.8 299.8 721.3C299.9 713.9 300.2 706.4 300.7 698.9C301.2 691.5 301.8 684.0 302.7 676.6C303.6 669.2 304.7 661.7 306.0 654.4C307.3 647.0 308.8 639.6 310.6 632.3C312.3 625.0 314.2 617.7 316.4 610.5C318.5 603.3 320.9 596.1 323.4 589.0C326.0 582.0 328.8 575.0 331.8 568.0C334.8 561.1 338.0 554.3 341.4 547.6C344.8 540.8 348.4 534.2 352.1 527.7C355.9 521.2 359.9 514.7 364.1 508.5C368.3 502.2 372.6 496.0 377.2 490.0C381.7 484.0 386.4 478.1 391.3 472.3C396.1 466.6 401.1 460.9 406.3 455.5C411.5 450.0 416.8 444.7 422.3 439.5C427.7 434.3 433.3 429.3 439.0 424.4C444.7 419.5 450.6 414.8 456.5 410.2C462.5 405.7 468.5 401.2 474.7 397.0C480.9 392.7 487.2 388.6 493.5 384.7C499.9 380.7 506.4 376.9 512.9 373.3C519.5 369.7 526.1 366.2 532.9 362.9C539.6 359.6 546.4 356.5 553.3 353.5C560.2 350.6 567.1 347.8 574.1 345.2C581.2 342.6 588.2 340.1 595.4 337.9C602.5 335.6 609.8 333.6 617.0 331.7C624.3 329.9 631.6 328.2 638.9 326.7C646.3 325.2 657.4 323.5 661.1 322.9" />
          </g>
        </svg>
      </span>
      <div className="md-style-cover-top">
        <span className="md-style-kicker"><i aria-hidden="true" />{t('默认文风')}</span>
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
                <em className="md-style-now-cat">{t('默认')}</em>
                <strong>{active.name}</strong>
              </span>
            </div>
            {active.samples?.[0]
              ? <p className="md-style-quote"><span className="md-style-mark">{active.samples[0]}</span></p>
              : active.summary ? <p className="md-style-quote md-style-quote-muted">{active.summary}</p> : null}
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
        <div className="md-style-learn-wrap">
          <span className="md-style-learn-label">{t('提炼自己的腔调')}</span>
          <div className="md-style-learn">
            <button type="button" className="md-style-learn-btn is-solid" onClick={() => onAdd('text')}><Icon name="pen" size={13} />{t('贴内容')}</button>
            <button type="button" className="md-style-learn-btn" onClick={() => onAdd('url')}><Icon name="link" size={13} />{t('贴链接')}</button>
            <button type="button" className="md-style-learn-btn" onClick={onLearn}><Icon name="sparkles" size={13} />{t('从作品提炼')}</button>
          </div>
        </div>
      </div>
      <div className="md-style-cover-foot">
        <span>{t('风格与规则都是能直接改的 md 文件')}</span>
        <span className="md-style-cover-seal" aria-hidden="true"><Icon name="book-open" size={13} /></span>
      </div>
    </aside>
  )
}

export function StyleCard({ style, active, entries, onUse, onEdit }) {
  const sample = style.samples?.[0]
  const platforms = (style.platforms ?? []).map(id => entries?.find(entry => entry.id === id) ?? { id, name: BRIDGE_ADAPTERS[id] ?? id, kind: 'platform', icon: '' })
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
        <button type="button" className="md-style-use" disabled={active}
          aria-label={active ? t('默认文风是「{name}」', { name: style.name }) : t('设为默认「{name}」', { name: style.name })}
          onClick={event => { event.stopPropagation(); onUse(style) }}>
          {active ? <><Icon name="check" size={11} />{t('默认')}</> : <>{t('设为默认')}</>}
        </button>
      </header>
      {style.summary ? <p className="md-style-summary">{style.summary}</p> : null}
      <div className="md-style-platforms" aria-label={t('绑定平台')}>
        {platforms.length
          ? platforms.map(entry => <span key={entry.id} className="md-style-platform" data-tooltip={entry.name} aria-label={entry.name}><PlatformGlyph entry={entry} size={16} /></span>)
          : <span className="md-style-platform is-empty">{t('未绑定平台')}</span>}
      </div>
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
  const skills = useDesk(s => s.state.skills)
  const styleProposals = useDesk(s => s.state.styleProposals ?? EMPTY_PROPOSALS)
  const distill = useDesk(s => s.distill)
  const distillWorkIds = useDesk(s => s.distillWorkIds ?? EMPTY_LIST)
  const [editing, setEditing] = React.useState(null)
  const [rulesOpen, setRulesOpen] = React.useState(false)
  const [bindingsOpen, setBindingsOpen] = React.useState(false)
  const [targets, setTargets] = React.useState(null)
  React.useEffect(() => {
    let live = true
    fetchDispatchTargets().then(next => { if (live) setTargets(next) })
    return () => { live = false }
  }, [])
  const entries = React.useMemo(() => platformEntries(targets, siteIcons, PLATFORM_ICON_SRC), [targets, siteIcons])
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

  const use = (style) => dispatchOps([{ op: 'set_style', id: style.id }], { label: t('默认文风改为《{name}》', { name: style.name }), silent: true })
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
        {list.map(style => <StyleCard key={style.id} style={style} active={style.id === active?.id} entries={entries} onUse={use} onEdit={openCard} />)}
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
            rulesCount={rules.length}
            proposedCount={proposedAll.length}
            onBindings={() => setBindingsOpen(true)}
            onAdd={tab => openDistill(tab)}
            onLearn={() => openDistill('works')}
            onRules={openRules}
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
      {editing ? <StyleSourceDialog style={editing} targets={targets} siteIcons={siteIcons} onClose={() => setEditing(null)} /> : null}
      {bindingsOpen ? <PlatformBindingDialog styles={styles} active={active} targets={targets} siteIcons={siteIcons} onClose={() => setBindingsOpen(false)} /> : null}
      {rulesOpen ? <RulesSourceDialog rules={rules} onClose={() => setRulesOpen(false)} /> : null}
    </div>
  )
}
