import { q } from '../db.js';
import { today } from '../util.js';
import { computeRanking } from './ranking.js';

// Reporting filters (R-DB-10). Every figure is cut off at `to`; `from` bounds
// the period on the loan, receipt and submission cards. There is no entity
// filter because the platform has no legal-entity model yet (A-001), and the
// product filter applies to the loan cards only: the ledger account and the
// membership tables are kept per group, not per product.
function filters(input) {
  return {
    branchId: input.branchId || null,
    groupType: input.groupType || null,
    officerId: input.officerId || null,
    district: input.district || null,
    product: input.product || null,
    from: input.from || null,
    to: input.to || today(),
  };
}

// A group counts at the cut-off only if it existed then, which is why the
// created_at bound sits here rather than on the individual card.
const GROUP_WHERE = `($1::uuid IS NULL OR g.branch_id=$1) AND ($2::text IS NULL OR g.type=$2) AND ($3::uuid IS NULL OR EXISTS (
  SELECT 1 FROM role_assignments ra WHERE ra.user_id=$3 AND ra.status='active' AND (ra.scope_type='Org' OR (ra.scope_type='Branch' AND ra.scope_id=g.branch_id::text) OR (ra.scope_type='Group' AND ra.scope_id=g.id::text))))
  AND ($4::text IS NULL OR b.district=$4) AND g.created_at::date <= $5::date`;

const scopedGroupIds = async (f) => {
  const rows = (await q(`SELECT g.id FROM groups g JOIN org_branches b ON b.id=g.branch_id WHERE ${GROUP_WHERE} ORDER BY g.name`,
    [f.branchId, f.groupType, f.officerId, f.district, f.to])).rows;
  return rows.map((r) => r.id);
};
const orNone = (ids) => (ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);

export async function dashboardData(caller, input = {}) {
  const f = filters(input);
  const groups = (await q(`SELECT g.* FROM groups g JOIN org_branches b ON b.id=g.branch_id WHERE ${GROUP_WHERE} ORDER BY g.name`,
    [f.branchId, f.groupType, f.officerId, f.district, f.to])).rows;
  const ids = orNone(groups.map((g) => g.id));
  const statusBreakdown = {};
  for (const g of groups) statusBreakdown[g.status] = (statusBreakdown[g.status] || 0) + 1;
  const active = groups.filter((g) => g.status === 'Active').length;
  const members = (await q(
    `SELECT COUNT(DISTINCT m.person_id)::int AS people, COUNT(m.id)::int AS memberships
     FROM memberships m WHERE m.status='active' AND m.join_date <= $2::date AND m.group_id = ANY($1::uuid[])`, [ids, f.to],
  )).rows[0];
  const gender = (await q(
    `SELECT p.gender, COUNT(DISTINCT p.id)::int AS n FROM persons p JOIN memberships m ON m.person_id=p.id
     WHERE m.status='active' AND m.join_date <= $2::date AND m.group_id = ANY($1::uuid[]) GROUP BY p.gender`, [ids, f.to],
  )).rows;
  // R-DB-4 / R-DB-5: distinct loans disbursed in the period, each tranche
  // counted once and never beyond the approved principal.
  const loans = (await q(
    `WITH t AS (
       SELECT l.id, l.amount AS approved, SUM(d.amount) AS tranche_total
         FROM disbursements d JOIN loan_applications l ON l.id=d.loan_id
        WHERE l.group_id = ANY($1::uuid[]) AND d.disbursed_on <= $2::date
          AND ($3::date IS NULL OR d.disbursed_on >= $3::date)
          AND ($4::text IS NULL OR l.product=$4)
        GROUP BY l.id, l.amount)
     SELECT COUNT(*)::int AS count, COALESCE(SUM(LEAST(approved, tranche_total)),0) AS value FROM t`, [ids, f.to, f.from, f.product],
  )).rows[0];
  const ledger = (await q(
    `SELECT COALESCE(SUM(principal),0) AS principal, COALESCE(SUM(interest_due),0) AS interest, COALESCE(SUM(fees_due),0) AS fees
     FROM mock_ledger_accounts WHERE group_id = ANY($1::uuid[])`, [ids],
  )).rows[0];
  // R-DB-6: the ledger schedule unpaid at the cut-off date. The mock ledger
  // stores one installment amount per due date, so this is the scheduled
  // amount still outstanding then, not a principal/interest split (R-AR-2).
  const outstanding = (await q(
    `SELECT COALESCE(SUM(s.amount),0) AS amount FROM mock_ledger_accounts a
     CROSS JOIN LATERAL jsonb_to_recordset(a.schedule) AS s(due_date date, amount bigint, paid_date date)
     WHERE a.group_id = ANY($1::uuid[]) AND s.due_date <= $2::date AND (s.paid_date IS NULL OR s.paid_date > $2::date)`, [ids, f.to],
  )).rows[0];
  const flowWhere = `group_id = ANY($1::uuid[]) AND submitted_at::date <= $2::date AND ($3::date IS NULL OR submitted_at::date >= $3::date)`;
  const submitted = (await q(
    `SELECT COALESCE(SUM(total_amount),0) AS value, COUNT(*)::int AS count FROM group_submissions
     WHERE ${flowWhere} AND status IN ('submitted','difference','verified','partially_verified','posting_pending','posted')`, [ids, f.to, f.from],
  )).rows[0];
  const verified = (await q(
    `SELECT COALESCE(SUM(total_amount),0) AS value, COUNT(*)::int AS count FROM group_submissions
     WHERE ${flowWhere} AND status IN ('verified','partially_verified','posting_pending','posted')`, [ids, f.to, f.from],
  )).rows[0];
  const posted = (await q(
    `SELECT COALESCE(SUM(amount),0) AS value, COUNT(*)::int AS count FROM ledger_postings
     WHERE status='posted' AND submission_id IN (SELECT id FROM group_submissions WHERE ${flowWhere})`, [ids, f.to, f.from],
  )).rows[0];
  const receipts = (await q(
    `SELECT COALESCE(SUM(amount),0) AS value, COUNT(*)::int AS count FROM receipts
     WHERE group_id = ANY($1::uuid[]) AND receipt_date <= $2::date AND ($3::date IS NULL OR receipt_date >= $3::date)`, [ids, f.to, f.from],
  )).rows[0];
  const allocated = (await q(
    `SELECT COALESCE(SUM(a.amount),0) AS value FROM allocations a JOIN receipts r ON r.id=a.receipt_id
     WHERE r.group_id = ANY($1::uuid[]) AND r.receipt_date <= $2::date AND ($3::date IS NULL OR r.receipt_date >= $3::date)`, [ids, f.to, f.from],
  )).rows[0];
  const failures = (await q(
    `SELECT COUNT(*)::int AS n FROM finance_exceptions WHERE status='open' AND entity_id IN (SELECT id::text FROM group_submissions WHERE group_id = ANY($1::uuid[]))`, [ids],
  )).rows[0];
  const arrears = (await q(
    `SELECT COALESCE(SUM(s.amount),0) AS due, COALESCE(SUM(CASE WHEN s.due_date < $2::date THEN s.amount ELSE 0 END),0) AS overdue
     FROM mock_ledger_accounts a
     CROSS JOIN LATERAL jsonb_to_recordset(a.schedule) AS s(due_date date, amount bigint, paid_date date)
     WHERE a.group_id = ANY($1::uuid[]) AND s.due_date <= $2::date AND (s.paid_date IS NULL OR s.paid_date > $2::date)`, [ids, f.to],
  )).rows[0];
  const districts = (await q('SELECT DISTINCT district FROM org_branches ORDER BY district')).rows.map((r) => r.district);
  const products = (await q('SELECT DISTINCT product FROM loan_applications WHERE group_id = ANY($1::uuid[]) ORDER BY product', [ids])).rows.map((r) => r.product);
  const ranking = await computeRanking({ cutoff: f.to, client: { query: q } });
  const top = ranking.top.filter((r) => ids.includes(r.groupId)).slice(0, 10);
  return {
    meta: { lastRefreshed: new Date().toISOString(), cutoff: f.to, reconciliationStatus: Number(failures.n) ? 'attention' : 'reconciled', filters: f, districts, products },
    cards: {
      groups: { total: groups.length, active, statusBreakdown },
      members: { people: members.people, memberships: members.memberships, gender },
      loansAdvanced: { count: loans.count, value: Number(loans.value) },
      outstandingPrincipal: Number(ledger.principal),
      outstandingAtCutoff: Number(outstanding.amount),
      totalPayable: { principal: Number(ledger.principal), interest: Number(ledger.interest), fees: Number(ledger.fees) },
      arrears: { due: Number(arrears.due), overdue: Number(arrears.overdue), verifiedReceipts: Number(receipts.value), unallocated: Number(receipts.value) - Number(allocated.value), postingFailures: failures.n },
      flows: {
        submitted: { value: Number(submitted.value), count: submitted.count },
        verified: { value: Number(verified.value), count: verified.count },
        posted: { value: Number(posted.value), count: posted.count },
      },
      topTen: top,
    },
  };
}

export async function drilldown(caller, card, input = {}) {
  const f = filters(input);
  const ids = orNone(await scopedGroupIds(f));
  switch (card) {
    case 'groups':
      return (await q(`SELECT g.id, g.name, g.type, g.status, b.name AS branch, b.district, g.registration_evidence_status FROM groups g JOIN org_branches b ON b.id=g.branch_id WHERE g.id = ANY($1::uuid[]) ORDER BY g.name`, [ids])).rows;
    case 'members':
      return (await q(`SELECT DISTINCT p.id, p.full_name, p.gender, g.name AS group_name, m.join_date FROM persons p JOIN memberships m ON m.person_id=p.id JOIN groups g ON g.id=m.group_id WHERE m.status='active' AND m.join_date <= $2::date AND g.id = ANY($1::uuid[]) ORDER BY p.full_name`, [ids, f.to])).rows;
    case 'loansAdvanced':
      return (await q(`SELECT d.id, l.id AS loan_id, l.product, d.amount, d.disbursed_on, g.name AS group_name FROM disbursements d JOIN loan_applications l ON l.id=d.loan_id JOIN groups g ON g.id=l.group_id WHERE l.group_id = ANY($1::uuid[]) AND d.disbursed_on <= $2::date AND ($3::date IS NULL OR d.disbursed_on >= $3::date) AND ($4::text IS NULL OR l.product=$4) ORDER BY d.disbursed_on DESC`, [ids, f.to, f.from, f.product])).rows;
    case 'flows':
      return (await q(`SELECT s.id, s.status, s.total_amount, s.submitted_at, g.name AS group_name FROM group_submissions s JOIN groups g ON g.id=s.group_id WHERE s.group_id = ANY($1::uuid[]) AND s.submitted_at::date <= $2::date AND ($3::date IS NULL OR s.submitted_at::date >= $3::date) ORDER BY s.submitted_at DESC`, [ids, f.to, f.from])).rows;
    case 'arrears':
      return (await q(`SELECT g.name AS group_name, s.due_date, s.amount, s.paid_date FROM mock_ledger_accounts a CROSS JOIN LATERAL jsonb_to_recordset(a.schedule) AS s(due_date date, amount bigint, paid_date date) JOIN groups g ON g.id=a.group_id WHERE a.group_id = ANY($1::uuid[]) AND s.due_date <= $2::date AND (s.paid_date IS NULL OR s.paid_date > $2::date) ORDER BY s.due_date`, [ids, f.to])).rows;
    case 'outstandingPrincipal':
      return (await q(`SELECT g.name AS group_name, b.district, a.principal, a.updated_at FROM mock_ledger_accounts a JOIN groups g ON g.id=a.group_id JOIN org_branches b ON b.id=g.branch_id WHERE a.group_id = ANY($1::uuid[]) AND a.principal > 0 ORDER BY a.principal DESC`, [ids])).rows;
    case 'totalPayable':
      return (await q(`SELECT g.name AS group_name, a.principal, a.interest_due, a.fees_due, (a.principal + a.interest_due + a.fees_due) AS total_payable FROM mock_ledger_accounts a JOIN groups g ON g.id=a.group_id WHERE a.group_id = ANY($1::uuid[]) ORDER BY total_payable DESC`, [ids])).rows;
    case 'topTen':
      return (await computeRanking({ cutoff: f.to, client: { query: q } })).top.filter((r) => ids.includes(r.groupId)).slice(0, 10)
        .map((r, i) => ({ rank: i + 1, group: r.groupName, score: r.score, attendance_percent: r.metrics.attendancePercent, loans: r.inputs.disbursedLoans }));
    default:
      return [];
  }
}
