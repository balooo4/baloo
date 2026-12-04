import type { Access } from 'payload'

/** Anyone (including anonymous visitors) may read. */
export const anyone: Access = () => true

/** Only logged-in admin users. */
export const authenticated: Access = ({ req: { user } }) => Boolean(user)
