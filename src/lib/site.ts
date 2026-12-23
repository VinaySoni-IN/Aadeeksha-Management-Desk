/* The address other people open. Links leave this device, so they cannot simply copy `location`:
   inside the Android app the page is https://localhost, and every Vercel address except the public one
   sits behind a Vercel login. */
export const PUBLIC_APP_URL = 'https://aadeeksha-management-desk.vercel.app/'

/** The app's shareable root. A custom domain, a sub-path or a dev server keeps its own address. */
export function publicAppUrl(): string {
  if (typeof location === 'undefined') return PUBLIC_APP_URL
  const { protocol, hostname, port } = location
  const androidApp = protocol === 'https:' && hostname === 'localhost' && !port
  const vercelAlias = hostname.startsWith('aadeeksha-management-desk') && hostname.endsWith('.vercel.app')
  return androidApp || vercelAlias ? PUBLIC_APP_URL : new URL('./', location.href).href
}
