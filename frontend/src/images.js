import manifest from './imageManifest.json'

export const imageUrl = filename => manifest[filename] || '/images/' + filename
