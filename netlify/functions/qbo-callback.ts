import type { Handler } from '@netlify/functions';
import { getAdminClient } from './_auth';
import { getQboConfig, verifySignedState, QBO_TOKEN_URL } from './_qbo';

export const handler: Handler = async (event) => {
  const siteUrl = process.env.SITE_URL || '/';
  try {
    const q = event.queryStringParameters || {};
    const code = q.code;
    const realmId = q.realmId;
    const state = q.state || '';
    if (!code || !realmId) {
      return { statusCode: 302, headers: { Location: `${siteUrl}?qbo=error` }, body: '' };
    }

    const actorId = verifySignedState(state);
    const { clientId, clientSecret, redirectUri, env } = getQboConfig();
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const res = await fetch(QBO_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri
      })
    });

    const intuitTid = res.headers.get('intuit_tid') || 'none';
    const tok = await res.json();
    if (!res.ok || !tok.access_token || !tok.refresh_token) {
      console.error('QBO callback exchange failed', { status: res.status, intuit_tid: intuitTid });
      throw new Error(tok.error_description || 'Token exchange failed');
    }

    const now = Date.now();
    const accessExp = new Date(now + (tok.expires_in || 3600) * 1000).toISOString();
    const refreshExp = new Date(now + (tok.x_refresh_token_expires_in || 8726400) * 1000).toISOString();

    const admin = getAdminClient();
    await admin.from('qbo_connections').upsert(
      {
        realm_id: realmId,
        environment: env,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        access_expires_at: accessExp,
        refresh_expires_at: refreshExp,
        connected_by: actorId,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'realm_id' }
    );

    return {
      statusCode: 302,
      headers: { Location: `${siteUrl}?qbo=connected` },
      body: ''
    };
  } catch (err: any) {
    return {
      statusCode: 302,
      headers: { Location: `${siteUrl}?qbo=error&msg=${encodeURIComponent(err.message)}` },
      body: ''
    };
  }
};
