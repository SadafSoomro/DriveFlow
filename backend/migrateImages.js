import './env.js'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import mongoose from 'mongoose'
import { cloudinaryReady, uploadCloudImage } from './cloudinary.js'
import { CarAsset } from './models/carAsset.js'
import { Car } from './models/car.js'

if (!cloudinaryReady) throw new Error('Configure Cloudinary in backend/.env.')
const directory = new URL('../frontend/public/images/', import.meta.url)
const target = new URL('../frontend/src/imageManifest.json', import.meta.url)
const manifest = JSON.parse(await readFile(target, 'utf8'))
const mimeTypes = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', svg:'image/svg+xml' }
const files = (await readdir(directory, { withFileTypes:true })).filter(file => file.isFile() && mimeTypes[file.name.split('.').at(-1).toLowerCase()])
async function migrateStatic(file) {
  if (manifest[file.name]) return
  const bytes = await readFile(new URL(encodeURIComponent(file.name), directory))
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0,12)
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]/gi, '-')
  const result = await uploadCloudImage({ bytes, filename:file.name, mime:mimeTypes[file.name.split('.').at(-1).toLowerCase()] }, 'driveflow/site/' + base + '-' + hash)
  manifest[file.name] = result.cloudinaryUrl
}
if (files.length) await migrateStatic(files[0])
for (let i = 1; i < files.length; i += 4) {
  const group = await Promise.allSettled(files.slice(i,i+4).map(migrateStatic))
  await writeFile(target, JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 2) + '\n')
  const failed = group.find(result => result.status === 'rejected')
  if (failed) throw failed.reason
}
await writeFile(target, JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 2) + '\n')
console.log('Public site assets on Cloudinary: ' + Object.keys(manifest).length)

await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:8000})
try {
  let migrated = 0
  const cursor = CarAsset.find({ type:'image', cloudinaryUrl:null }).select('+bytes').cursor()
  for await (const image of cursor) {
    if (!image.bytes?.length || !(await Car.exists({ _id:image.car, images:'/api/car-images/' + image._id }))) continue
    const ref = await uploadCloudImage({ bytes:image.bytes, filename:image.filename || 'car-photo', mime:image.mime }, 'driveflow/fleet/' + image._id)
    const changed = await CarAsset.updateOne({ _id:image._id, type:'image', cloudinaryUrl:null }, { $set:ref, $unset:{ bytes:'' } })
    migrated += changed.modifiedCount
  }
  console.log('Existing MongoDB car photos migrated: ' + migrated)
  console.log('Cloudinary-backed car photos: ' + await CarAsset.countDocuments({ type:'image', cloudinaryUrl:{ $type:'string' } }))
  console.log('Catalog listings using external URL: ' + await Car.countDocuments({ photoUrl:{ $type:'string', $nin:['',null] } }))
} finally { await mongoose.disconnect() }

