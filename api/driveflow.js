import app from '../backend/index.js'

export default function handler(request, response) {
  const url = new URL(request.url, 'http://driveflow.internal')
  const route = url.searchParams.get('__driveflowRoute')
  url.searchParams.delete('__driveflowRoute')
  if (url.pathname === '/api/driveflow') {
    if (!route) return response.writeHead(404).end()
    url.pathname = '/api/' + route
  }
  request.url = url.pathname + url.search
  return app(request, response)
}
