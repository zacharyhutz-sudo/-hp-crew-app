import { SupabaseClient } from '@supabase/supabase-js';

export const QBO_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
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

/**
 * Ensures a fresh QBO access token and ALWAYS persists the newest rolling
 * refresh_token returned by Intuit.
 */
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

  const tok = await res.json();
  if (!res.ok || !tok.access_token) {
    throw new Error(`QBO token refresh failed (${res.status}): ${tok.error_description || tok.error || 'Reconnect QBO'}`);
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

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fault = data?.Fault?.Error?.[0]?.Detail || data?.Fault?.Error?.[0]?.Message || `HTTP ${res.status}`;
    throw new Error(`QBO API Error: ${fault}`);
  }
  return data;
}

export async function pullAcceptedEstimates(admin: SupabaseClient) {
  const query = encodeURIComponent("SELECT * FROM Estimate WHERE TxnStatus = 'Accepted' MAXRESULTS 100");
  const res = await qboRequest(admin, `query?query=${query}`);
  const estimates = res?.QueryResponse?.Estimate || [];
  let imported = 0;

  for (const est of estimates) {
    const qboEstimateId = String(est.Id);
    const jobNumber = String(est.DocNumber || `QBO-${est.Id}`).trim();
    const customerName = String(est.CustomerRef?.name || 'QuickBooks Customer').trim();
    const qboCustomerId = est.CustomerRef?.value ? String(est.CustomerRef.value) : null;
    const addrObj = est.ShipAddr || est.BillAddr || {};
    const address = [addrObj.Line1, addrObj.City, addrObj.CountrySubDivisionCode, addrObj.PostalCode]
      .filter(Boolean)
      .join(', ') || 'See QuickBooks Customer';
    const contractAmount = Number(est.TotalAmt || 0);

    const { error } = await admin.from('jobs').upsert(
      {
        qbo_estimate_id: qboEstimateId,
        qbo_customer_id: qboCustomerId,
        job_number: jobNumber,
        title: customerName,
        address,
        contract_amount: contractAmount,
        status: 'active'
      },
      { onConflict: 'qbo_estimate_id' }
    );

    await admin.from('qbo_sync_log').insert({
      direction: 'pull',
      entity_type: 'estimate',
      local_id: jobNumber,
      qbo_id: qboEstimateId,
      status: error ? 'error' : 'success',
      error_message: error ? error.message : null
    });

    if (!error) imported += 1;
  }
  return { found: estimates.length, imported };
}
