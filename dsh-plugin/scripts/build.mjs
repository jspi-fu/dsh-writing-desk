import { build, context, transform } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

export const options = {
  entryPoints: ['client/index.jsx'],
  outfile: 'dist/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'chrome120',
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  external: ['react', 'react-dom'],
  loader: { '.css': 'text', '.png': 'dataurl' },
  plugins: [{
    name: 'minify-css-text',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, async ({ path }) => {
        const source = await readFile(path, 'utf8')
        const result = await transform(source, { loader: 'css', minify: true, target: 'chrome120', legalComments: 'inline' })
        return { contents: result.code, loader: 'text' }
      })
    },
  }],
  minify: !process.argv.includes('--watch'),
  legalComments: 'eof',
  banner: { js: `window.__ModuleLoader__.load({id:${JSON.stringify(pkg.name)},factory:(require)=>{const module={exports:{}};const exports=module.exports;` },
  footer: { js: 'return module.exports}})' },
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--watch')) {
    const ctx = await context(options)
    await ctx.watch()
    console.log('watching client/')
  } else {
    const result = await build({ ...options, metafile: true })
    const size = Object.values(result.metafile.outputs)[0].bytes
    console.log(`dist/client.js ${(size / 1024).toFixed(1)} KB`)
  }
}
