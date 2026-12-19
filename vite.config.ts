import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { appendFile, readdir, readFile, rename, rm, rmdir, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// --- 便签 / 语音清单 ---
// 统计 public/ 下指定文件夹里"后缀正确"的文件，生成 <文件夹>/index.json（文件名数组）。
// 页面启动时只读取这份清单，不再按编号逐个探测；伸出食指时再按清单加载具体文件。
//   开发模式（npm run dev / tauri dev）：每次请求清单时实时读取文件夹，增删文件后刷新页面即可
//   构建模式（vite build / 打包）：构建时读取文件夹，把清单写进 dist/，随安装包一起打包
const MEDIA_MANIFESTS: { dir: string; extensions: string[] }[] = [
  { dir: 'photos', extensions: ['.jpg', '.jpeg', '.png', '.webp'] }, // top.* 为树顶照片，其余为树身照片
  { dir: 'notes', extensions: ['.txt'] },
  { dir: 'voices', extensions: ['.m4a', '.mp3'] },
]
const MANIFEST_NAME = 'index.json'

function mediaManifest(rules: typeof MEDIA_MANIFESTS): Plugin {
  let publicDir = ''
  let outDir = ''
  let isBuild = false

  // 读取文件夹，返回后缀正确的文件名（自然排序：1, 2, 10 而不是 1, 10, 2）
  const listFiles = async (dir: string, extensions: string[]) => {
    let entries
    try {
      entries = await readdir(path.join(publicDir, dir), { withFileTypes: true })
    } catch {
      return [] // 文件夹不存在
    }
    return entries
      .filter(e => e.isFile() && !e.name.startsWith('.') && extensions.includes(path.extname(e.name).toLowerCase()))
      .map(e => e.name)
      .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
  }

  return {
    name: 'media-manifest',
    configResolved(config) {
      publicDir = config.publicDir
      outDir = path.resolve(config.root, config.build.outDir)
      isBuild = config.command === 'build'
    },
    configureServer(server) {
      // 放在 Vite 内置中间件之前，避免请求被 public/ 静态服务或 SPA 回退处理
      server.middlewares.use(async (req, res, next) => {
        const url = (req.url ?? '').split('?')[0]
        const rule = rules.find(r => url === `/${r.dir}/${MANIFEST_NAME}`)
        if (!rule) return next()
        const files = await listFiles(rule.dir, rule.extensions)
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(files))
      })
    },
    async closeBundle() {
      if (!isBuild) return // 开发服务器关闭时也会触发 closeBundle，此时不写 dist/
      for (const { dir, extensions } of rules) {
        const files = await listFiles(dir, extensions)
        await mkdir(path.join(outDir, dir), { recursive: true })
        await writeFile(path.join(outDir, dir, MANIFEST_NAME), JSON.stringify(files), 'utf-8')
        console.log(`[media-manifest] ${dir}/: ${files.length} 个文件`)
      }
    },
  }
}

// --- 开发模式的用户设置文件 ---
// 浏览器中运行 npm run dev 时，页面无法直接写文件：由开发服务器代为读写项目根目录的 user-settings.yaml
// （已加入 .gitignore）。桌面端由 Tauri 写到系统的应用配置目录，构建后的网页写到 localStorage，见 src/lib/userSettings.ts
// 只接受来自本页面的请求：带了 Origin 头时，其主机必须与开发服务器一致
const isSameOrigin = (origin: string | undefined, host: string | undefined) => {
  if (!origin) return true
  try {
    return new URL(origin).host === host
  } catch {
    return false // 例如沙箱 iframe 发出的 Origin: null
  }
}

const USER_SETTINGS_ENDPOINT = '/__user-settings'
const USER_SETTINGS_FILE = 'user-settings.yaml'
const USER_SETTINGS_MAX_BYTES = 64 * 1024

function userSettingsDevStore(): Plugin {
  let file = ''
  return {
    name: 'user-settings',
    apply: 'serve',
    configResolved(config) {
      file = path.resolve(config.root, USER_SETTINGS_FILE)
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== USER_SETTINGS_ENDPOINT) return next()
        if (!isSameOrigin(req.headers.origin, req.headers.host)) {
          res.statusCode = 403
          return res.end()
        }
        res.setHeader('Cache-Control', 'no-store')
        if (req.method === 'GET') {
          try {
            const text = await readFile(file, 'utf-8')
            res.setHeader('Content-Type', 'text/yaml; charset=utf-8')
            res.end(text)
          } catch {
            res.statusCode = 404 // 还没有保存过设置
            res.end()
          }
          return
        }
        if (req.method === 'PUT') {
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of req) {
            size += (chunk as Buffer).length
            if (size > USER_SETTINGS_MAX_BYTES) {
              res.statusCode = 413
              return res.end()
            }
            chunks.push(chunk as Buffer)
          }
          // 先写临时文件再替换，写到一半中断也不会留下损坏的设置文件
          const tmp = `${file}.tmp`
          try {
            await writeFile(tmp, Buffer.concat(chunks).toString('utf-8'), 'utf-8')
            await rename(tmp, file)
            res.statusCode = 204
          } catch (err) {
            console.warn('[user-settings] 保存失败', err)
            res.statusCode = 500
          }
          return res.end()
        }
        return next()
      })
    },
  }
}

// --- 开发模式的性能日志 ---
// 页面（src/lib/perfLog.ts）每隔几秒把日志发过来，这里追加写入项目根目录 perf-logs/<页面打开时间>.log（已加入 .gitignore），
// 并在回复中附带系统 CPU 利用率（所有核的平均值、最忙的一个核）和系统内存占用。
// 浏览器页面读不到 CPU 利用率，所以由开发服务器用 os.cpus() 计算；统计的是整台电脑，不只是本应用
const PERF_LOG_ENDPOINT = '/__perf-log' // 与 src/lib/perfLog.ts 保持一致
const PERF_LOG_DIR = 'perf-logs'
const PERF_LOG_MAX_BYTES = 512 * 1024

type CpuSample = { idle: number; total: number }[]
const sampleCpu = (): CpuSample => os.cpus().map(({ times: t }) => ({ idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq }))

function perfLogDevStore(): Plugin {
  let dir = ''
  let lastCpu = sampleCpu()
  // 距上次请求以来的 CPU 利用率（%）
  const cpuUsage = () => {
    const now = sampleCpu()
    const perCore = now.map((c, i) => {
      const prev = lastCpu[i]
      const total = prev ? c.total - prev.total : 0
      return total > 0 ? (1 - (c.idle - prev.idle) / total) * 100 : 0
    })
    lastCpu = now
    const avg = perCore.reduce((s, v) => s + v, 0) / Math.max(1, perCore.length)
    return { cpu: Math.round(avg), maxCore: Math.round(Math.max(0, ...perCore)) }
  }
  return {
    name: 'perf-log',
    apply: 'serve',
    configResolved(config) {
      dir = path.resolve(config.root, PERF_LOG_DIR)
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== PERF_LOG_ENDPOINT || req.method !== 'POST') return next()
        if (!isSameOrigin(req.headers.origin, req.headers.host)) {
          res.statusCode = 403
          return res.end()
        }
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of req) {
          size += (chunk as Buffer).length
          if (size > PERF_LOG_MAX_BYTES) {
            res.statusCode = 413
            return res.end()
          }
          chunks.push(chunk as Buffer)
        }
        try {
          const { session, lines } = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as { session?: unknown; lines?: unknown }
          // session 用作文件名，只接受数字、字母和短横线
          if (typeof session !== 'string' || !/^[\w-]{1,40}$/.test(session) || !Array.isArray(lines)) {
            res.statusCode = 400
            return res.end()
          }
          const text = lines.filter((l): l is string => typeof l === 'string').map(l => `${l}\n`).join('')
          await mkdir(dir, { recursive: true })
          await appendFile(path.join(dir, `${session}.log`), text, 'utf-8')
        } catch (err) {
          console.warn('[perf-log] 写入失败', err)
          res.statusCode = 500
          return res.end()
        }
        const memUsed = Math.round((1 - os.freemem() / os.totalmem()) * 100)
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify({ ...cpuUsage(), memUsed }))
      })
    },
  }
}

// public/ 下的内容会原样复制进 dist/，并被 Tauri 打进安装包。
// 这里列出"代码没有用到"的目录：构建后只保留 keep 中的文件，其余删除，以减小安装包体积。
// 注意：如果在代码里换用了别的 HDR / 模型，需要把对应文件名加进 keep。
const PRUNE_PUBLIC_DIRS: { dir: string; keep: string[] }[] = [
  { dir: 'hdri', keep: ['dikhololo_night_1k.hdr'] }, // 与 src/config.ts 中的 ENVIRONMENT_HDR 保持一致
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
  plugins: [react(), prunePublicAssets(PRUNE_PUBLIC_DIRS), mediaManifest(MEDIA_MANIFESTS), userSettingsDevStore(), perfLogDevStore()],
  // Tauri 开发模式需要固定端口（与 src-tauri/tauri.conf.json 中的 devUrl 一致）
  clearScreen: false,
  // 手势识别线程（src/gesture/gestureWorker.ts）使用 ES 模块格式，开发和构建一致
  worker: { format: 'es' },
  server: {
    port: 5173,
    strictPort: true,
  },
})
