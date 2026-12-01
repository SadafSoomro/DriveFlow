const vercelHost = process.env.VERCEL_ENV === 'preview' ? process.env.VERCEL_URL : process.env.VERCEL_PROJECT_PRODUCTION_URL
const base = process.env.APP_URL || (vercelHost ? 'https://' + vercelHost : 'http://localhost:' + (process.env.PORT || 3000))
export const appOrigin = new URL(base).origin
export const secureCookies = appOrigin.startsWith('https:')
if (process.env.NODE_ENV === 'production' && !secureCookies) throw new Error('Set APP_URL to an HTTPS origin in production.')
export const googleReady = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
export const stripeReady = /^sk_test_/.test(process.env.STRIPE_SECRET_KEY || '')
export const stripeWebhookReady = stripeReady && Boolean(process.env.STRIPE_WEBHOOK_SECRET)
export const stripeEmbeddedReady = stripeReady && /^pk_test_/.test(process.env.STRIPE_PUBLISHABLE_KEY || '')
export const documentKey = /^[a-f0-9]{64}$/i.test(process.env.DOCUMENT_ENCRYPTION_KEY || '')
  ? Buffer.from(process.env.DOCUMENT_ENCRYPTION_KEY, 'hex')
  : null
