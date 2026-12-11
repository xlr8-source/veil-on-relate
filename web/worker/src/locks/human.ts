// Only a hosted first turn needs a managed challenge. Siteverify owns expiry and single use.
export const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const hasVerifierSecret = (secret: unknown): secret is string => typeof secret === 'string' && /^[!-~]+$/.test(secret);

export async function humanOk(token: string | null, secret: unknown, origin: string | null, verifyFetch: typeof fetch): Promise<boolean> {
  if (!hasVerifierSecret(secret) || !token?.trim() || !origin) return false;
  try {
    const response = await verifyFetch(SITEVERIFY, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'user-agent': 'Mozilla/5.0' }, body: new URLSearchParams({ secret, response: token }),
    });
    if (response.status !== 200) return false;
    const verdict = await response.json() as { success?: unknown; hostname?: unknown; action?: unknown };
    return verdict?.success === true && verdict.hostname === new URL(origin).hostname && verdict.action === 'first_question';
  } catch {
    return false;
  }
}
