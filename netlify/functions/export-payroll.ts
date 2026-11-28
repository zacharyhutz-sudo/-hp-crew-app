import type { Handler } from '@netlify/functions';
import ExcelJS from 'exceljs';
import { requireApprover } from './_auth';

function safeCell(val: string | null | undefined): string {
  const s = String(val ?? '');
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

function netMinutes(entry: any): { breakMins: number; netMins: number } {
  const start = new Date(entry.clock_in_at).getTime();
  const end = entry.clock_out_at ? new Date(entry.clock_out_at).getTime() : start;
  let breakMs = 0;
  for (const b of entry.time_breaks || []) {
    if (b.break_start_at && b.break_end_at) {
      breakMs += Math.max(0, new Date(b.break_end_at).getTime() - new Date(b.break_start_at).getTime());
    }
  }
  const breakMins = Math.round(breakMs / 60000);
  const netMins = Math.max(0, Math.round((end - start) / 60000) - breakMins);
  return { breakMins, netMins };
}

export const handler: Handler = async (event) => {
  try {
    const { admin } = await requireApprover(event.headers.authorization);
    const q = event.queryStringParameters || {};
    const start = q.start || '';
    const end = q.end || '';
    const format = q.format === 'csv' ? 'csv' : 'xlsx';
    const includePending = q.includePending === 'true';
    const lang = q.lang === 'es' ? 'es' : 'en';

    let query = admin
      .from('time_entries')
      .select('*, profiles!employee_id(full_name), jobs(job_number, title), time_breaks(*)')
      .gte('work_date', start)
      .lte('work_date', end)
      .order('work_date', { ascending: true });

    query = includePending ? query.in('status', ['approved', 'pending']) : query.eq('status', 'approved');

    let expQuery = admin
      .from('expenses')
      .select('*, profiles!submitted_by(full_name), jobs(job_number, title)')
      .gte('expense_date', start)
      .lte('expense_date', end)
      .order('expense_date', { ascending: true });

    expQuery = includePending ? expQuery.in('status', ['approved', 'pending']) : expQuery.eq('status', 'approved');

    const [{ data: entries, error }, { data: expenses }] = await Promise.all([query, expQuery]);
    if (error) throw new Error(error.message);

    const rows = (entries || []).map((e: any) => {
      const { breakMins, netMins } = netMinutes(e);
      const netHours = Math.round((netMins / 60) * 100) / 100;
      const dow = new Date(`${e.work_date}T12:00:00Z`).getUTCDay();
      return {
        id: e.id,
        worker: safeCell(e.profiles?.full_name),
        jobNumber: safeCell(e.jobs?.job_number),
        jobTitle: safeCell(e.jobs?.title),
        workDate: e.work_date,
        dow,
        clockIn: e.clock_in_at,
        clockOut: e.clock_out_at || '',
        breakMins,
        netHours,
        status: e.status
      };
    });

    if (format === 'csv') {
      const header = ['Entry ID', 'Worker', 'Job #', 'Job', 'Work Date', 'Clock In', 'Clock Out', 'Unpaid Break (min)', 'Net Hours', 'Status'];
      const csvLines = [
        header.join(','),
        ...rows.map((r) =>
          [r.id, r.worker, r.jobNumber, r.jobTitle, r.workDate, r.clockIn, r.clockOut, r.breakMins, r.netHours.toFixed(2), r.status]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(',')
        )
      ];
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="HP_Payroll_${start}_to_${end}.csv"`
        },
        body: csvLines.join('\n')
      };
    }

    const reimbByWorker = new Map<string, number>();
    for (const ex of expenses || []) {
      if (ex.is_reimbursement) {
        const w = safeCell(ex.profiles?.full_name);
        reimbByWorker.set(w, (reimbByWorker.get(w) || 0) + ex.amount_cents / 100);
      }
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HP Home Improvements Crew App';

    // Tab 1: Weekly Summary (Sat -> Fri + Total Hours + Approved Reimbursements $)
    const ws1 = wb.addWorksheet(lang === 'es' ? 'Resumen Semanal' : 'Weekly Summary');
    ws1.addRow([
      lang === 'es' ? 'Trabajador' : 'Worker',
      'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri',
      lang === 'es' ? 'Total Horas' : 'Total Hours',
      lang === 'es' ? 'Reembolsos ($)' : 'Reimbursements ($)'
    ]);
    ws1.getRow(1).font = { bold: true };
    ws1.views = [{ state: 'frozen', ySplit: 1 }];

    const byWorker = new Map<string, number[]>();
    const dayIdx: Record<number, number> = { 6: 0, 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
    for (const r of rows) {
      if (!byWorker.has(r.worker)) byWorker.set(r.worker, [0, 0, 0, 0, 0, 0, 0]);
      byWorker.get(r.worker)![dayIdx[r.dow]] += r.netHours;
    }
    for (const w of reimbByWorker.keys()) {
      if (!byWorker.has(w)) byWorker.set(w, [0, 0, 0, 0, 0, 0, 0]);
    }
    for (const [worker, days] of byWorker.entries()) {
      const total = Math.round(days.reduce((a, b) => a + b, 0) * 100) / 100;
      const reimb = Math.round((reimbByWorker.get(worker) || 0) * 100) / 100;
      ws1.addRow([worker, ...days.map((d) => Math.round(d * 100) / 100), total, reimb]);
    }

    // Tab 2: Detailed Entries
    const ws2 = wb.addWorksheet(lang === 'es' ? 'Registros Detallados' : 'Detailed Entries');
    ws2.addRow(['Entry ID', 'Worker', 'Job #', 'Job', 'Work Date', 'Clock In', 'Clock Out', 'Unpaid Break (min)', 'Net Hours', 'Status']);
    ws2.getRow(1).font = { bold: true };
    ws2.views = [{ state: 'frozen', ySplit: 1 }];
    for (const r of rows) {
      ws2.addRow([r.id, r.worker, r.jobNumber, r.jobTitle, r.workDate, r.clockIn, r.clockOut, r.breakMins, r.netHours, r.status]);
    }

    // Tab 3: Hours by Job
    const ws3 = wb.addWorksheet(lang === 'es' ? 'Horas por Trabajo' : 'Hours by Job');
    ws3.addRow(['Job #', 'Job', 'Worker', 'Total Hours']);
    ws3.getRow(1).font = { bold: true };
    const byJobWorker = new Map<string, { jobNumber: string; jobTitle: string; worker: string; hrs: number }>();
    for (const r of rows) {
      const key = `${r.jobNumber}||${r.worker}`;
      const cur = byJobWorker.get(key) || { jobNumber: r.jobNumber, jobTitle: r.jobTitle, worker: r.worker, hrs: 0 };
      cur.hrs = Math.round((cur.hrs + r.netHours) * 100) / 100;
      byJobWorker.set(key, cur);
    }
    for (const v of byJobWorker.values()) {
      ws3.addRow([v.jobNumber, v.jobTitle, v.worker, v.hrs]);
    }

    // Tab 4: Expenses & Reimbursements (Coded by QBO Job #)
    const ws4 = wb.addWorksheet(lang === 'es' ? 'Gastos y Reembolsos' : 'Expenses & Reimbursements');
    ws4.addRow(['Date', 'Submitted By', 'Job #', 'Job', 'Vendor', 'Category', 'Amount ($)', 'Reimbursement?', 'Status']);
    ws4.getRow(1).font = { bold: true };
    ws4.views = [{ state: 'frozen', ySplit: 1 }];
    for (const ex of expenses || []) {
      ws4.addRow([
        ex.expense_date,
        safeCell(ex.profiles?.full_name),
        safeCell(ex.jobs?.job_number),
        safeCell(ex.jobs?.title),
        safeCell(ex.vendor),
        safeCell(ex.category),
        Math.round((ex.amount_cents / 100) * 100) / 100,
        ex.is_reimbursement ? 'Yes' : 'No',
        ex.status
      ]);
    }

    // Tab 5: Report Information
    const ws5 = wb.addWorksheet(lang === 'es' ? 'Info del Reporte' : 'Report Information');
    ws5.addRow(['Company', 'HP Home Improvements']);
    ws5.addRow(['Pay Period', `${start} to ${end} (Sat-Fri)`]);
    ws5.addRow(['Time Zone', 'America/New_York']);
    ws5.addRow(['Approval Filter', includePending ? 'Approved + Pending' : 'Approved Only']);
    ws5.addRow(['Overtime Recorded', 'No (per HP policy)']);
    ws5.addRow(['Exported At (UTC)', new Date().toISOString()]);

    const buf = await wb.xlsx.writeBuffer();
    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="HP_Payroll_${start}_to_${end}.xlsx"`
      },
      body: Buffer.from(buf).toString('base64')
    };
  } catch (err: any) {
    return { statusCode: 403, body: JSON.stringify({ error: err.message }) };
  }
};
