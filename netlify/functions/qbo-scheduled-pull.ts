import type { Config } from '@netlify/functions';
import { getAdminClient } from './_auth';
import { getActiveQboConnection, pullAcceptedEstimates } from './_qbo';

/**
 * Automatically pulls newly Accepted QuickBooks Online Estimates into public.jobs
 * every 30 minutes (no-ops safely if QBO is not yet connected).
 */
export default async function handler() {
  try {
    const admin = getAdminClient();
    const conn = await getActiveQboConnection(admin);
    if (!conn) return;
    await pullAcceptedEstimates(admin);
  } catch (err) {
    console.error('Scheduled QBO estimate pull failed:', err);
  }
}

export const config: Config = {
  schedule: '*/30 * * * *'
};
