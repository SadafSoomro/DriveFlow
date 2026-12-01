import mongoose from 'mongoose'
import { Car } from '../models/car.js'
import { CarAsset } from '../models/carAsset.js'
import { uploadCloudImage } from '../cloudinary.js'
import { fail } from '../http.js'

export function readVehicleFile(request, registration) {
  const bytes = request.body
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > 3 * 1024 * 1024) fail(400, 'Choose a file up to 3 MB.')
  const sig = bytes.subarray(0, 12).toString('hex')
  const mime = sig.startsWith('ffd8ff') ? 'image/jpeg' : sig.startsWith('89504e470d0a1a0a') ? 'image/png' :
    sig.startsWith('52494646') && sig.slice(16,24) === '57454250' ? 'image/webp' :
    registration && sig.startsWith('255044462d') ? 'application/pdf' : null
  if (!mime) fail(400, registration ? 'Choose a JPEG, PNG, WebP or PDF.' : 'Choose a JPEG, PNG or WebP image.')
  let filename = ''
  try { filename = decodeURIComponent(request.get('X-File-Name') || '') } catch {}
  filename = filename.replace(/[^a-zA-Z0-9 ._-]/g, '_').slice(0,130).trim() || 'upload'
  return { bytes, mime, filename }
}

export async function uploadVehiclePhoto(request, _response, next) {
  if (request.params.type !== 'image') return next()
  const id = request.params.id
  if (!mongoose.isObjectIdOrHexString(id) || !(await Car.exists({ _id:id, vendor:request.vendor.slug }))) fail(404, 'Car not found.')
  if (await CarAsset.countDocuments({ car:id, type:'image' }) >= 8) fail(409, 'Each car supports up to 8 uploaded photos.')
  const { bytes, ...metadata } = readVehicleFile(request, false)
  const assetId = new mongoose.Types.ObjectId()
  try {
    const cloud = await uploadCloudImage({ bytes, ...metadata }, 'driveflow/fleet/' + assetId)
    request.vehiclePhoto = { _id: assetId, ...metadata, ...cloud }
  } catch (error) {
    console.error('Vehicle image upload failed:', error.message)
    fail(503, 'Image storage is temporarily unavailable. Try again shortly.')
  }
  next()
}

