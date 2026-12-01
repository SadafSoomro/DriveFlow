import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

const backendRoot = fileURLToPath(new URL('../backend/', import.meta.url))

export default defineConfig(({ mode }) => {
  const { APP_URL, PORT } = loadEnv(mode, backendRoot, '')
  const appUrl = new URL(APP_URL || 'http://localhost:5173')
  return {
    plugins: [{
      name: 'driveflow-local-origin',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const requestHost = request.headers.host
          const loopback = ['localhost', '127.0.0.1']
          const targetPort = appUrl.port || '80'
          const alias = loopback.find(host => host !== appUrl.hostname)
          if (['GET', 'HEAD'].includes(request.method) && appUrl.protocol === 'http:' &&
              loopback.includes(appUrl.hostname) && requestHost === alias + ':' + targetPort) {
            response.writeHead(307, { Location: appUrl.origin + request.url })
            return response.end()
          }
          next()
        })
      },
    }],
    server: {
      proxy: { '/api': 'http://127.0.0.1:' + (PORT || 3000) },
      fs: { allow: [fileURLToPath(new URL('./', import.meta.url)), fileURLToPath(new URL('../shared/', import.meta.url))] },
    },
  }
})
