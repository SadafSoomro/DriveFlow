import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { emailReady, sendAuthEmail } from './authEmail.js'
import { PendingSignup, User } from '../models/customer.js'
import { documentKey } from '../config.js'
import { fail } from '../http.js'

const lifetime = 10 * 60 * 1000
const cooldown = 60 * 1000
const maxAttempts = 5
const verificationKey = documentKey && createHmac('sha256', documentKey).update('driveflow-email-verification-v1').digest()
const digest = (id, code) => createHmac('sha256', verificationKey).update(id + ':' + code).digest('hex')

function ensureEmailReady() {
  if (!emailReady || !verificationKey) fail(503, 'Email verification is unavailable. Please try again later.')
}

function newCode(id) {
  const now = Date.now()
  const code = String(randomInt(1000000)).padStart(6, '0')
  return {
    code,
    challenge: { codeDigest: digest(id, code), attempts: 0, expiresAt: new Date(now + lifetime), resendAt: new Date(now + cooldown) },
  }
}

function verificationResponse(pending) {
  return { verificationRequired: true, challengeId: pending.challengeId, email: pending.email, expiresAt: pending.expiresAt, retryAfter: Math.max(0, Math.ceil((pending.resendAt - Date.now()) / 1000)) }
}

async function deliver(pending, code) {
  try {
    await sendAuthEmail({
      to: pending.email,
      subject: 'Verify your DriveFlow email',
      instruction: 'Enter this six-digit code on the DriveFlow verification page. Keep it private.',
      code, expiresAt: pending.expiresAt, minutes: lifetime / 60000,
    })
  } catch (error) {
    await PendingSignup.updateOne({ challengeId: pending.challengeId, codeDigest: pending.codeDigest }, { $set: { resendAt: new Date() } })
    console.error('Verification email delivery failed:', error.code || error.name)
    fail(503, 'Could not send the verification email. Please try again.')
  }
}

export async function startVerification(profile) {
  ensureEmailReady()
  const id = randomBytes(24).toString('base64url')
  const { code, challenge } = newCode(id)
  let pending
  try {
    pending = await PendingSignup.findOneAndUpdate({
      email: profile.email,
      $or: [{ resendAt: { $lte: new Date() } }, { expiresAt: { $lte: new Date() } }, { googleId: { $type: 'string' } }],
    }, {
      $set: { challengeId: id, ...challenge, name: profile.name, passwordHash: profile.passwordHash, existingUser: profile.existingUser || null },
      $unset: { googleId: '' },
    }, { upsert: true, new: true })
  } catch (error) {
    if (error.code === 11000) fail(429, 'A code was sent recently. Check your inbox or try again in one minute.')
    throw error
  }
  await deliver(pending, code)
  return verificationResponse(pending)
}

function challengeId(request) {
  const id = request.body.challengeId
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(id)) fail(400, 'Start a new email verification request.')
  return id
}

export async function resendVerification(request, response) {
  ensureEmailReady()
  const id = challengeId(request)
  const now = new Date()
  const { code, challenge } = newCode(id)
  const pending = await PendingSignup.findOneAndUpdate({
    challengeId: id, googleId: null, expiresAt: { $gt: now }, resendAt: { $lte: now },
  }, { $set: challenge }, { new: true })
  if (!pending) {
    if (await PendingSignup.exists({ challengeId: id, googleId: null, expiresAt: { $gt: now } })) fail(429, 'Please wait one minute before requesting another code.')
    fail(410, 'This verification request expired. Start again.')
  }
  await deliver(pending, code)
  response.json(verificationResponse(pending))
}

export async function verifyEmail(request, response) {
  if (!verificationKey) fail(503, 'Email verification is unavailable. Please try again later.')
  const id = challengeId(request)
  const { code } = request.body
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) fail(400, 'Enter the six-digit code sent to your email.')
  const now = new Date()
  const pending = await PendingSignup.findOneAndUpdate({
    challengeId: id, googleId: null, expiresAt: { $gt: now }, attempts: { $lt: maxAttempts },
  }, { $inc: { attempts: 1 } }, { new: true })
  if (!pending) {
    if (await PendingSignup.exists({ challengeId: id, googleId: null, expiresAt: { $gt: now } })) fail(429, 'Too many incorrect codes. Request a new code.')
    fail(410, 'This verification request expired. Start again.')
  }
  const expected = Buffer.from(pending.codeDigest, 'hex')
  if (!timingSafeEqual(Buffer.from(digest(id, code), 'hex'), expected)) {
    fail(400, 'That verification code is incorrect.')
  }
  const claimed = await PendingSignup.findOneAndDelete({ _id: pending._id, challengeId: id, googleId: null, codeDigest: pending.codeDigest, expiresAt: { $gt: now } })
  if (!claimed) fail(409, 'This code has already been used or replaced.')
  if (claimed.existingUser) {
    const result = await User.updateOne({
      _id: claimed.existingUser, email: claimed.email, passwordHash: claimed.passwordHash, emailVerifiedAt: null,
    }, { $set: { emailVerifiedAt: now } })
    if (!result.matchedCount) fail(409, 'This account has changed. Sign in to continue.')
  } else {
    try {
      await User.create({ email: claimed.email, name: claimed.name, passwordHash: claimed.passwordHash, emailVerifiedAt: now })
    } catch (error) {
      if (error.code === 11000) fail(409, 'An account already uses this email. Sign in to continue.')
      throw error
    }
  }
  response.sendStatus(204)
}
