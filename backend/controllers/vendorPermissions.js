import { fail } from '../http.js'
export const vendorRole = user => user?.$locals?.vendorRole || (user?.vendorSlug ? 'owner' : null)
export function vendorPermission(user, role) {
  const access = vendorRole(user)
  if (!(access === 'owner' || (role && access === role))) fail(403, 'Your vendor role does not allow this action.')
}

