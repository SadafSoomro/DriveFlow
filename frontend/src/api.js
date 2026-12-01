import { useCallback, useEffect, useState } from 'react'

export async function api(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch('/api' + path, {
    method, signal, credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return null
  const result = await response.json().catch(() => null)
  if (!response.ok || result === null) {
    throw Object.assign(new Error(result?.error || 'DriveFlow could not reach the server.'), { status: response.status, blockingBookings: result?.blockingBookings })
  }
  return result
}

export function useResource(path) {
  const [version, setVersion] = useState(0)
  const [state, setState] = useState({ path: null, data: null, error: '' })
  const refresh = useCallback(() => setVersion(value => value + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api(path, { signal: controller.signal }).then(
      data => setState({ path, data, error: '' }),
      error => { if (!controller.signal.aborted) setState({ path, data: null, error: error.message }) },
    )
    return () => controller.abort()
  }, [path, version])
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : '', loading: Boolean(path && state.path !== path), refresh }
}

export function safeNext(path) {
  return typeof path === 'string' && /^\/(?![\/\\])/.test(path) && !/[\x00-\x20\\]/.test(path)
    ? path
    : '/account/profile'
}
