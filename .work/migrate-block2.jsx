function MigrateSection({ id, title, hint, checked, known, onToggleAll, children }) {
  return (
    <section className={`md-migrate-section ${checked ? 'is-on' : ''}`}>
      <div className="md-migrate-section-head">
        <label className="md-migrate-row" htmlFor={`md-migrate-${id}`}>
          <input id={`md-migrate-${id}`} type="checkbox" checked={checked} onChange={onToggleAll} />
          <span><strong>{title}</strong><small>{hint}</small></span>
        </label>
      </div>
      {known ? <div className="md-migrate-entries">{children}</div> : null}
    </section>
  )
}

export function MigrationStep({ migration, includeSamples, onBack, onDone }) {
  const entries = migration?.entries
  // 旧 Host 没有逐条清单：null 表示「未知」，这时只能整组开关，点击照样生效。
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
  const activeGroups = Object.values(active).filter(Boolean).length
  const itemCount = state.known.items ? state.picked.items.size : (migration.total ?? 0)
  const mediaCount = state.known.items
    ? lists.items.filter(row => state.picked.items.has(row.key) && row.media).length
    : (migration.media ?? 0)
  const angleCount = state.known.angles ? state.picked.angles.size : (migration.angles ?? 0)
  const peopleCount = state.known.people ? state.picked.people.size : (migration.people ?? 0)
  const styleCount = state.known.styles ? state.picked.styles.size : (migration.styles ?? 0)
  const taxonomyRows = [
    ...lists.angles.map(row => ({ ...row, key: `a-${row.key}`, group: 'angles' })),
    ...lists.people.map(row => ({ ...row, key: `p-${row.key}`, group: 'people' })),
  ]
  const taxonomyPicked = new Set([
    ...[...state.picked.angles].map(key => `a-${key}`),
    ...[...state.picked.people].map(key => `p-${key}`),
  ])
  const submit = async () => {
    if (!activeGroups) return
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
  return (
    <div className="md-migrate-step">
      <p className="md-field-hint">{t('勾选要复制的内容，默认全选；点一行可以只挑其中一条。')}</p>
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
                <label className="md-migrate-entry" htmlFor={`md-item-${row.key}`}>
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
            <label className="md-migrate-entry" htmlFor={`md-tax-${row.key}`} key={row.key}>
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
            <label className="md-migrate-entry" htmlFor={`md-style-${row.key}`} key={row.key}>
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