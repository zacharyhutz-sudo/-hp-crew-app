import type { Handler } from '@netlify/functions';
import { requireApprover } from './_auth';

function resolveSiteUrl(headers: Record<string, string | undefined>): string {
  const candidates = [
    process.env.SITE_URL,
    process.env.URL,
    headers.origin,
    headers.host ? `https://${headers.host}` : undefined
  ];

  // Prefer the first valid non-localhost URL
  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('http') && !trimmed.includes('localhost')) {
      return trimmed;
    }
  }

  // Fallback for local dev
  for (const raw of candidates) {
    if (raw && raw.trim().startsWith('http')) {
      return raw.trim().replace(/\/+$/, '');
    }
  }
  return '';
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  try {
    const { admin } = await requireApprover(event.headers.authorization);
    const { userId } = JSON.parse(event.body || '{}');

    const { data: userRes, error: uErr } = await admin.auth.admin.getUserById(userId);
    if (uErr || !userRes.user?.email) throw new Error('User not found');

    const siteUrl = resolveSiteUrl(event.headers);

    const { data, error } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: userRes.user.email,
      options: {
        redirectTo: siteUrl || undefined
      }
    });
    if (error || !data.properties?.action_link) {
      throw new Error(error?.message || 'Link generation failed');
    }

    // Build a direct app URL using hashed_token so:
    // 1) It always points to the live Netlify domain (never Supabase's localhost:3000 default)
    // 2) SMS/iMessage link-preview bots cannot accidentally consume the one-time login token
    const tokenHash = data.properties.hashed_token;
    const link =
      tokenHash && siteUrl
        ? `${siteUrl}/?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink`
        : data.properties.action_link;

    return {
      statusCode: 200,
      body: JSON.stringify({ link })
    };
  } catch (err: any) {
    return { statusCode: 403, body: JSON.stringify({ error: err.message }) };
  }
};
