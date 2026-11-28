import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { VITE_API_URL } = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react()],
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
