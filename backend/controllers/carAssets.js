import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import mongoose from 'mongoose'
import { Car } from '../models/car.js'
import { CarAsset } from '../models/carAsset.js'
import { documentKey } from '../config.js'
import { readVehicleFile } from '../middleware/vehicleImages.js'
import { deleteCloudImage } from '../cloudinary.js'
import { fail } from '../http.js'

async function ownedCar(request) {
  const id = request.params.id
  if (!mongoose.isObjectIdOrHexString(id)) fail(404, 'Car not found.')
  const car = await Car.findOne({ _id: id, vendor: request.vendor.slug }).select('images').lean()
  if (!car) fail(404, 'Car not found.')
  return car
}

const assetUrl = id => '/api/car-images/' + id

export async function listAssets(request, response) {
  const car = await ownedCar(request)
  const items = await CarAsset.find({ car: car._id, ...(request.publicAssetsOnly ? { type: 'image' } : {}) }).select('type filename createdAt').sort({ createdAt: 1 }).lean()
  response.json(items.map(item => ({ ...item, url: item.type === 'image' ? assetUrl(item._id) : undefined })))
}

export async function uploadAsset(request, response) {
  const { type } = request.params
  if (!['image','registration'].includes(type)) fail(404, 'Upload type not found.')
  const registration = type === 'registration'
  const data = registration ? readVehicleFile(request, true) : request.vehiclePhoto
  if (!data) fail(400, 'Choose an image to upload.')
  if (registration && !documentKey) fail(503, 'Encrypted document storage is unavailable.')
  const id = data._id || new mongoose.Types.ObjectId()
  if (registration) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', documentKey, iv)
    cipher.setAAD(Buffer.from(String(id)))
    data.bytes = Buffer.concat([cipher.update(data.bytes), cipher.final()])
    Object.assign(data, { iv, tag: cipher.getAuthTag() })
  }
  try {
    const car = await ownedCar(request)
    await Car.db.transaction(async session => {
    if (!(await Car.updateOne({ _id: car._id, vendor: request.vendor.slug }, { $inc: { assetVersion: 1 } }, { session })).matchedCount) fail(404, 'Car not found.')
    const count = await CarAsset.countDocuments({ car: car._id, type }).session(session)
    if (count >= (registration ? 3 : 8)) fail(409, registration ? 'Each car supports up to 3 registration documents.' : 'Each car supports up to 8 uploaded photos.')
    await CarAsset.create([{ _id: id, car: car._id, type, ...data }], { session })
    if (!registration) await Car.updateOne({ _id: car._id }, { $push: { images: assetUrl(id) } }, { session })
    })
  } catch (error) {
    if (data.cloudinaryId) await deleteCloudImage(data.cloudinaryId).catch(() => console.error('Cloudinary upload rollback needs retry:', data.cloudinaryId))
    throw error
  }
  response.sendStatus(201)
}

export async function removeAsset(request, response) {
  const car = await ownedCar(request)
  const id = request.params.assetId
  if (!mongoose.isObjectIdOrHexString(id)) fail(404, 'File not found.')
  const asset = await CarAsset.findOne({ _id:id, car:car._id, ...(request.publicAssetsOnly ? { type: 'image' } : {}) }).select('cloudinaryId').lean()
  if (!asset) fail(404, 'File not found.')
  if (asset.cloudinaryId) {
    try { await deleteCloudImage(asset.cloudinaryId) }
    catch { fail(503, 'Could not remove the image from storage. Try again.') }
  }
  await Car.db.transaction(async session => {
    if (!(await Car.updateOne({ _id: car._id, vendor: request.vendor.slug }, { $pull: { images: assetUrl(id) } }, { session })).matchedCount) fail(404, 'Car not found.')
    if (!(await CarAsset.deleteOne({ _id: id, car: car._id }, { session })).deletedCount) fail(404, 'File not found.')
  })
  response.sendStatus(204)
}

export async function downloadRegistration(request, response) {
  const car = await ownedCar(request)
  const id = request.params.assetId
  if (!mongoose.isObjectIdOrHexString(id)) fail(404, 'File not found.')
  const item = await CarAsset.findOne({ _id: id, car: car._id, type: 'registration' }).select('+bytes +iv +tag')
  if (!item) fail(404, 'File not found.')
  if (!documentKey) fail(503, 'Encrypted document storage is unavailable.')
  const decipher = createDecipheriv('aes-256-gcm', documentKey, item.iv)
  decipher.setAAD(Buffer.from(String(item._id)))
  decipher.setAuthTag(item.tag)
  const bytes = Buffer.concat([decipher.update(item.bytes), decipher.final()])
  response.type(item.mime).attachment(item.filename).send(bytes)
}

export async function publicPhoto(request, response) {
  if (!mongoose.isObjectIdOrHexString(request.params.id)) fail(404, 'Photo not found.')
  const photo = await CarAsset.findOne({ _id: request.params.id, type: 'image' }).select('+bytes')
  if (!photo) fail(404, 'Photo not found.')
  if (photo.cloudinaryUrl) return response.redirect(302, photo.cloudinaryUrl)
  response.set('X-Content-Type-Options', 'nosniff').type(photo.mime).send(photo.bytes)
}

