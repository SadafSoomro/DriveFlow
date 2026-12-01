import nodemailer from 'nodemailer'
import { fail } from '../http.js'

const sender = process.env.EMAIL_USER
const transport = sender && process.env.EMAIL_PASS
  ? nodemailer.createTransport({
    service: 'gmail',
    auth: { user: sender, pass: process.env.EMAIL_PASS.replace(/\s/g, '') },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
  })
  : null

export const emailReady = Boolean(transport)
export const expiryLabel = date => new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short',
}).format(date) + ' PKT'

const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

export async function sendAuthEmail({ to, subject, instruction, code, link, expiresAt, minutes }) {
  if (!transport) fail(503, 'Email service is temporarily unavailable.')
  const expiry = expiryLabel(expiresAt)
  const action = code ? 'Verification code: ' + code : 'Reset password: ' + link
  const notice = 'If you did not request this, you can ignore this email.'
  const validity = `Valid for ${minutes} minutes. Expires on ${expiry}.`
  await transport.sendMail({
    from: { name: 'DriveFlow', address: sender },
    to, subject,
    text: ['DriveFlow', subject, instruction, action, validity, notice].join('\n\n'),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#eef4fc;color:#172944;font-family:Arial,sans-serif">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 12px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:white;border:1px solid #d7e3f6;border-radius:14px">
      <tr><td style="padding:18px 24px;background:#101d35;color:#ffffff;font-size:22px;font-weight:bold">Drive<span style="color:#64adff">Flow</span></td></tr>
      <tr><td style="padding:24px;line-height:1.5">
      <h1 style="font-size:22px;margin:0 0 12px">${escape(subject)}</h1>
      <p style="margin:0 0 18px">${escape(instruction)}</p>
      ${code ? `<p style="background:#edf4ff;padding:14px;text-align:center;font-size:28px;letter-spacing:6px;font-weight:bold;margin:0 0 18px">${escape(code)}</p>`
        : `<p style="margin:0 0 18px"><a href="${escape(link)}" style="display:inline-block;background:#0854d8;color:white;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">Reset password</a></p>`}
      <p style="margin:0 0 12px"><strong>${escape(validity)}</strong></p>
      <p style="margin:0;color:#52627b;font-size:14px">${notice}</p>
      </td></tr></table></td></tr></table></body></html>`,
  })
}
