import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { VITE_API_URL } = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react(), {
      name: 'taskflow-offline-shell',
      apply: 'build',
      enforce: 'post',
      generateBundle(_options, bundle) {
        const worker = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
        const files = ['/', '/favicon.svg', '/manifest.webmanifest', '/pwa-192.png', '/pwa-512.png',
          ...Object.keys(bundle).filter(file => file.startsWith('assets/')).map(file => '/' + file).sort()]
        const version = createHash('sha256').update(worker + JSON.stringify(files)).digest('hex').slice(0, 16)
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker.replace('__TASKFLOW_BUILD__', JSON.stringify(version))
            .replace('__TASKFLOW_FILES__', JSON.stringify(files)),
        })
      },
    }],
    server: {
      proxy: {
        '/browser-session': {
          target: VITE_API_URL || 'http://localhost:5143',
          changeOrigin: true,
        },
      },
    },
  }
})
