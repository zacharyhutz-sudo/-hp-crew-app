import type { Handler } from '@netlify/functions';
import { requireApprover } from './_auth';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  try {
    const { admin } = await requireApprover(event.headers.authorization);
    const { userId } = JSON.parse(event.body || '{}');

    const { data: userRes, error: uErr } = await admin.auth.admin.getUserById(userId);
    if (uErr || !userRes.user?.email) throw new Error('User not found');

    const { data, error } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: userRes.user.email,
      options: {
        redirectTo: process.env.SITE_URL || undefined
      }
    });
    if (error || !data.properties?.action_link) throw new Error(error?.message || 'Link generation failed');

    return {
      statusCode: 200,
      body: JSON.stringify({ link: data.properties.action_link })
    };
  } catch (err: any) {
    return { statusCode: 403, body: JSON.stringify({ error: err.message }) };
  }
};
