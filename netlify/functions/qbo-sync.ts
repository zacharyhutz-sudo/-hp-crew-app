import type { Handler } from '@netlify/functions';
import { requireApprover } from './_auth';
import {
  getActiveQboConnection,
  qboRequest,
  pullAcceptedEstimates,
  fetchQboEstimates,
  importQboEstimates,
  revokeQboConnection
} from './_qbo';

function netTimeParts(entry: any): { hours: number; minutes: number } {
  const start = new Date(entry.clock_in_at).getTime();
  const end = entry.clock_out_at ? new Date(entry.clock_out_at).getTime() : start;
  let breakMs = 0;
  for (const b of entry.time_breaks || []) {
    if (b.break_start_at && b.break_end_at) {
      breakMs += Math.max(0, new Date(b.break_end_at).getTime() - new Date(b.break_start_at).getTime());
    }
  }
  const totalMins = Math.max(0, Math.round((end - start - breakMs) / 60000));
  return { hours: Math.floor(totalMins / 60), minutes: totalMins % 60 };
}

/** Parses stored mapping like "Vendor:42" or "Employee:12" (defaults to Vendor if unprefixed) */
function parseQboWorkerRef(raw: string): { type: 'Vendor' | 'Employee'; id: string } {
  if (raw.startsWith('Employee:')) return { type: 'Employee', id: raw.slice(9) };
  if (raw.startsWith('Vendor:')) return { type: 'Vendor', id: raw.slice(7) };
  return { type: 'Vendor', id: raw };
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  try {
    const { admin } = await requireApprover(event.headers.authorization);
    const body = JSON.parse(event.body || '{}');

    if (body.action === 'status') {
      const conn = await getActiveQboConnection(admin).catch(() => null);
      const { data: logs } = await admin
        .from('qbo_sync_log')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);
      return {
        statusCode: 200,
        body: JSON.stringify({
          connected: Boolean(conn),
          environment: conn?.environment || process.env.QBO_ENV || 'sandbox',
          realmId: conn?.realm_id || null,
          refreshExpiresAt: conn?.refresh_expires_at || null,
          logs: logs || []
        })
      };
    }

    if (body.action === 'disconnect') {
      const result = await revokeQboConnection(admin);
      return { statusCode: 200, body: JSON.stringify(result) };
    }

    if (body.action === 'list_estimates') {
      const { allEstimates, statusCounts } = await fetchQboEstimates(admin);
      const list = allEstimates.map((e: any) => ({
        id: String(e.Id),
        docNumber: String(e.DocNumber || `QBO-${e.Id}`),
        customer: String(e.CustomerRef?.name || 'Customer'),
        status: String(e.TxnStatus || 'Unknown'),
        total: Number(e.TotalAmt || 0),
        txnDate: e.TxnDate || ''
      }));
      return { statusCode: 200, body: JSON.stringify({ estimates: list, statusCounts }) };
    }

    if (body.action === 'import_selected_estimate') {
      const { estimateId } = body;
      const res = await qboRequest(admin, `estimate/${encodeURIComponent(String(estimateId))}`);
      const est = res?.Estimate;
      if (!est) throw new Error('Estimate not found in QuickBooks');
      const out = await importQboEstimates(admin, [est]);
      return { statusCode: 200, body: JSON.stringify(out) };
    }

    if (body.action === 'pull_estimates') {
      const statuses = Array.isArray(body.statuses) && body.statuses.length > 0
        ? body.statuses
        : ['Accepted'];
      const result = await pullAcceptedEstimates(admin, statuses);
      return { statusCode: 200, body: JSON.stringify(result) };
    }

    if (body.action === 'pull_vendors_and_employees') {
      const vq = encodeURIComponent('SELECT Id, DisplayName, Active FROM Vendor WHERE Active = true MAXRESULTS 200');
      const eq = encodeURIComponent('SELECT Id, DisplayName, Active FROM Employee WHERE Active = true MAXRESULTS 100');
      const [vRes, eRes] = await Promise.all([
        qboRequest(admin, `query?query=${vq}`).catch(() => ({ QueryResponse: {} })),
        qboRequest(admin, `query?query=${eq}`).catch(() => ({ QueryResponse: {} }))
      ]);
      const vendors = (vRes?.QueryResponse?.Vendor || []).map((v: any) => ({
        key: `Vendor:${v.Id}`,
        name: `${v.DisplayName} (Sub/Vendor #${v.Id})`
      }));
      const employees = (eRes?.QueryResponse?.Employee || []).map((e: any) => ({
        key: `Employee:${e.Id}`,
        name: `${e.DisplayName} (Employee #${e.Id})`
      }));
      return { statusCode: 200, body: JSON.stringify({ workers: [...vendors, ...employees] }) };
    }

    if (body.action === 'push_approved_time') {
      const { start, end } = body;
      const { data: entries, error } = await admin
        .from('time_entries')
        .select('*, profiles!employee_id(id, full_name, qbo_employee_id), jobs(id, job_number, title, qbo_customer_id), time_breaks(*)')
        .eq('status', 'approved')
        .is('qbo_time_activity_id', null)
        .gte('work_date', start)
        .lte('work_date', end);

      if (error) throw new Error(error.message);

      let pushed = 0;
      let skipped = 0;
      const errors: string[] = [];

      for (const e of entries || []) {
        const rawRef = e.profiles?.qbo_employee_id;
        if (!rawRef) {
          skipped += 1;
          continue;
        }
        const { hours, minutes } = netTimeParts(e);
        if (hours === 0 && minutes === 0) {
          skipped += 1;
          continue;
        }
        const ref = parseQboWorkerRef(rawRef);
        const payload: any = {
          NameOf: ref.type,
          TxnDate: e.work_date,
          Hours: hours,
          Minutes: minutes,
          Description: `${e.profiles?.full_name || 'Crew'} — Job #${e.jobs?.job_number || ''} ${e.jobs?.title || ''}`.trim()
        };
        if (ref.type === 'Vendor') {
          payload.VendorRef = { value: ref.id };
        } else {
          payload.EmployeeRef = { value: ref.id };
        }
        if (e.jobs?.qbo_customer_id) {
          payload.CustomerRef = { value: e.jobs.qbo_customer_id };
        }

        try {
          const created = await qboRequest(admin, 'timeactivity', { method: 'POST', body: payload });
          const qboId = String(created?.TimeActivity?.Id || '');
          await admin.from('time_entries').update({ qbo_time_activity_id: qboId }).eq('id', e.id);
          await admin.from('qbo_sync_log').insert({
            direction: 'push',
            entity_type: 'time_activity',
            local_id: e.id,
            qbo_id: qboId,
            status: 'success'
          });
          pushed += 1;
        } catch (ex: any) {
          await admin.from('qbo_sync_log').insert({
            direction: 'push',
            entity_type: 'time_activity',
            local_id: e.id,
            status: 'error',
            error_message: ex.message
          });
          errors.push(ex.message);
        }
      }

      return { statusCode: 200, body: JSON.stringify({ pushed, skipped, errors }) };
    }

    if (body.action === 'push_approved_expenses') {
      const payAcct = process.env.QBO_DEFAULT_PAYMENT_ACCOUNT_ID;
      const expAcct = process.env.QBO_DEFAULT_EXPENSE_ACCOUNT_ID;
      if (!payAcct || !expAcct) {
        throw new Error('Set QBO_DEFAULT_PAYMENT_ACCOUNT_ID and QBO_DEFAULT_EXPENSE_ACCOUNT_ID in Netlify before pushing expenses.');
      }

      const { data: expenses, error } = await admin
        .from('expenses')
        .select('*, jobs(job_number, title, qbo_customer_id)')
        .eq('status', 'approved')
        .is('qbo_purchase_id', null);
      if (error) throw new Error(error.message);

      let pushed = 0;
      const errors: string[] = [];

      for (const ex of expenses || []) {
        const lineDetail: any = { AccountRef: { value: expAcct } };
        if (ex.jobs?.qbo_customer_id) {
          lineDetail.CustomerRef = { value: ex.jobs.qbo_customer_id };
        }
        const payload = {
          PaymentType: 'Cash',
          AccountRef: { value: payAcct },
          TxnDate: ex.expense_date,
          PrivateNote: `${ex.vendor} — Job #${ex.jobs?.job_number || ''}`,
          Line: [
            {
              Amount: Math.round(ex.amount_cents) / 100,
              DetailType: 'AccountBasedExpenseLineDetail',
              Description: `${ex.vendor} (${ex.category})`,
              AccountBasedExpenseLineDetail: lineDetail
            }
          ]
        };
        try {
          const created = await qboRequest(admin, 'purchase', { method: 'POST', body: payload });
          const qboId = String(created?.Purchase?.Id || '');
          await admin.from('expenses').update({ qbo_purchase_id: qboId }).eq('id', ex.id);
          await admin.from('qbo_sync_log').insert({
            direction: 'push',
            entity_type: 'purchase',
            local_id: ex.id,
            qbo_id: qboId,
            status: 'success'
          });
          pushed += 1;
        } catch (err: any) {
          await admin.from('qbo_sync_log').insert({
            direction: 'push',
            entity_type: 'purchase',
            local_id: ex.id,
            status: 'error',
            error_message: err.message
          });
          errors.push(err.message);
        }
      }

      return { statusCode: 200, body: JSON.stringify({ pushed, errors }) };
    }

    return { statusCode: 400, body: JSON.stringify({ error: 'Unknown QBO action' }) };
  } catch (err: any) {
    return { statusCode: 400, body: JSON.stringify({ error: err.message }) };
  }
};
