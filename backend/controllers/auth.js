import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { OAuth2Client } from 'google-auth-library'
import { Session, User } from '../models/customer.js'
import { VendorMember } from '../models/vendorOperations.js'
import { vendorRole } from './vendorPermissions.js'
import { Vendor } from '../models/vendor.js'
import { appOrigin, googleReady, secureCookies } from '../config.js'
import { email, fail, text } from '../http.js'
import { emailReady, sendAuthEmail } from './authEmail.js'
import { startVerification } from './emailVerification.js'

const derive = promisify(scrypt)
const days = 7
const sessionMs = days * 86400000
const cookieParams = { httpOnly: true, secure: secureCookies, sameSite: 'lax', path: '/' }
const cookiePrefix = secureCookies ? '__Host-' : ''
const sessionCookie = cookiePrefix + 'driveflow_session'
const oauthCookie = cookiePrefix + 'driveflow_google'
const digest = token => createHash('sha256').update(token).digest('hex')
const randomToken = () => randomBytes(32).toString('base64url')
const redirectUri = appOrigin + '/api/auth/google/callback'

function readCookie(request, name) {
  const value = (request.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith(name + '='))
  try { return value ? decodeURIComponent(value.slice(name.length + 1)) : '' } catch { return '' }
}

function password(value, creating = false) {
  if (typeof value !== 'string' || value.length > 128 || value.length < (creating ? 8 : 1)) {
    fail(400, creating ? 'Use a password between 8 and 128 characters.' : 'Enter your password.')
  }
  return value
}

async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(value, salt, 64)).toString('hex')
}

export async function verifyPassword(value, saved = '') {
  const [salt, hash] = saved.split(':')
  const candidate = await derive(value, salt || 'driveflow-auth-fallback', 64)
  return Boolean(hash && timingSafeEqual(candidate, Buffer.from(hash, 'hex')))
}

export const vendorAccess = user => user?.$locals?.assignedVendor || user?.vendorSlug

async function resolveVendorAccess(user) {
  const assigned = await Vendor.findOne({ accountEmail: user.email, archivedAt: null }).select('slug').lean()
  const member = !assigned && !user.vendorSlug && await VendorMember.findOne({ email: user.email }).lean()
  const active = member && await Vendor.exists({ slug: member.vendor, archivedAt: null })
  user.$locals.assignedVendor = assigned?.slug || (active ? member.vendor : undefined)
  user.$locals.vendorRole = assigned || user.vendorSlug ? 'owner' : active ? member.role : undefined
  return user
}

export function publicUser(user, vendorSlug = user && vendorAccess(user)) {
  if (!user) return null
  return { id: String(user._id), name: user.name, email: user.email, favorites: user.favorites, preferences: user.preferences, hasPassword: Boolean(user.passwordHash), googleLinked: Boolean(user.googleId), vendorSlug, vendorRole: vendorRole(user), isAdmin: Boolean(user.isAdmin) }
}

async function startSession(request, response, user, method = 'password', createdAt = new Date()) {
  if (user.suspendedAt) fail(403, 'This account is suspended. Contact support.')
  if (!user.emailVerifiedAt && !(method === 'google' && user.googleId)) fail(403, 'Verify your email before signing in.')
  await resolveVendorAccess(user)
  const prior = readCookie(request, sessionCookie)
  if (prior) await Session.deleteOne({ digest: digest(prior) })
  const token = randomToken()
  await Session.create({ digest: digest(token), user: user._id, method, createdAt, expiresAt: new Date(Date.now() + sessionMs) })
  response.cookie(sessionCookie, token, { ...cookieParams, maxAge: sessionMs })
}

export async function requireUser(request, _response, next) {
  await readUser(request)
  if (!request.user) fail(401, 'Sign in to continue.')
  next()
}

export async function readUser(request) {
  const token = readCookie(request, sessionCookie)
  if (token) {
    request.session = await Session.findOne({ digest: digest(token), expiresAt: { $gt: new Date() } })
    if (request.session) {
      const user = await User.findById(request.session.user)
      if (user && !user.suspendedAt && (!user.passwordChangedAt || request.session.createdAt >= user.passwordChangedAt) && (user.emailVerifiedAt || (user?.googleId && (request.session.method === 'google' || !user.passwordHash)))) request.user = await resolveVendorAccess(user)
    }
  }
  return request.user
}

export async function session(request, response) {
  response.set('Cache-Control', 'no-store').json({ user: publicUser(await readUser(request)), googleReady })
}

export async function signup(request, response) {
  const address = email(request.body.email)
  const name = text(request.body.name, 'name', 100)
  const signupPassword = password(request.body.password, true)
  if (signupPassword !== request.body.confirmPassword) fail(400, 'Passwords do not match.')
  const passwordHash = await hashPassword(signupPassword)
  if (await User.exists({ email: address })) fail(409, 'An account already uses this email. Sign in to continue.')
  response.status(202).json(await startVerification({ email: address, name, passwordHash }))
}

export async function login(request, response) {
  const startedAt = new Date()
  const user = await User.findOne({ email: email(request.body.email) })
  if (!(await verifyPassword(password(request.body.password), user?.passwordHash))) fail(401, 'The email or password is incorrect.')
  if (user.suspendedAt) fail(403, 'This account is suspended. Contact support.')
  if (!user.emailVerifiedAt) return response.status(202).json(await startVerification({
    email: user.email, name: user.name, passwordHash: user.passwordHash, existingUser: user._id,
  }))
  await startSession(request, response, user, 'password', startedAt)
  response.json({ user: publicUser(user) })
}

export async function logout(request, response) {
  const token = readCookie(request, sessionCookie)
  if (token) await Session.deleteOne({ digest: digest(token) })
  response.clearCookie(sessionCookie, cookieParams).sendStatus(204)
}

export async function updatePassword(request, response) {
  const user = request.user
  if (!user.passwordHash) fail(409, 'This account signs in through Google.')
  if (!(await verifyPassword(password(request.body.currentPassword), user.passwordHash))) fail(400, 'The current password is incorrect.')
  const passwordHash = await hashPassword(password(request.body.newPassword, true))
  const now = new Date()
  const changed = await User.updateOne({ _id: user._id, passwordHash: user.passwordHash }, {
    $set: { passwordHash, passwordChangedAt: now }, $unset: { passwordReset: '' },
  })
  if (!changed.matchedCount) fail(409, 'Your password changed. Sign in and try again.')
  await Session.deleteMany({ user: user._id, createdAt: { $lt: now } })
  await startSession(request, response, user, request.session.method === 'google' ? 'google' : 'password')
  response.sendStatus(204)
}

const resetLifetime = 15 * 60000
const resetEligible = { emailVerifiedAt: { $type: 'date' }, passwordHash: { $type: 'string' }, suspendedAt: null }

export async function forgotPassword(request, response) {
  const address = email(request.body.email)
  if (!emailReady) fail(503, 'Password reset email is temporarily unavailable.')
  const token = randomToken()
  const reset = { digest: digest(token), requestedAt: new Date(), expiresAt: new Date(Date.now() + resetLifetime) }
  const account = await User.findOneAndUpdate({
    email: address, ...resetEligible,
    $or: [{ passwordReset: null }, { 'passwordReset.requestedAt': { $lte: new Date(Date.now() - 60000) } }],
  }, { $set: { passwordReset: reset } }).select('_id').lean()
  if (account) {
    try {
      const url = new URL('/reset-password', appOrigin)
      url.hash = new URLSearchParams({ token, email: address, next: safeNext(request.body.next) }).toString()
      await sendAuthEmail({
        to: address, subject: 'Reset your DriveFlow password',
        instruction: 'Use the button below to set a new password for your DriveFlow account. This link can be used once.',
        link: url.href, expiresAt: reset.expiresAt, minutes: resetLifetime / 60000,
      })
    } catch (error) {
      await User.updateOne({ _id: account._id, 'passwordReset.digest': reset.digest }, { $unset: { passwordReset: '' } })
      console.error('Password reset email delivery failed:', error.code || error.name)
    }
  }
  response.sendStatus(204)
}

export async function resetPassword(request, response) {
  const address = email(request.body.email)
  const { token, confirmPassword } = request.body
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) fail(400, 'This password reset link is invalid or expired.')
  const replacement = password(request.body.password, true)
  if (replacement !== confirmPassword) fail(400, 'Passwords do not match.')
  const passwordHash = await hashPassword(replacement)
  const now = new Date()
  const account = await User.findOneAndUpdate({
    email: address, ...resetEligible, 'passwordReset.digest': digest(token), 'passwordReset.expiresAt': { $gt: now },
  }, { $set: { passwordHash, passwordChangedAt: now }, $unset: { passwordReset: '' } }).select('_id').lean()
  if (!account) fail(400, 'This password reset link is invalid or expired. Request a new link.')
  await Session.deleteMany({ user: account._id, createdAt: { $lt: now } })
  response.clearCookie(sessionCookie, cookieParams).sendStatus(204)
}

function safeNext(next) {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\x00-\x20]/.test(next)) return '/account/profile'
  const target = new URL(next, appOrigin)
  return target.origin === appOrigin ? target.pathname + target.search + target.hash : '/account/profile'
}

function googleClient() {
  return new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri)
}

export async function googleStart(request, response) {
  if (!googleReady) fail(503, 'Google sign-in is not configured.')
  let linkSession
  if (request.query.link === '1') {
    if (!(await readUser(request))) return response.redirect(appOrigin + '/login')
    linkSession = request.session.digest
  }
  const state = randomToken()
  const nonce = randomToken()
  response.cookie(oauthCookie, JSON.stringify({ state, nonce, next: safeNext(request.query.next), linkSession }), { ...cookieParams, maxAge: 600000 })
  response.redirect(googleClient().generateAuthUrl({ scope: ['openid','email','profile'], state, nonce, prompt: 'select_account' }))
}

export async function googleCallback(request, response) {
  if (!googleReady) fail(503, 'Google sign-in is not configured.')
  response.clearCookie(oauthCookie, cookieParams)
  let flow
  try { flow = JSON.parse(readCookie(request, oauthCookie)) } catch { return response.redirect(appOrigin + '/login?google=failed') }
  if (!flow || flow.state !== request.query.state || typeof request.query.code !== 'string') return response.redirect(appOrigin + '/login?google=failed')
  let profile
  try {
    const client = googleClient()
    const { tokens } = await client.getToken(request.query.code)
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID })
    profile = ticket.getPayload()
  } catch { return response.redirect(appOrigin + '/login?google=failed') }
  if (!profile?.email_verified || !profile.sub || profile.nonce !== flow.nonce) return response.redirect(appOrigin + '/login?google=failed')
  const address = email(profile.email)
  if (flow.linkSession) {
    const account = await readUser(request)
    if (!account || request.session.digest !== flow.linkSession || account.email !== address) {
      return response.redirect(appOrigin + '/account/profile?google=mismatch')
    }
    const linked = await linkGoogle(account, profile.sub)
    return response.redirect(appOrigin + '/account/profile?google=' + (linked ? 'linked' : 'conflict'))
  }
  let user = await User.findOne({ googleId: profile.sub })
  if (!user) {
    const existing = await User.findOne({ email: address })
    if (existing) {
      if (address.endsWith('@gmail.com')) user = await linkGoogle(existing, profile.sub)
      if (!user) return response.redirect(appOrigin + '/login?google=' + (existing.googleId ? 'conflict' : 'existing'))
    } else {
      try { user = await User.create({ googleId: profile.sub, email: address, name: (profile.name || address.split('@')[0]).slice(0, 100), emailVerifiedAt: new Date() }) }
      catch (error) {
        if (error.code !== 11000) throw error
        user = await User.findOne({ googleId: profile.sub })
        if (!user) return response.redirect(appOrigin + '/login?google=existing')
      }
    }
  }
  await startSession(request, response, user, 'google')
  const next = safeNext(flow.next)
  response.redirect(appOrigin + (next === '/account/profile' && vendorAccess(user) ? '/vendor' : next))
}

async function linkGoogle(account, googleId) {
  try {
    return await User.findOneAndUpdate({
      _id: account._id, email: account.email,
      $or: [{ googleId: null }, { googleId }],
    }, { $set: { googleId } }, { new: true })
  } catch (error) {
    if (error.code === 11000) return null
    throw error
  }
}
