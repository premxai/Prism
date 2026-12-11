import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Serves `api/lesson.ts` under `vite dev`, so the app runs locally exactly as it does on
 * Vercel (same handler, same NDJSON stream) without needing the Vercel CLI.
 */
function apiDev(): Plugin {
  return {
    name: 'vt-api-dev',
    apply: 'serve',
    // Vite only hands VITE_* values to the browser and leaves process.env alone, so load the
    // server's variables from .env here. Anything already set in the shell wins.
    configResolved(config) {
      for (const [name, value] of Object.entries(loadEnv(config.mode, config.root, ''))) process.env[name] ??= value
    },
    configureServer(server) {
      server.middlewares.use('/api/lesson', (req, res, next) => {
        if (req.method !== 'POST') return next()
        void (async () => {
          const { default: handler } = await server.ssrLoadModule('/api/lesson.ts')
          await handler(req, res)
        })().catch((err: unknown) => {
          res.statusCode = 500
          res.end(String(err))
        })
      })
    }
  }
}

export default defineConfig({
  plugins: [react(), apiDev()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 }
})
