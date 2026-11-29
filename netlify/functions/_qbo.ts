import crypto from 'crypto';
import { SupabaseClient } from '@supabase/supabase-js';

export const QBO_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
export const QBO_REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
export const QBO_AUTH_URL = 'https://appcenter.intuit.com/connect/oauth2';
export const QBO_MINOR_VERSION = '75';

export function getQboConfig() {
  const clientId = process.env.QBO_CLIENT_ID || '';
  const clientSecret = process.env.QBO_CLIENT_SECRET || '';
  const redirectUri = process.env.QBO_REDIRECT_URI || '';
  const env = process.env.QBO_ENV === 'production' ? 'production' : 'sandbox';
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('QuickBooks env vars (QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_REDIRECT_URI) are not configured in Netlify.');
  }
  const apiBase =
    env === 'production'
      ? 'https://quickbooks.api.intuit.com/v3/company'
      : 'https://sandbox-quickbooks.api.intuit.com/v3/company';
  return { clientId, clientSecret, redirectUri, env, apiBase };
}

/** HMAC-signed OAuth state for CSRF protection (15-minute expiry) */
export function createSignedState(actorId: string): string {
  const { clientSecret } = getQboConfig();
  const nonce = crypto.randomBytes(12).toString('hex');
  const ts = String(Date.now());
  const payload = `${actorId}.${nonce}.${ts}`;
  const sig = crypto.createHmac('sha256', clientSecret).update(payload).digest('hex').slice(0, 24);
  return `${payload}.${sig}`;
}

export function verifySignedState(state: string): string {
  const parts = state.split('.');
  if (parts.length !== 4) throw new Error('Invalid OAuth state (CSRF check failed)');
  const [actorId, nonce, ts, sig] = parts;
  const ageMs = Date.now() - Number(ts);
  if (isNaN(ageMs) || ageMs < 0 || ageMs > 15 * 60 * 1000) {
    throw new Error('Expired OAuth state — please try connecting again');
  }
  const { clientSecret } = getQboConfig();
  const expected = crypto.createHmac('sha256', clientSecret).update(`${actorId}.${nonce}.${ts}`).digest('hex').slice(0, 24);
  if (sig !== expected) throw new Error('Invalid OAuth state signature (CSRF check failed)');
  return actorId;
}

export async function getActiveQboConnection(admin: SupabaseClient) {
  const { env } = getQboConfig();
  const { data, error } = await admin
    .from('qbo_connections')
    .select('*')
    .eq('environment', env)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function getFreshAccessToken(admin: SupabaseClient) {
  const conn = await getActiveQboConnection(admin);
  if (!conn) throw new Error('QuickBooks Online is not connected yet.');

  const expiresMs = new Date(conn.access_expires_at).getTime();
  if (Date.now() < expiresMs - 120_000) {
    return { accessToken: conn.access_token as string, realmId: conn.realm_id as string };
  }

  const { clientId, clientSecret } = getQboConfig();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(QBO_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: conn.refresh_token
    })
  });

  const intuitTid = res.headers.get('intuit_tid') || 'none';
  const tok = await res.json();
  if (!res.ok || !tok.access_token) {
    console.error('QBO token refresh failed', { status: res.status, intuit_tid: intuitTid });
    throw new Error(`QBO token refresh failed (${res.status}, tid: ${intuitTid}): ${tok.error_description || tok.error || 'Reconnect QBO'}`);
  }

  const now = Date.now();
  const accessExp = new Date(now + (tok.expires_in || 3600) * 1000).toISOString();
  const refreshExp = tok.x_refresh_token_expires_in
    ? new Date(now + tok.x_refresh_token_expires_in * 1000).toISOString()
    : conn.refresh_expires_at;

  await admin
    .from('qbo_connections')
    .update({
      access_token: tok.access_token,
      refresh_token: tok.refresh_token || conn.refresh_token,
      access_expires_at: accessExp,
      refresh_expires_at: refreshExp,
      updated_at: new Date().toISOString()
    })
    .eq('id', conn.id);

  return { accessToken: tok.access_token as string, realmId: conn.realm_id as string };
}

export async function revokeQboConnection(admin: SupabaseClient) {
  const conn = await getActiveQboConnection(admin);
  if (!conn) return { disconnected: true };

  const { clientId, clientSecret } = getQboConfig();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(QBO_REVOKE_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ token: conn.refresh_token })
  });
  console.log('QBO revoke response', { status: res.status, intuit_tid: res.headers.get('intuit_tid') });
  await admin.from('qbo_connections').delete().eq('id', conn.id);
  return { disconnected: true };
}

export async function qboRequest(
  admin: SupabaseClient,
  path: string,
  options: { method?: string; body?: any } = {}
) {
  const { apiBase } = getQboConfig();
  const { accessToken, realmId } = await getFreshAccessToken(admin);
  const sep = path.includes('?') ? '&' : '?';
  const url = `${apiBase}/${realmId}/${path}${sep}minorversion=${QBO_MINOR_VERSION}`;

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const intuitTid = res.headers.get('intuit_tid') || 'none';
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fault = data?.Fault?.Error?.[0]?.Detail || data?.Fault?.Error?.[0]?.Message || `HTTP ${res.status}`;
    console.error('QBO API error', { path, status: res.status, intuit_tid: intuitTid, fault });
    throw new Error(`QBO API Error (tid: ${intuitTid}): ${fault}`);
  }
  console.log('QBO API ok', { path, intuit_tid: intuitTid });
  return data;
}

export async function fetchQboEstimates(admin: SupabaseClient) {
  const query = encodeURIComponent('SELECT * FROM Estimate ORDERBY MetaData.LastUpdatedTime DESC MAXRESULTS 100');
  const res = await qboRequest(admin, `query?query=${query}`);
  const allEstimates = res?.QueryResponse?.Estimate || [];
  const statusCounts: Record<string, number> = {};
  for (const est of allEstimates) {
    const st = String(est.TxnStatus || 'Unknown');
    statusCounts[st] = (statusCounts[st] || 0) + 1;
  }
  return { allEstimates, statusCounts };
}

export async function importQboEstimates(
  admin: SupabaseClient,
  estimates: any[]
) {
  let imported = 0;
  const errors: string[] = [];

  for (const est of estimates) {
    const qboEstimateId = String(est.Id);
    const jobNumber = String(est.DocNumber || `QBO-${est.Id}`).trim();
    const customerName = String(est.CustomerRef?.name || 'QuickBooks Customer').trim();
    const qboCustomerId = est.CustomerRef?.value ? String(est.CustomerRef.value) : null;
    const addrObj = est.ShipAddr || est.BillAddr || {};
    const address =
      [addrObj.Line1, addrObj.City, addrObj.CountrySubDivisionCode, addrObj.PostalCode]
        .filter(Boolean)
        .join(', ') || 'See QuickBooks Customer';
    const contractAmount = Number(est.TotalAmt || 0);

    // Check if a job already exists with this qbo_estimate_id OR job_number
    const { data: existing } = await admin
      .from('jobs')
      .select('id')
      .or(`qbo_estimate_id.eq.${qboEstimateId},job_number.eq.${jobNumber}`)
      .limit(1)
      .maybeSingle();

    let error: any = null;
    if (existing?.id) {
      const res = await admin
        .from('jobs')
        .update({
          qbo_estimate_id: qboEstimateId,
          qbo_customer_id: qboCustomerId,
          title: customerName,
          address,
          contract_amount: contractAmount
        })
        .eq('id', existing.id);
      error = res.error;
    } else {
      const res = await admin.from('jobs').insert({
        qbo_estimate_id: qboEstimateId,
        qbo_customer_id: qboCustomerId,
        job_number: jobNumber,
        title: customerName,
        address,
        contract_amount: contractAmount,
        status: 'active'
      });
      error = res.error;
    }

    await admin.from('qbo_sync_log').insert({
      direction: 'pull',
      entity_type: 'estimate',
      local_id: jobNumber,
      qbo_id: qboEstimateId,
      status: error ? 'error' : 'success',
      error_message: error ? error.message : null
    });

    if (error) errors.push(`#${jobNumber}: ${error.message}`);
    else imported += 1;
  }

  return { imported, errors };
}

export async function pullAcceptedEstimates(
  admin: SupabaseClient,
  allowedStatuses: string[] = ['Accepted']
) {
  const { allEstimates, statusCounts } = await fetchQboEstimates(admin);
  const matching = allEstimates.filter((est: any) =>
    allowedStatuses.includes(String(est.TxnStatus || ''))
  );
  const { imported, errors } = await importQboEstimates(admin, matching);
  return {
    scanned: allEstimates.length,
    found: matching.length,
    imported,
    statusCounts,
    errors
  };
}
