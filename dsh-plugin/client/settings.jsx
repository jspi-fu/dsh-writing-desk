import React from 'react'
import { dispatchOps, fetchBridgeStatus, importData, migrateMediaDesk, pickFolder, pickImageFile, previewMediaDesk, report, saveSettings, setDesk, subscribeBridgeStatus, toast, uploadFile, useDesk } from './desk.js'
import { t, useLang } from './i18n.js'
import { updateUrl, useVersionInfo } from './version.js'
import { ConfirmAction, Dialog, Icon, useEscapeLayer } from './ui.jsx'
import { TEMPLATES } from './template.js'
import { AVATAR_URI } from './avatar.js'
import { absoluteUrl } from './util.js'
import { createBridgeMonitor } from './bridge-monitor.js'
import { initialMigrateState, isGroupOn, migrateSelectionPayload, toggleEntry, toggleGroup, toggleIdeasSection } from './migrate-selection.js'

const LANGUAGES = [
  { value: 'auto', label: () => t('跟随 DeepSeek Harness') },
  { value: 'zh', label: () => '中文' },
  { value: 'en', label: () => 'English' },
]

const DATA_COLLECTIONS = ['items', 'capsules', 'works', 'people', 'angles', 'skills', 'styles']

function buildExport(state, includeSamples) {
  const data = {}
  for (const key of DATA_COLLECTIONS) {
    const rows = Array.isArray(state?.[key]) ? state[key] : []
    data[key] = (includeSamples ? rows : rows.filter(row => !row?.sample)).map(row => ({ ...row }))
  }
  return { format: 'dsh-writing-desk', version: 1, exportedAt: new Date().toISOString(), includeSamples, data }
}

function SampleToggle({ id, checked, onChange }) {
  return (
    <label className="md-setting-row" htmlFor={id}>
      <span>{t('包含示例数据')}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        {...({ switch: '' })}
        onChange={event => onChange(event.target.checked)}
      />
    </label>
  )
}

function BridgeRow({ bridge, error, refreshing, onRefresh }) {
  const [guide, setGuide] = React.useState(false)
  const connected = Boolean(bridge?.connected)
  return (
    <div className="md-integration">
      <div className="md-integration-row">
        <span className="md-integration-icon"><Icon name="link" size={15} /></span>
        <div className="md-integration-main">
          <strong>{t('DSH创作助手')}</strong>
        </div>
        <span role="status" className={`md-integration-state ${connected ? 'is-ok' : ''}`} data-tooltip={error ? t('无法检查连接，请重试') : undefined} tabIndex={error ? 0 : undefined}>
          <i />{error ? t('连接状态未知') : bridge === null ? t('正在检查连接…') : connected ? t('已连接') : t('未连接')}
        </span>
        <button type="button" className={`md-icon-btn md-bridge-refresh${refreshing ? ' is-refreshing' : ''}`} onClick={onRefresh} aria-label={t('刷新连接状态')} aria-busy={refreshing} aria-disabled={refreshing} data-tooltip={refreshing ? t('正在刷新连接状态…') : t('刷新连接状态')}>
          <Icon name="refresh" size={14} />
        </button>
      </div>
      <div className="md-integration-foot">
        <button type="button" className="md-link-btn" onClick={() => setGuide(v => !v)}>
          {guide ? t('收起说明') : t('查看连接说明')}
          <Icon name={guide ? 'chevD' : 'chevR'} size={12} />
        </button>
      </div>
      {guide ? (
        <div className="md-integration-guide">
          <p>{t('装好扩展与工作台，两边会自动配对；收录和发布都不经过模型。')}</p>
          <p>{connected ? t('DSH 没开着时收录的内容，会在下次启动后出现在灵感墙。') : t('没连接时，重启 DeepSeek Harness 会自动修复注册。')}</p>
        </div>
      ) : null}
    </div>
  )
}

function MigrateSection({ id, title, hint, checked, known, onToggleAll, children }) {
  const [open, setOpen] = React.useState(false)
  const empty = known && React.Children.count(children) === 0
  return (
    <section className={`md-migrate-section ${checked ? 'is-on' : ''}`}>
      <div className="md-migrate-section-head">
        <label className="md-migrate-all" htmlFor={`md-migrate-${id}`}>
          <input id={`md-migrate-${id}`} type="checkbox" checked={checked} onChange={onToggleAll} aria-label={t('全选/取消：{title}', { title })} data-tooltip={t('全选/取消这一组')} />
        </label>
        <button type="button" className="md-migrate-expand" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <span className="md-migrate-caret">{open ? '▾' : '▸'}</span>
          <span><strong>{title}</strong><small>{hint}</small></span>
        </button>
      </div>
      {known ? (
        <div className="md-migrate-entries" hidden={!open}>
          {empty ? <p className="md-migrate-empty">{t('暂无可迁移的内容')}</p> : children}
        </div>
      ) : null}
    </section>
  )
}

export function MigrationStep({ migration, includeSamples, partial, onChoosePartial, onBack, onDone }) {
  const entries = migration?.entries
  const rows = React.useMemo(() => {
    const rowsOf = name => {
      const list = Array.isArray(entries?.[name]) ? entries[name] : null
      return list ? list.filter(row => includeSamples || !row?.sample) : null
    }
    return {
      items: rowsOf('items'),
      schedule: rowsOf('items'),
      angles: rowsOf('angles'),
      people: rowsOf('people'),
      styles: rowsOf('styles'),
    }
  }, [entries, includeSamples])
  const lists = React.useMemo(() => Object.fromEntries(
    Object.entries(rows).map(([name, list]) => [name, list ?? []]),
  ), [rows])
  const [state, setState] = React.useState(() => initialMigrateState(rows, includeSamples))
  const [migrating, setMigrating] = React.useState(false)
  const toggleIdeas = () => setState(s => toggleIdeasSection(s, rows, includeSamples))
  const active = {
    ideas: isGroupOn(state, 'items'),
    taxonomy: isGroupOn(state, 'taxonomy'),
    styles: isGroupOn(state, 'styles'),
  }
  const itemCount = state.known.items ? state.picked.items.size : Math.max(0, (migration.total ?? 0) - (includeSamples ? 0 : migration.samples ?? 0))
  const mediaCount = state.known.items
    ? lists.items.filter(row => state.picked.items.has(row.key) && row.media).length
    : (migration.media ?? 0)
  const angleCount = state.known.angles ? state.picked.angles.size : (migration.angles ?? 0)
  const peopleCount = state.known.people ? state.picked.people.size : (migration.people ?? 0)
  const styleCount = state.known.styles ? state.picked.styles.size : (migration.styles ?? 0)
  const activeGroups = [active.ideas && itemCount, active.taxonomy && (angleCount + peopleCount), active.styles && styleCount].filter(Boolean).length
  const taxonomyRows = [
    ...lists.angles.map(row => ({ ...row, key: `a-${row.key}`, group: 'angles' })),
    ...lists.people.map(row => ({ ...row, key: `p-${row.key}`, group: 'people' })),
  ]
  const taxonomyPicked = new Set([
    ...[...state.picked.angles].map(key => `a-${key}`),
    ...[...state.picked.people].map(key => `p-${key}`),
  ])
  const submit = async () => {
    if (!activeGroups || migrating) return
    setMigrating(true)
    try {
      const { selection, selectionIds } = migrateSelectionPayload(state)
      const result = await migrateMediaDesk(selection, {
        includeSamples,
        selectionIds: Object.keys(selectionIds).length ? selectionIds : undefined,
      })
      toast(result.added
        ? (result.missingMedia
          ? t('已迁移 {n} 条灵感，{m} 个媒体文件没找到', { n: result.added, m: result.missingMedia })
          : t('已迁移 {n} 条灵感', { n: result.added }))
        : t('迁移完成'))
      onDone()
    } catch (err) {
      report(err)
    } finally {
      setMigrating(false)
    }
  }
  if (!partial) return (
    <div className="md-migrate-step">
      <p className="md-field-hint">{[t('{n} 条灵感 · {m} 个媒体', { n: itemCount, m: mediaCount }), t('{a} 个角度 · {p} 位读者', { a: angleCount, p: peopleCount }), t('{n} 张风格卡', { n: styleCount })].join(' · ')}</p>
      <div className="md-form-foot">
        <button type="button" className="md-btn" disabled={migrating} onClick={onBack}>{t('返回')}</button>
        <button type="button" className="md-btn" disabled={!activeGroups || migrating} onClick={onChoosePartial}>{t('只迁移部分…')}</button>
        <button type="button" className="md-btn is-primary" disabled={!activeGroups || migrating} onClick={submit}>{migrating ? t('正在迁移…') : t('全部迁移')}</button>
      </div>
    </div>
  )
  return (
    <div className="md-migrate-step">
      <p className="md-field-hint">{t('勾选要复制的内容，默认全选；点标题展开明细，可以只挑其中一条。')}</p>
      {state.known.items ? null : <p className="md-field-hint is-warn">{t('重启 DeepSeek Harness 后才能逐条挑选；现在只能按组迁移。')}</p>}
      <div className="md-migrate-scroll">
        <MigrateSection
          id="ideas" title={t('灵感和媒体文件')}
          hint={t('{n} 条灵感 · {m} 个媒体', { n: itemCount, m: mediaCount })}
          checked={active.ideas} known={state.known.items} onToggleAll={toggleIdeas}
        >
          {lists.items.map(row => {
            const ideaOn = state.picked.items.has(row.key)
            const schedOn = state.picked.schedule.has(row.key)
            return (
              <div className="md-migrate-entry-row" key={row.key}>
                <label className={`md-migrate-entry ${ideaOn ? 'is-on' : ''}`} htmlFor={`md-item-${row.key}`}>
                  <input id={`md-item-${row.key}`} type="checkbox" checked={ideaOn} onChange={() => setState(s => toggleEntry(s, 'items', row.key))} />
                  <span className="md-migrate-name">{row.name || t('未命名')}</span>
                  {row.sample ? <em>{t('示例')}</em> : null}
                  {row.media ? <em>{t('媒体')}</em> : null}
                </label>
                {row.scheduled ? (
                  <label className="md-migrate-sched" htmlFor={`md-sched-${row.key}`}>
                    <input id={`md-sched-${row.key}`} type="checkbox" checked={schedOn} disabled={!ideaOn} onChange={() => setState(s => toggleEntry(s, 'schedule', row.key))} />
                    <span>{t('排期')}</span>
                  </label>
                ) : null}
              </div>
            )
          })}
        </MigrateSection>
        <MigrateSection
          id="taxonomy" title={t('角度与读者')}
          hint={t('{a} 个角度 · {p} 位读者', { a: angleCount, p: peopleCount })}
          checked={active.taxonomy} known={state.known.angles && state.known.people}
          onToggleAll={() => setState(s => toggleGroup(s, 'taxonomy', rows, includeSamples))}
        >
          {taxonomyRows.map(row => (
            <label className={`md-migrate-entry ${taxonomyPicked.has(row.key) ? 'is-on' : ''}`} htmlFor={`md-tax-${row.key}`} key={row.key}>
              <input id={`md-tax-${row.key}`} type="checkbox" checked={taxonomyPicked.has(row.key)} onChange={() => setState(s => toggleEntry(s, row.group, row.key.slice(2)))} />
              <span><em>{row.group === 'angles' ? t('角度') : t('读者')}</em>{row.name || t('未命名')}</span>
            </label>
          ))}
        </MigrateSection>
        <MigrateSection
          id="styles" title={t('风格')}
          hint={t('{n} 张风格卡', { n: styleCount })}
          checked={active.styles} known={state.known.styles}
          onToggleAll={() => setState(s => toggleGroup(s, 'styles', rows, includeSamples))}
        >
          {lists.styles.map(row => (
            <label className={`md-migrate-entry ${state.picked.styles.has(row.key) ? 'is-on' : ''}`} htmlFor={`md-style-${row.key}`} key={row.key}>
              <input id={`md-style-${row.key}`} type="checkbox" checked={state.picked.styles.has(row.key)} onChange={() => setState(s => toggleEntry(s, 'styles', row.key))} />
              <span>{row.name || t('未命名')}</span>
            </label>
          ))}
        </MigrateSection>
      </div>
      <div className="md-migrate-meta">
        {includeSamples && migration.samples ? <span>{t('其中 {n} 条是示例数据', { n: migration.samples })}</span> : null}
        {migration.migratedAt ? <span>{t('上次迁移：{time}', { time: new Date(migration.migratedAt).toLocaleString() })}</span> : null}
      </div>
      <div className="md-form-foot">
        <button type="button" className="md-btn" onClick={onBack}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" disabled={!activeGroups || migrating} onClick={submit}>
          {migrating ? t('正在迁移…') : t('迁移这 {n} 组', { n: activeGroups })}
        </button>
      </div>
    </div>
  )
}

export function ImportDialog({ migration, onBack }) {
  const [source, setSource] = React.useState(null)
  const [includeSamples, setIncludeSamples] = React.useState(false)
  const [file, setFile] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const fileRef = React.useRef(null)
  const hasMigration = migration?.found && ['total', 'angles', 'people', 'styles'].some(key => migration[key] > 0)
  const submitLocal = async () => {
    if (!file || busy) return
    setBusy(true)
    try {
      const payload = JSON.parse(await file.text())
      const result = await importData(payload, { includeSamples })
      const total = Object.values(result).reduce((sum, n) => sum + (Number(n) || 0), 0)
      toast(total ? t('已导入 {n} 条内容', { n: total }) : t('导入完成，没有新增内容'))
      onBack()
    } catch (err) {
      report(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="md-transfer-step">
      <p className="md-field-hint">{t('导入按 id 合并，重复内容会跳过；设置与本机路径不会被覆盖。')}</p>
      <SampleToggle id="md-import-samples" checked={includeSamples} onChange={setIncludeSamples} />
      {source === null ? (
        <div className="md-transfer-choices">
          <button type="button" className="md-btn" onClick={() => setSource('local')}><Icon name="folder" size={14} />{t('导入本地数据')}</button>
          {hasMigration ? <button type="button" className="md-btn" onClick={() => setSource('media')}><Icon name="upload" size={14} />{t('从自媒体工作台迁移')}</button> : null}
        </div>
      ) : source === 'local' ? (
        <>
          <div className="md-field">
            <label htmlFor="md-import-file"><span>{t('选择数据文件')}</span></label>
            <div className="md-path-line">
              <input readOnly value={file?.name ?? ''} placeholder={t('未选择文件')} aria-label={t('选择数据文件')} />
              <button type="button" className="md-btn is-mini md-folder-btn" aria-label={t('选择数据文件')} data-tooltip={t('选择数据文件')} onClick={() => fileRef.current?.click()}>
                <Icon name="folder" size={14} />
              </button>
            </div>
            <input id="md-import-file" ref={fileRef} className="md-file-hidden" type="file" accept=".json,application/json" onChange={event => setFile(event.target.files?.[0] ?? null)} />
          </div>
          <div className="md-form-foot">
            <button type="button" className="md-btn" onClick={() => setSource(null)}>{t('返回')}</button>
            <button type="button" className="md-btn is-primary" disabled={!file || busy} onClick={submitLocal}>{busy ? t('正在导入…') : t('导入')}</button>
          </div>
        </>
      ) : hasMigration ? (
        <MigrationStep key={`${source}:${includeSamples}`} migration={migration} includeSamples={includeSamples} partial={source === 'partial'}
          onChoosePartial={() => setSource('partial')} onBack={() => setSource(source === 'partial' ? 'media' : null)} onDone={onBack} />
      ) : null}
    </div>
  )
}

function ExportDialog({ onBack }) {
  const [includeSamples, setIncludeSamples] = React.useState(false)
  const state = useDesk(s => s.state)
  const submit = () => {
    const payload = buildExport(state, includeSamples)
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `writing-desk-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    const total = Object.values(payload.data).reduce((sum, rows) => sum + rows.length, 0)
    toast(t('已导出 {n} 条内容', { n: total }))
    onBack()
  }
  return (
    <div className="md-transfer-step">
      <p className="md-field-hint">{t('导出本插件的灵感、胶囊、作品、读者、角度、规则与风格；媒体文件不会一并打包。')}</p>
      <SampleToggle id="md-export-samples" checked={includeSamples} onChange={setIncludeSamples} />
      <div className="md-form-foot">
        <button type="button" className="md-btn" onClick={onBack}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('导出')}</button>
      </div>
    </div>
  )
}

const SAMPLE_COLLECTIONS = ['items', 'capsules', 'works', 'people', 'angles', 'skills', 'styles']

function countSamples(state) {
  return SAMPLE_COLLECTIONS.reduce((sum, key) => sum + (state?.[key] ?? []).filter(row => row.sample).length, 0)
}

function SampleCleanup({ count, onRequest }) {
  if (!count) return null
  return (
    <button type="button" className="md-btn is-danger" onClick={onRequest}><Icon name="trash" size={13} />{t('清空示例数据（{n}）', { n: count })}</button>
  )
}

function accountAvatarUrl(ref) {
  return /^images\//.test(ref)
    ? absoluteUrl(`/writing-desk/files/${ref.slice('images/'.length)}`)
    : absoluteUrl(ref)
}

export function SettingsDialog() {
  useLang()
  const open = useDesk(s => s.settingsOpen)
  const settings = useDesk(s => s.settings)
  const [form, setForm] = React.useState(null)
  const [migration, setMigration] = React.useState(null)
  const [transfer, setTransfer] = React.useState(null)
  const [picking, setPicking] = React.useState(false)
  const [clearing, setClearing] = React.useState(false)
  const sampleCount = useDesk(s => countSamples(s.state))
  const [connection, setConnection] = React.useState({ bridge: null, error: false, refreshing: false })
  const bridgeMonitor = React.useRef(null)
  const [themeOpen, setThemeOpen] = React.useState(false)
  const [avatarZoom, setAvatarZoom] = React.useState(false)
  const themeRef = React.useRef(null)
  const version = useVersionInfo()
  useEscapeLayer(() => setThemeOpen(false), themeOpen)
  useEscapeLayer(() => setAvatarZoom(false), avatarZoom)
  React.useEffect(() => {
    if (!themeOpen) return undefined
    const onPointerDown = event => { if (!themeRef.current?.contains(event.target)) setThemeOpen(false) }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [themeOpen])
  React.useEffect(() => { if (!open) setThemeOpen(false) }, [open])
  React.useEffect(() => {
    if (!open || !settings) return
    setForm({
      language: settings.language ?? 'auto',
      exportDir: settings.exportDir ?? '',
      autoArchive: settings.autoArchive !== false,
      defaultTheme: settings.defaultTheme ?? '',
      accountName: settings.accountName ?? '',
      accountAvatar: settings.accountAvatar ?? '',
    })
  }, [open, settings])
  React.useEffect(() => {
    if (!open) {
      setMigration(null)
      setTransfer(null)
      setPicking(false)
      setClearing(false)
      setConnection({ bridge: null, error: false, refreshing: false })
      return
    }
    let alive = true
    const monitor = createBridgeMonitor({ fetchStatus: fetchBridgeStatus, subscribeStatus: subscribeBridgeStatus, onChange: setConnection })
    bridgeMonitor.current = monitor
    monitor.start()
    previewMediaDesk().then(data => { if (alive) setMigration(data) }).catch(() => {})
    return () => { alive = false; monitor.stop(); bridgeMonitor.current = null }
  }, [open])
  if (!open || !form) return null
  const close = () => setDesk({ settingsOpen: false })
  const set = (key, value) => setForm(f => ({ ...f, [key]: value }))
  const refreshBridge = () => bridgeMonitor.current?.refresh()
  const chooseFolder = async () => {
    setPicking(true)
    try {
      const data = await pickFolder(form.exportDir || settings.defaultExportDir)
      if (data?.path) set('exportDir', data.path)
    } finally {
      setPicking(false)
    }
  }
  const chooseAvatar = async () => {
    setPicking(true)
    try {
      const file = await pickImageFile()
      if (!file) return
      const info = await uploadFile(file)
      if (info?.src) set('accountAvatar', info.src)
    } catch (err) {
      report(err)
    } finally {
      setPicking(false)
    }
  }
  const themeOptions = [{ id: '', name: t('跟随作品') }, ...TEMPLATES.map(row => ({ id: row.id, name: t(row.name) }))]
  const currentTheme = themeOptions.find(option => option.id === form.defaultTheme) ?? themeOptions[0]
  const title = transfer === 'import' ? t('导入数据') : transfer === 'export' ? t('导出数据') : t('设置')
  const content = (
    <Dialog title={title} onClose={close} width={520}>
      {transfer === 'import' ? (
        <ImportDialog migration={migration} onBack={() => setTransfer(null)} />
      ) : transfer === 'export' ? (
        <ExportDialog onBack={() => setTransfer(null)} />
      ) : (
        <form className="md-form" onSubmit={async (event) => {
          event.preventDefault()
          if (await saveSettings({ language: form.language, exportDir: form.exportDir, autoArchive: form.autoArchive, defaultTheme: form.defaultTheme, accountName: form.accountName, accountAvatar: form.accountAvatar })) close()
        }}>
          <div className="md-field">
            <span>{t('语言')}</span>
            <div className="md-presets" role="radiogroup" aria-label={t('语言')}>
              {LANGUAGES.map(option => (
                <button type="button" key={option.value} role="radio" aria-checked={form.language === option.value} className={form.language === option.value ? 'is-on' : ''} onClick={() => { set('language', option.value); saveSettings({ language: option.value }) }}>{option.label()}</button>
              ))}
            </div>
          </div>
          <div className="md-field">
            <label className="md-setting-row">
              <span>{t('发布后自动归档')}</span>
              <input
                type="checkbox"
                role="switch"
                aria-checked={form.autoArchive}
                checked={form.autoArchive}
                {...({ switch: '' })}
                onChange={event => {
                  const checked = event.target.checked
                  set('autoArchive', checked)
                  saveSettings({ autoArchive: checked })
                }}
              />
            </label>
            {!form.autoArchive ? <p className="md-field-hint">{t('关掉后，发布过的作品会留在未发布里，需要你自己归档。')}</p> : null}
          </div>
          <div className="md-field">
            <span>{t('默认排版风格')}</span>
            <div className="md-select" ref={themeRef}>
              <button
                type="button"
                className="md-select-button"
                aria-expanded={themeOpen}
                onClick={() => setThemeOpen(open => !open)}
              >
                <span>{currentTheme.name}</span>
                <Icon name="chevD" size={13} />
              </button>
              {themeOpen ? (
                <div className="md-select-menu" role="group" aria-label={t('默认排版风格')}>
                  {themeOptions.map(option => (
                    <button
                      type="button"
                      key={option.id || 'work'}
                      className={`md-select-option ${form.defaultTheme === option.id ? 'is-on' : ''}`}
                      aria-pressed={form.defaultTheme === option.id}
                      autoFocus={form.defaultTheme === option.id}
                      onClick={() => { set('defaultTheme', option.id); setThemeOpen(false) }}
                    >
                      <span>{option.name}</span>
                      {form.defaultTheme === option.id ? <Icon name="check" size={13} /> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className="md-field">
            <span>{t('预览署名')}</span>
            <div className="md-path-line">
              <div className="md-account-byline">
                <button type="button" className="md-account-avatar-btn" aria-label={t('放大预览')} data-tooltip={t('放大预览')} onClick={() => setAvatarZoom(true)}>
                  <img className="md-account-avatar" alt={t('头像')} src={form.accountAvatar ? accountAvatarUrl(form.accountAvatar) : AVATAR_URI} />
                </button>
                <button type="button" className="md-btn is-mini md-folder-btn" disabled={picking} aria-label={t('上传头像')} data-tooltip={t('上传头像')} onClick={chooseAvatar}>
                  <Icon name="folder" size={14} />
                </button>
              </div>
              <input value={form.accountName} maxLength={60} onChange={e => set('accountName', e.target.value)} placeholder={t('烨笙总Yes')} aria-label={t('预览署名')} />
              {form.accountAvatar ? (
                <button type="button" className="md-btn is-mini" onClick={() => set('accountAvatar', '')}>{t('恢复默认')}</button>
              ) : null}
            </div>
            <p className="md-field-hint">{t('预览阅读视图头部显示的头像与名称；作品里也可以单独改名。')}</p>
          </div>
          {avatarZoom ? (
            <div className="md-account-zoom" role="dialog" aria-label={t('放大预览')} onClick={() => setAvatarZoom(false)}>
              <img alt={t('头像')} src={form.accountAvatar ? accountAvatarUrl(form.accountAvatar) : AVATAR_URI} />
            </div>
          ) : null}
          <div className="md-field">
            <span>{t('成稿保存到')}</span>
            <div className="md-path-line">
              <input value={form.exportDir} onChange={e => set('exportDir', e.target.value)} placeholder={settings.defaultExportDir} />
              <button type="button" className="md-btn is-mini md-folder-btn" disabled={picking} aria-label={t('选择文件夹')} data-tooltip={t('选择文件夹')} onClick={chooseFolder}>
                <Icon name="folder" size={14} />
              </button>
            </div>
            <p className="md-field-hint">{t('作品第一次保存时会让你确认文件夹，之后直接写回同一处。')}</p>
          </div>
          <div className="md-field">
            <span>{t('浏览器扩展')}</span>
            <BridgeRow {...connection} onRefresh={refreshBridge} />
          </div>
          <div className="md-version">
            <span>{t('版本')} {version?.current ? `v${version.current}` : '—'}</span>
            {version?.updateAvailable ? <a href={updateUrl(version)} target="_blank" rel="noreferrer">{t('有新版本 ↑ v{version}', { version: version.latest })}</a> : null}
          </div>
          <div className="md-data-actions">
            <SampleCleanup count={sampleCount} onRequest={() => setClearing(true)} />
            <button type="button" className="md-btn" onClick={() => setTransfer('import')}><Icon name="folder" size={13} />{t('导入')}</button>
            <button type="button" className="md-btn" onClick={() => setTransfer('export')}><Icon name="upload" size={13} />{t('导出')}</button>
          </div>
          <div className="md-form-foot">
            <span className="md-grow" />
            <button type="button" className="md-btn" onClick={close}>{t('取消')}</button>
            <button type="submit" className="md-btn is-primary">{t('保存')}</button>
          </div>
        </form>
      )}
    </Dialog>
  )
  return (
    <>
      {content}
      {clearing ? (
        <ConfirmAction title={t('清空示例数据')}
          message={<>{t('将删除全部示例灵感、胶囊与作品。')}<br />{t('你的内容与预设风格会保留。')}</>}
          confirmLabel={t('删除 {n} 条', { n: sampleCount })}
          danger
          onConfirm={() => { setClearing(false); dispatchOps([{ op: 'clear_samples' }], { label: t('清空示例数据') }) }}
          onClose={() => setClearing(false)}
        />
      ) : null}
    </>
  )
}
