import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { demoFrameResponse } from './src/modules/marketing/lib/demo-store-frame.ts'
import { DEFAULT_API_BASE, productCrawlerHtml } from './src/shared/lib/share-crawler.ts'
import { isShareCrawler } from './src/shared/lib/share-preview.ts'
import { seoFileResponse, sitemapResponse } from './src/shared/seo/crawler.ts'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

function demoStoreFrame(): Plugin {
  const middleware = (
    req: {
      method?: string
      url?: string
      headers: { host?: string; accept?: string }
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
    // Refused before any of the body is read: the preview only reads.
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405
      res.setHeader('allow', 'GET, HEAD')
      res.end('Method not allowed.')
      return
    }
    const headers = new Headers()
    if (req.headers.accept) headers.set('accept', req.headers.accept)
    const request = new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`, { method, headers })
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

function seoFiles(apiBase: string): Plugin {
  const middleware = (
    req: { method?: string; url?: string; headers: { host?: string } },
    res: {
      statusCode: number
      setHeader: (key: string, value: string) => void
      end: (body?: string) => void
    },
    next: () => void,
  ) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.url) {
      next()
      return
    }
    const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, { method: req.method })
    const robots = seoFileResponse(request)
    if (robots) {
      res.statusCode = robots.status
      robots.headers.forEach((value, key) => res.setHeader(key, value))
      void robots.text().then((body) => res.end(req.method === 'HEAD' ? undefined : body))
      return
    }
    if (!req.url.startsWith('/sitemap.xml')) {
      next()
      return
    }
    void sitemapResponse(request, apiBase)
      .then(async (sitemap) => {
        if (!sitemap) return next()
        res.statusCode = sitemap.status
        sitemap.headers.forEach((value, key) => res.setHeader(key, value))
        res.end(req.method === 'HEAD' ? undefined : await sitemap.text())
      })
      .catch(() => next())
  }
  return {
    name: 'seo-files',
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

export default defineConfig(({ mode }) => {
  const apiBase = loadEnv(mode, rootDir, '').VITE_API_BASE_URL?.trim() || DEFAULT_API_BASE

  return {
    plugins: [react(), tailwindcss(), demoStoreFrame(), seoFiles(apiBase), productSharePreview(apiBase)],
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
  }
})
