import { defineConfig, transformWithEsbuild } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import yaml from '@modyfi/vite-plugin-yaml'
import { resolve } from 'path'
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import baseManifest from './manifest.json'

const manifest = baseManifest

function copyStaticFilesPlugin() {
  return {
    name: 'copy-static-files',
    async writeBundle() {
      const readerDir = resolve(__dirname, 'src/lib/reader')
      const distDir = resolve(__dirname, 'dist')

      const readerFiles = ['reader.js', 'Readability.js']
      for (const file of readerFiles) {
        const sourcePath = resolve(readerDir, file)
        const source = readFileSync(sourcePath, 'utf8')
        const result = await transformWithEsbuild(source, file, {
          loader: 'js',
          minify: true,
          target: 'chrome120',
          legalComments: 'inline',
        })
        writeFileSync(resolve(distDir, file), result.code)
        console.log(`[copy-static] Minified ${file}`)
      }

      const manifestPath = resolve(__dirname, 'dist/manifest.json')
      if (existsSync(manifestPath)) {
        const manifestContent = JSON.parse(readFileSync(manifestPath, 'utf-8'))

        const readerContentScript = {
          js: ['reader.js', 'Readability.js'],
          matches: ['http://*/*', 'https://*/*'],
          run_at: 'document_start'
        }

        manifestContent.content_scripts = [
          readerContentScript,
          ...manifestContent.content_scripts
        ]

        writeFileSync(manifestPath, JSON.stringify(manifestContent, null, 2))
        console.log('[copy-static] Updated manifest.json with reader scripts')
      }
    }
  }
}

export default defineConfig(({ mode }) => {
  const isDev = mode === 'development'
  return {
    publicDir: false,
    plugins: [
      {
        name: 'worker-markdown-entities',
        enforce: 'pre',
        resolveId(source, importer) {
          if (source === 'decode-named-character-reference' && importer) {
            return createRequire(importer).resolve(source)
          }
        },
      },
      react(),
      yaml(),
      crx({ manifest }),
      copyStaticFilesPlugin(),
    ],
    define: {
      'import.meta.env.PROD': JSON.stringify(!isDev),
      'import.meta.env.DEV': JSON.stringify(isDev),
    },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@wechatsync/core': resolve(__dirname, '../core/src'),
    },
  },
  build: {
    minify: isDev ? false : 'esbuild',
    sourcemap: isDev ? 'inline' : false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        preprocessor: resolve(__dirname, 'src/preprocessor/index.html'),
      },
    },
  },
}})
