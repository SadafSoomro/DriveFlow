export function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

export const handle = callback => (request, response, next) =>
  Promise.resolve().then(() => callback(request, response, next)).catch(next)

export function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, 'Enter a valid ' + label + '.')
  return value.trim()
}

export function email(value) {
  const address = text(value, 'email address', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) fail(400, 'Enter a valid email address.')
  return address
}
