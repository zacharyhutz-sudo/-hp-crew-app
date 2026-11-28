import type { Handler } from '@netlify/functions';
import { requireApprover } from './_auth';

function toDigits(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  try {
    const { admin } = await requireApprover(event.headers.authorization);
    const body = JSON.parse(event.body || '{}');

    if (body.action === 'create') {
      const digits = toDigits(String(body.phone || ''));
      if (digits.length !== 10) return { statusCode: 400, body: JSON.stringify({ error: '10-digit US phone required' }) };
      if (!body.pin || String(body.pin).length < 6) return { statusCode: 400, body: JSON.stringify({ error: 'PIN must be 6+ characters' }) };

      const email = `${digits}@crew.hp.internal`;
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: String(body.pin),
        email_confirm: true
      });
      if (createErr || !created.user) throw new Error(createErr?.message || 'Could not create user');

      const { error: profErr } = await admin.from('profiles').insert({
        id: created.user.id,
        full_name: String(body.fullName).trim(),
        phone_e164: `+1${digits}`,
        role: body.role || 'employee',
        preferred_lang: body.preferredLang === 'es' ? 'es' : 'en',
        is_active: true
      });
      if (profErr) throw new Error(profErr.message);
      return { statusCode: 200, body: JSON.stringify({ ok: true, id: created.user.id }) };
    }

    if (body.action === 'reset_pin') {
      const { error } = await admin.auth.admin.updateUserById(body.userId, {
        password: String(body.pin)
      });
      if (error) throw new Error(error.message);
      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }

    if (body.action === 'toggle_active') {
      const { error } = await admin
        .from('profiles')
        .update({ is_active: Boolean(body.isActive) })
        .eq('id', body.userId);
      if (error) throw new Error(error.message);
      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }

    return { statusCode: 400, body: JSON.stringify({ error: 'Unknown action' }) };
  } catch (err: any) {
    return { statusCode: 403, body: JSON.stringify({ error: err.message }) };
  }
};
