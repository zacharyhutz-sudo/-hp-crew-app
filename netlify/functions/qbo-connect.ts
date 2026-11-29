import type { Handler } from '@netlify/functions';
import crypto from 'crypto';
import { requireApprover } from './_auth';
import { getQboConfig, QBO_AUTH_URL } from './_qbo';

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  try {
    const { actorId } = await requireApprover(event.headers.authorization);
    const { clientId, redirectUri } = getQboConfig();
    const state = `${actorId}.${crypto.randomBytes(12).toString('hex')}`;
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      scope: 'com.intuit.quickbooks.accounting',
      redirect_uri: redirectUri,
      state
    });
    return {
      statusCode: 200,
      body: JSON.stringify({ url: `${QBO_AUTH_URL}?${params.toString()}` })
    };
  } catch (err: any) {
    return { statusCode: 400, body: JSON.stringify({ error: err.message }) };
  }
};
