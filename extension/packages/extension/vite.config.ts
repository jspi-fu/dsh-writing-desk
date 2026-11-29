import { defineConfig, transformWithEsbuild } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import yaml from '@modyfi/vite-plugin-yaml'
import { resolve } from 'path'
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import baseManifest from './manifest.json'

const manifest = baseManifest

// 复制静态文件并修改 manifest 的插件
function copyStaticFilesPlugin() {
  return {
    name: 'copy-static-files',
    async writeBundle() {
      // 复制 reader 脚本（避免被 vite 转换为 ES modules）
      // 唯一来源是 src/lib/reader/，与打包引用共用一份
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

      // 修改输出的 manifest.json，添加 reader 脚本到 content_scripts
      const manifestPath = resolve(__dirname, 'dist/manifest.json')
      if (existsSync(manifestPath)) {
        const manifestContent = JSON.parse(readFileSync(manifestPath, 'utf-8'))

        // 在 content_scripts 开头添加 reader 脚本
        // 不设置 world，使用默认的 ISOLATED world，与 extractor 共享全局变量
        const readerContentScript = {
          js: ['reader.js', 'Readability.js'],
          matches: ['http://*/*', 'https://*/*'],
          run_at: 'document_start'
        }

        // 添加到 content_scripts 数组开头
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
    // 静态文件全部由 copyStaticFilesPlugin 下发，无 public 目录
    publicDir: false,
    plugins: [
      {
        name: 'worker-markdown-entities',
        enforce: 'pre',
        resolveId(source, importer) {
          // Markdown 解析也运行在 Service Worker；该依赖的 browser 入口依赖 document。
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
      // 开发模式下覆盖 PROD 标志，让 logger 输出 debug 日志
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
    // 开发模式: 不压缩，生成 sourcemap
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
