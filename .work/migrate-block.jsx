function MigrateGroup({ id, title, hint, checked, disabled = false, rows = [], known, pickedKeys, onToggle, onEntry, renderRow }) {
  const inputId = `md-migrate-${id}`
  const count = rows.filter(row => pickedKeys.has(row.key)).length
  return (
    <div className={`md-migrate-group ${checked ? 'is-on' : ''}`}>
      <label className="md-migrate-row" htmlFor={inputId}>
        <input id={inputId} type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
        <span><strong>{title}</strong><small>{hint}</small></span>
      </label>
      {known && rows.length ? (
        <details className="md-migrate-detail">
          <summary>{t('选择具体内容')} <span>{count}/{rows.length}</span></summary>
          <div className="md-migrate-entries">
            {rows.map(row => {
              const rowId = `${inputId}-${row.key}`
              return (
                <label className="md-migrate-entry" htmlFor={rowId} key={row.key}>
                  <input id={rowId} type="checkbox" checked={pickedKeys.has(row.key)} disabled={disabled} onChange={() => onEntry(row.key)} />
                  <span>{renderRow ? renderRow(row) : (row.name || t('未命名'))}</span>
                </label>
              )
            })}
          </div>
        </details>
      ) : null}
    </div>
  )
}

function MigrationStep({ migration, includeSamples, onBack, onDone }) {
  const entries = migration?.entries
  // Host 旧版本没有逐条清单：这时只做整组开关，点击照样生效。
  const rowsOf = name => {
    const list = Array.isArray(entries?.[name]) ? entries[name] : null
    return list ? list.filter(row => includeSamples || !row?.sample) : []
  }
  const rows = React.useMemo(() => ({
    items: rowsOf('items'),
    schedule: rowsOf('items'),
    angles: rowsOf('angles'),
    people: rowsOf('people'),
    styles: rowsOf('styles'),
  }), [entries, includeSamples])
  const [state, setState] = React.useState(() => initialMigrateState(rows, includeSamples))
  const [migrating, setMigrating] = React.useState(false)
  const toggle = group => setState(s => toggleGroup(s, group, rows, includeSamples))
  const active = {
    items: isGroupOn(state, 'items'),
    schedule: isGroupOn(state, 'schedule'),
    taxonomy: isGroupOn(state, 'taxonomy'),
    styles: isGroupOn(state, 'styles'),
  }
  const activeGroups = Object.values(active).filter(Boolean).length
  const selectedItems = rows.items.filter(row => state.picked.items.has(row.key))
  const selectedSchedule = rows.schedule.filter(row => state.picked.schedule.has(row.key))
  const itemCount = state.known.items ? selectedItems.length : (migration.total ?? 0)
  const mediaCount = state.known.items ? selectedItems.filter(row => row.media).length : (migration.media ?? 0)
  const scheduledCount = state.known.schedule ? selectedSchedule.filter(row => row.scheduled).length : (migration.scheduled ?? 0)
  const publishedCount = state.known.schedule ? selectedSchedule.filter(row => row.published).length : (migration.published ?? 0)
  const angleCount = state.known.angles ? state.picked.angles.size : (migration.angles ?? 0)
  const peopleCount = state.known.people ? state.picked.people.size : (migration.people ?? 0)
  const styleCount = state.known.styles ? state.picked.styles.size : (migration.styles ?? 0)
  const taxonomyRows = [
    ...rows.angles.map(row => ({ ...row, key: `a-${row.key}`, group: 'angles' })),
    ...rows.people.map(row => ({ ...row, key: `p-${row.key}`, group: 'people' })),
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
      <p className="md-field-hint">{t('旧工作台的数据会被复制，不会删除原文件。默认全选；示例数据默认不搬，展开分组可逐条选择。')}</p>
      <div className="md-migrate-groups">
        <MigrateGroup
          id="items" title={t('灵感和媒体文件')}
          hint={t('{n} 条灵感 · {m} 个媒体', { n: itemCount, m: mediaCount })}
          checked={active.items} known={state.known.items} rows={rows.items} pickedKeys={state.picked.items}
          onToggle={() => toggle('items')} onEntry={key => setState(s => toggleEntry(s, 'items', key))}
          renderRow={row => <>{row.name || t('未命名')}{row.sample ? <em>{t('示例')}</em> : null}</>}
        />
        <MigrateGroup
          id="schedule" title={t('排期与发布状态')}
          hint={t('{n} 条排期 · {p} 条已发布', { n: scheduledCount, p: publishedCount })}
          checked={active.schedule} disabled={!active.items} known={state.known.schedule} rows={rows.schedule} pickedKeys={state.picked.schedule}
          onToggle={() => toggle('schedule')} onEntry={key => setState(s => toggleEntry(s, 'schedule', key))}
          renderRow={row => <>{row.name || t('未命名')}<em>{row.scheduled ? t('已排期') : t('未排期')}</em></>}
        />
        <MigrateGroup
          id="taxonomy" title={t('角度与读者')}
          hint={t('{a} 个角度 · {p} 位读者', { a: angleCount, p: peopleCount })}
          checked={active.taxonomy} known={state.known.angles && state.known.people} rows={taxonomyRows} pickedKeys={taxonomyPicked}
          onToggle={() => toggle('taxonomy')}
          onEntry={key => {
            const [prefix, ...rest] = key.split('-')
            setState(s => toggleEntry(s, prefix === 'a' ? 'angles' : 'people', rest.join('-')))
          }}
          renderRow={row => <><em>{row.group === 'angles' ? t('角度') : t('读者')}</em>{row.name || t('未命名')}</>}
        />
        <MigrateGroup
          id="styles" title={t('风格')}
          hint={t('{n} 张风格卡', { n: styleCount })}
          checked={active.styles} known={state.known.styles} rows={rows.styles} pickedKeys={state.picked.styles}
          onToggle={() => toggle('styles')} onEntry={key => setState(s => toggleEntry(s, 'styles', key))}
        />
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