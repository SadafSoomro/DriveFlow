import { createHash } from 'node:crypto'

const name = process.env.CLOUDINARY_CLOUD_NAME
const key = process.env.CLOUDINARY_API_KEY
const secret = process.env.CLOUDINARY_API_SECRET
export const cloudinaryReady = Boolean(name && /^[a-z0-9-]+$/i.test(name) && key && secret)

async function call(action, parameters, file) {
  if (!cloudinaryReady) throw new Error('Cloudinary uploads are not configured.')
  const fields = { ...parameters, timestamp: String(Math.floor(Date.now() / 1000)) }
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  const signed = Object.keys(fields).sort().map(key => key + '=' + fields[key]).join('&')
  data.set('signature', createHash('sha256').update(signed + secret).digest('hex'))
  data.set('api_key', key)
  if (file) data.set('file', new Blob([file.bytes], { type: file.mime }), file.filename)
  const response = await fetch('https://api.cloudinary.com/v1_1/' + name + '/image/' + action, {
    method: 'POST', body: data, signal: AbortSignal.timeout(22000),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const error = new Error('Cloudinary ' + action + ' failed (HTTP ' + response.status + ').')
    error.status = response.status
    throw error
  }
  return result
}

export async function uploadCloudImage(file, publicId) {
  const result = await call('upload', { public_id: publicId, overwrite: 'false' }, file)
  if (result.public_id !== publicId || typeof result.secure_url !== 'string' || !result.secure_url.startsWith('https://res.cloudinary.com/')) {
    throw new Error('Cloudinary returned an unexpected image reference.')
  }
  return { cloudinaryId: result.public_id, cloudinaryUrl: result.secure_url }
}

export async function deleteCloudImage(publicId) {
  const result = await call('destroy', { public_id: publicId, invalidate: 'true' })
  if (!['ok','not found'].includes(result.result)) throw new Error('Cloudinary did not remove the image.')
}

