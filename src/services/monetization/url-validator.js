/**
 * Validates external URLs for monetization/sponsorship links.
 * Only strict https:// URLs are permitted; javascript:, data:, file:, and http: are rejected.
 */
export function isValidHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export async function openSafeExternalUrl(rawUrl) {
  if (!isValidHttpsUrl(rawUrl)) {
    return { ok: false, error: 'Blocked unsafe or non-HTTPS URL.' };
  }
  const cleanUrl = new URL(rawUrl.trim()).toString();
  try {
    if (typeof window !== 'undefined' && window.androidDesk?.openExternal) {
      return await window.androidDesk.openExternal(cleanUrl);
    }
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(cleanUrl, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    return { ok: false, error: 'No external browser opener available.' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Failed to open external URL.' };
  }
}
