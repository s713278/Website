import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { demoFrameResponse } from './src/modules/marketing/lib/demo-store-frame.ts'
import { DEFAULT_API_BASE, productCrawlerHtml } from './src/shared/lib/share-crawler.ts'
import { isShareCrawler } from './src/shared/lib/share-preview.ts'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const apiBase =
  loadEnv(process.env.NODE_ENV === 'production' ? 'production' : 'development', rootDir, '')
    .VITE_API_BASE_URL?.trim() || DEFAULT_API_BASE


function demoStoreFrame(): Plugin {
  const middleware = (
    req: {
      method?: string
      url?: string
      headers: { host?: string; 'content-type'?: string; accept?: string; authorization?: string }
      on: (event: 'data' | 'end' | 'error', listener: (chunk?: Buffer) => void) => void
    },
    res: {
      statusCode: number
      setHeader: (key: string, value: string) => void
      end: (body?: string | Buffer) => void
    },
    next: () => void,
  ) => {
    if (!req.url?.startsWith('/demo-frame/')) {
      next()
      return
    }
    const chunks: Buffer[] = []
    req.on('data', (chunk) => {
      if (chunk) chunks.push(chunk)
    })
    req.on('error', () => {
      res.statusCode = 502
      res.end('Demo store preview is unavailable.')
    })
    req.on('end', () => {
      const method = req.method ?? 'GET'
      const headers = new Headers()
      if (req.headers.accept) headers.set('accept', req.headers.accept)
      if (req.headers['content-type']) headers.set('content-type', req.headers['content-type'])
      if (req.headers.authorization) headers.set('authorization', req.headers.authorization)
      const request = new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
      })
      void demoFrameResponse(request)
        .then(async (response) => {
          if (!response) {
            next()
            return
          }
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()))
        })
        .catch(() => {
          res.statusCode = 502
          res.end('Demo store preview is unavailable.')
        })
    })
  }
  return {
    name: 'demo-store-frame',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

function productSharePreview(apiBase: string): Plugin {
  return {
    name: 'product-share-preview',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const agent = String(req.headers['user-agent'] ?? '')
        if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.url || !isShareCrawler(agent)) {
          return next()
        }
        const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
          method: req.method,
          headers: { 'user-agent': String(req.headers['user-agent'] ?? '') },
        })
        void productCrawlerHtml(request, apiBase)
          .then((html) => {
            if (!html) return next()
            res.statusCode = 200
            res.setHeader('content-type', 'text/html; charset=utf-8')
            res.end(req.method === 'HEAD' ? undefined : html)
          })
          .catch(() => next())
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), demoStoreFrame(), productSharePreview(apiBase)],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, './src'),
      '@mithra/api-client': path.resolve(rootDir, './packages/api-client/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/__local_vendor_billing_test': {
        target: 'http://127.0.0.1:4179',
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/__local_vendor_billing_test/, ''),
      },
    },
  },
})
