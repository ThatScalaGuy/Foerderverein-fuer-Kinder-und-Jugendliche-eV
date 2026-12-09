import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// Dev only: deep links below /intern/ load the internal entry, all other pages the public one.
function history(): Plugin {
  return {
    name: 'fv-history',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '/'
        const p = url.split('?')[0]
        const asset = p.includes('.') || p.startsWith('/@') || p.startsWith('/src/') || p.startsWith('/node_modules/')
        const backend = p.startsWith('/api/') || p.startsWith('/anmelden') || p.startsWith('/abmelden')
        if (!asset && !backend) req.url = p === '/intern' || p.startsWith('/intern/') ? '/intern/index.html' : '/index.html'
        next()
      })
    },
  }
}

// The dist folder is embedded by Go and must keep its .keep file in git.
function keep(dir: string): Plugin {
  return { name: 'fv-keep', closeBundle: () => writeFileSync(resolve(dir, 'dist/.keep'), '') }
}

export function config(dir: string, port: number) {
  const backend = `http://127.0.0.1:${port}`
  return defineConfig({
    root: dir,
    input: { main: resolve(dir, 'index.html'), intern: resolve(dir, 'intern/index.html') },
    build: { outDir: resolve(dir, 'dist'), emptyOutDir: true, target: 'es2022' },
    plugins: [history(), keep(dir)],
    server: { proxy: { '/api': backend, '/anmelden': backend, '/abmelden': backend } },
  })
}
