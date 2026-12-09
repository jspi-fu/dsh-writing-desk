export function latestMarketVersion(registry) {
  const version = registry?.['dist-tags']?.latest
  if (!version) throw new Error('npm registry 上没有 latest 标签')
  const manifest = registry.versions?.[version]
  if (!manifest) throw new Error(`npm registry 上没有 ${version} 的 package.json`)

  const range = manifest.engines?.dsh
  if (typeof range !== 'string' || range.trim() === '') {
    throw new Error(`${version} 的 package.json 没有 engines.dsh，插件市场要求每个列出的版本都声明它`)
  }

  const published = registry.time?.[version]
  const publishTimestamp = published === undefined ? Number.NaN : Math.floor(Date.parse(published) / 1000)
  if (!Number.isInteger(publishTimestamp) || publishTimestamp < 0) {
    throw new Error(`${version} 的发布时间读不出来：${JSON.stringify(published)}`)
  }

  return { version, publishTimestamp, source: { type: 'npm' }, engines: { dsh: range } }
}
