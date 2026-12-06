import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readdir, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'

// public/ 下的内容会原样复制进 dist/，并被 Tauri 打进安装包。
// 这里列出"代码没有用到"的目录：构建后只保留 keep 中的文件，其余删除，以减小安装包体积。
// 注意：如果在代码里换用了别的 HDR / 模型，需要把对应文件名加进 keep。
const PRUNE_PUBLIC_DIRS: { dir: string; keep: string[] }[] = [
  { dir: 'hdri', keep: ['dikhololo_night_1k.hdr'] }, // <Environment files="/hdri/dikhololo_night_1k.hdr" />
  { dir: 'models', keep: [] },                         // 目前没有用到任何模型
]

function prunePublicAssets(rules: typeof PRUNE_PUBLIC_DIRS): Plugin {
  let outDir = 'dist'
  return {
    name: 'prune-public-assets',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      for (const { dir, keep } of rules) {
        const target = path.join(outDir, dir)
        let entries: string[]
        try {
          entries = await readdir(target)
        } catch {
          continue // 目录不存在
        }
        const removed = entries.filter(name => !keep.includes(name))
        await Promise.all(removed.map(name => rm(path.join(target, name), { recursive: true, force: true })))
        if (removed.length) console.log(`[prune-public-assets] ${dir}/: 移除 ${removed.length} 个未使用的文件`)
        // 目录清空后一并删除
        if (removed.length === entries.length) await rmdir(target).catch(() => {})
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), prunePublicAssets(PRUNE_PUBLIC_DIRS)],
  // Tauri 开发模式需要固定端口（与 src-tauri/tauri.conf.json 中的 devUrl 一致）
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
})
