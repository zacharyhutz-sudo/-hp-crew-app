import { createClient } from '@supabase/supabase-js';

export function getAdminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing server Supabase credentials');
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function requireApprover(authHeader?: string) {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('Unauthorized');
  }
  const token = authHeader.slice(7);
  const admin = getAdminClient();
  const { data: userRes, error } = await admin.auth.getUser(token);
  if (error || !userRes.user) throw new Error('Invalid session');

  const { data: profile } = await admin
    .from('profiles')
    .select('id, role, is_active')
    .eq('id', userRes.user.id)
    .single();

  if (!profile || !profile.is_active || profile.role !== 'approver') {
    throw new Error('Forbidden: approver role required');
  }
  return { admin, actorId: profile.id };
}
