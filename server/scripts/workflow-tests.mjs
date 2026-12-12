/**
 * Workflow tests. Each test drives the real HTTP API as a real seeded user and
 * asserts a complete concept workflow end to end — the meeting register, the
 * duplicate-person check, the confidential dispute route and the learning
 * record — where the in-app system checks can only reach the services.
 *
 * Fixtures the tests need (a demo person, a learning item) are created by the
 * owner role and removed by the id this run created; meetings, disputes and
 * progress rows are created through the API and deleted by their own ids.
 *
 * Run inside the stack:
 *   docker compose run --rm --no-deps verify node scripts/workflow-tests.mjs
 */
import pg from 'pg';

const BASE = process.env.API_BASE || 'http://api:8080/api';
const PASSWORD = process.env.DEMO_PASSWORD || 'PamojaDemo#2026';
const owner = new pg.Client({ connectionString: process.env.ADMIN_DATABASE_URL || process.env.DATABASE_URL });

const TAG = 'WF-' + Date.now();
const results = [];
const cleanup = [];

// Demo rows must not change: this snapshot proves it.
const SAFETY_QUERY = `SELECT
  (SELECT count(*)::int FROM groups WHERE is_demo) AS demo_groups,
  (SELECT count(*)::int FROM payment_entries WHERE is_demo) AS demo_payment_entries,
  (SELECT count(*)::int FROM receipts WHERE is_demo) AS demo_receipts,
  (SELECT count(*)::int FROM loan_applications WHERE is_demo) AS demo_loans,
  (SELECT count(*)::int FROM role_assignments WHERE is_demo) AS demo_roles,
  (SELECT count(*)::int FROM audit_logs) AS audit_rows`;
let safetyBefore = null;
// A failed owner connection must be reported, not swallowed: the queries in the
// finally block would otherwise wait on a client that never connected, the event
// loop would drain, and the run would exit 0 with no output.
let ownerConnected = false;

function pass(name, detail) { results.push({ name, pass: true, detail }); }
function fail(name, detail) { results.push({ name, pass: false, detail }); }
const describe = (r) => `${r.status} ${r.body?.error?.code || ''} ${r.body?.error?.message || ''}`.trim();
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

async function login(email, password = PASSWORD) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pamoja-client': 'web' },
    body: JSON.stringify({ email, password }),
  });
  const cookies = res.headers.getSetCookie?.() || [];
  const cookie = (cookies[0] || res.headers.get('set-cookie') || '').split(';')[0];
  if (!res.ok || !cookie) throw new Error(`login failed for ${email}: ${res.status} ${await res.text()}`);
  return cookie;
}

function client(cookie) {
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-pamoja-client': 'web', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, ok: res.ok, body: json, text };
  };
  return {
    get: (p, h) => call('GET', p, undefined, h),
    post: (p, b, h) => call('POST', p, b ?? {}, h),
  };
}

async function main() {
  await owner.connect();
  ownerConnected = true;
  safetyBefore = (await owner.query(SAFETY_QUERY)).rows[0];

  const q = async (sql, params) => (await owner.query(sql, params)).rows;
  const [g1] = await q("SELECT * FROM groups WHERE name='Tukolere Wamu VSLA'");
  const [g2] = await q("SELECT * FROM groups WHERE name='Nkumba Investment Club'");
  const users = Object.fromEntries((await q('SELECT id, email FROM users')).map((u) => [u.email, u.id]));

  const member = client(await login('member@yopsa.demo'));
  const member2 = client(await login('member2@yopsa.demo'));
  const treasurer = client(await login('treasurer@yopsa.demo'));
  const secretary = client(await login('secretary@yopsa.demo'));
  const verifier = client(await login('verifier@yopsa.demo'));
  const officer = client(await login('officer@yopsa.demo'));
  const manager = client(await login('manager@yopsa.demo'));

  // 1. R-WF-5 / R-RB-5 / R-WF-7 / R-ME-3 / R-AT-4: the secretary schedules and
  //    opens a meeting, members check in (one with assistance recorded), photos
  //    are refused without the consent policy, the register is confirmed and
  //    closed, and closed minutes change only through an approved amendment
  //    that keeps the original value, the reason, the reviewer and the time.
  {
    const day = new Date().toISOString().slice(0, 10);
    const scheduled = await secretary.post('/meetings', { groupId: g1.id, title: `${TAG} register meeting`, scheduledFor: `${day}T09:00:00Z` });
    const meetingId = scheduled.body?.meeting?.id;
    if (meetingId) {
      cleanup.push(['DELETE FROM meeting_amendments WHERE meeting_id=$1', [meetingId]]);
      cleanup.push(['DELETE FROM minutes WHERE meeting_id=$1', [meetingId]]);
      cleanup.push(['DELETE FROM attendance_records WHERE meeting_id=$1', [meetingId]]);
      cleanup.push(['DELETE FROM meeting_documents WHERE meeting_id=$1', [meetingId]]);
      cleanup.push(['DELETE FROM comments WHERE meeting_id=$1', [meetingId]]);
      cleanup.push(['DELETE FROM meetings WHERE id=$1', [meetingId]]);
    }
    const opened = meetingId ? await secretary.post(`/meetings/${meetingId}/open`) : { status: 0, body: {} };
    const self = meetingId ? await member.post(`/meetings/${meetingId}/check-in`, {}) : { status: 0, body: {} };
    const [otherMember] = await q(
      `SELECT m.person_id FROM memberships m JOIN persons p ON p.id=m.person_id
       WHERE m.group_id=$1 AND m.status='active' AND (p.linked_user_id IS NULL OR p.linked_user_id <> ALL($2::uuid[]))
       ORDER BY m.join_date LIMIT 1`,
      [g1.id, [users['member@yopsa.demo'], users['secretary@yopsa.demo']]],
    );
    const assistedNoMethod = meetingId
      ? await secretary.post(`/meetings/${meetingId}/check-in`, { personId: otherMember?.person_id })
      : { status: 0, body: {} };
    const assisted = meetingId
      ? await secretary.post(`/meetings/${meetingId}/check-in`, { personId: otherMember?.person_id, status: 'present', confirmationMethod: 'Member confirmed on the phone' })
      : { status: 0, body: {} };
    const photo = meetingId
      ? await secretary.post(`/meetings/${meetingId}/documents`, {
        filename: 'photo.png', mime: 'image/png', data: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64'),
        consentFlag: true, photoPolicyAck: true,
      })
      : { status: 0, body: {} };
    const noConsent = meetingId
      ? await secretary.post(`/meetings/${meetingId}/documents`, {
        filename: 'minutes.pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4 test').toString('base64'), photoPolicyAck: true,
      })
      : { status: 0, body: {} };
    const originalMinutes = `${TAG} minutes as recorded at the meeting.`;
    const minutes = meetingId ? await secretary.post(`/meetings/${meetingId}/minutes`, { body: originalMinutes }) : { status: 0, body: {} };
    const confirmed = meetingId ? await secretary.post(`/meetings/${meetingId}/confirm-register`) : { status: 0, body: {} };
    const lateCheckIn = meetingId ? await member.post(`/meetings/${meetingId}/check-in`, {}) : { status: 0, body: {} };
    const closed = meetingId ? await secretary.post(`/meetings/${meetingId}/close`) : { status: 0, body: {} };
    const amendment = meetingId
      ? await secretary.post(`/meetings/${meetingId}/amendments`, {
        field: 'minutes', newValue: `${TAG} minutes corrected after the meeting.`, reason: 'Members corrected a name in the minutes',
      })
      : { status: 0, body: {} };
    const amendmentId = amendment.body?.amendment?.id;
    const selfApprove = amendmentId ? await secretary.post(`/meetings/${meetingId}/amendments/${amendmentId}/approve`, {}) : { status: 0, body: {} };
    const approved = amendmentId ? await officer.post(`/meetings/${meetingId}/amendments/${amendmentId}/approve`, {}) : { status: 0, body: {} };
    const applied = amendmentId ? (await q('SELECT * FROM meeting_amendments WHERE id=$1', [amendmentId]))[0] : null;
    const finalMinutes = meetingId ? (await q('SELECT body FROM minutes WHERE meeting_id=$1', [meetingId]))[0]?.body : null;
    const register = meetingId ? await secretary.get(`/meetings/${meetingId}`) : { status: 0, body: {} };
    const registerRows = register.body?.register || [];
    const assistedRow = registerRows.find((r) => r.person_id === otherMember?.person_id)?.attendance;
    const ok = scheduled.status === 201 && opened.body?.status === 'open'
      && self.status === 201 && self.body?.attendance?.method === 'self' && self.body?.attendance?.recorded_by === users['member@yopsa.demo']
      && assistedNoMethod.status === 400
      && assisted.status === 201 && assisted.body?.attendance?.method === 'assisted'
      && assisted.body?.attendance?.recorded_by === users['secretary@yopsa.demo']
      && assisted.body?.attendance?.confirmation_method === 'Member confirmed on the phone'
      && photo.status === 400 && /photo/i.test(photo.body?.error?.message || '')
      && noConsent.status === 400
      && minutes.status === 200 && confirmed.body?.status === 'register_confirmed'
      && lateCheckIn.status === 400 && closed.body?.status === 'closed'
      && amendment.status === 201 && amendment.body?.amendment?.original_value === originalMinutes
      && selfApprove.status === 403 && approved.status === 200
      && applied?.status === 'approved' && applied?.reviewed_by === users['officer@yopsa.demo'] && Boolean(applied?.applied_at)
      && applied?.reason === 'Members corrected a name in the minutes' && applied?.requested_by === users['secretary@yopsa.demo']
      && finalMinutes === `${TAG} minutes corrected after the meeting.`
      && assistedRow?.status === 'present';
    (ok ? pass : fail)('Meeting register, assisted check-in, photo consent and an approved amendment',
      `scheduled=${scheduled.status} open=${opened.body?.status} self=${self.status}/${self.body?.attendance?.method} assistedNoMethod=${describe(assistedNoMethod)} assisted=${assisted.status}/${assisted.body?.attendance?.method}/${assisted.body?.attendance?.confirmation_method} photo=${describe(photo)} noConsent=${describe(noConsent)} minutes=${minutes.status} register=${confirmed.body?.status} lateCheckIn=${describe(lateCheckIn)} close=${closed.body?.status} amendment=${amendment.status}/original=${amendment.body?.amendment?.original_value === originalMinutes} selfApprove=${describe(selfApprove)} approve=${approved.status} applied=${applied?.status}/reviewer=${applied?.reviewed_by === users['officer@yopsa.demo']}/time=${Boolean(applied?.applied_at)} minutesApplied=${finalMinutes === `${TAG} minutes corrected after the meeting.`} registerRow=${assistedRow?.status}`);
  }

  // 2. R-WF-3: a person already registered in another group is reported with
  //    their existing obligations, and no second membership is created until
  //    the duplicate is acknowledged.
  {
    const phone = '+2567000' + String(Date.now()).slice(-5);
    const person = (await q(
      "INSERT INTO persons (full_name, phone, consent_recorded, consent_at, is_demo) VALUES ($1,$2,true,now(),true) RETURNING *",
      [`${TAG} Existing Person`, phone],
    ))[0];
    const membership = (await q(
      "INSERT INTO memberships (person_id, group_id, join_date, status, is_demo) VALUES ($1,$2,current_date,'active',true) RETURNING *",
      [person.id, g2.id],
    ))[0];
    cleanup.push(['DELETE FROM memberships WHERE id=$1', [membership.id]]);
    cleanup.push(['DELETE FROM persons WHERE id=$1', [person.id]]);
    const duplicate = await officer.post(`/groups/${g1.id}/members`, {
      fullName: `${TAG} Duplicate Attempt`, phone, gender: 'Female', consentRecorded: true,
    });
    const existing = duplicate.body?.error?.details?.existing || [];
    const obligations = duplicate.body?.error?.details?.obligations || [];
    const created = (await q('SELECT count(*)::int AS n FROM memberships WHERE person_id=$1 AND group_id=$2', [person.id, g1.id]))[0].n;
    const ok = duplicate.status === 409 && duplicate.body?.error?.details?.code === 'DUPLICATE_MEMBER'
      && existing.length === 1 && existing[0].group_name === g2.name
      && obligations.length === 1 && obligations[0].group === g2.name && Boolean(obligations[0].status)
      && created === 0;
    (ok ? pass : fail)('Duplicate person reported with existing obligations',
      `status=${describe(duplicate)} existing=${existing.map((e) => e.group_name).join(',')} obligations=${JSON.stringify(obligations)} newMemberships=${created}`);
  }

  // 3. R-CM-2 / R-AT-4 / R-WF-11: a member's dispute is visible to that member
  //    and the assigned reviewer only, the member's entry reads Disputed while
  //    it is open, and resolving it keeps the original value, the reason, the
  //    reviewer and the time.
  {
    // A fresh draft entry for the member: the demo entry already carries the
    // seed's own open dispute, so this one starts from a clean Pending state.
    const [memberPerson] = await q('SELECT id FROM persons WHERE linked_user_id=$1', [users['member@yopsa.demo']]);
    const entryKey = TAG + '-dispute-entry';
    const recorded = await treasurer.post('/payments/entries', {
      groupId: g1.id, memberPersonId: memberPerson.id, category: 'savings', amount: 20000,
      collectionDate: new Date().toISOString().slice(0, 10), idempotencyKey: entryKey,
    });
    const entry = recorded.body?.entry;
    if (entry?.id) cleanup.push(['DELETE FROM payment_entries WHERE id=$1', [entry.id]]);
    cleanup.push(['DELETE FROM idempotency_keys WHERE key=$1', [entryKey]]);
    const paymentsBefore = await member.get('/me/payments');
    const chipBefore = (paymentsBefore.body?.payments || []).find((p) => p.id === entry?.id)?.chip;
    const raised = entry ? await member.post('/disputes', { kind: 'payment', entityId: entry.id, reason: `${TAG} the recorded amount is wrong` }) : { status: 0, body: {} };
    const disputeId = raised.body?.dispute?.id;
    if (disputeId) cleanup.push(['DELETE FROM disputes WHERE id=$1', [disputeId]]);
    const mine = await member.get('/disputes');
    const staffView = await treasurer.get('/disputes');
    const outsiderView = await member2.get('/disputes');
    const myPayments = await member.get('/me/payments');
    const chip = (myPayments.body?.payments || []).find((p) => p.id === entry?.id)?.chip;
    const resolved = disputeId ? await verifier.post(`/disputes/${disputeId}/resolve`, { resolution: 'Checked against the bank statement', status: 'resolved' }) : { status: 0, body: {} };
    const after = disputeId ? (await q('SELECT * FROM disputes WHERE id=$1', [disputeId]))[0] : null;
    const paymentsAfter = await member.get('/me/payments');
    const chipAfter = (paymentsAfter.body?.payments || []).find((p) => p.id === entry?.id)?.chip;
    const visible = (list) => (list.body?.disputes || []).some((d) => d.id === disputeId);
    const ok = raised.status === 201 && raised.body?.dispute?.original_value === String(entry?.amount)
      && Boolean(raised.body?.dispute?.assigned_to_user_id) && visible(mine)
      && !visible(staffView) && !visible(outsiderView)
      && chipBefore === 'Pending' && chip === 'Disputed' && resolved.status === 200
      && after?.status === 'resolved' && after?.reviewer_user_id === users['verifier@yopsa.demo']
      && Boolean(after?.resolved_at) && after?.original_value === String(entry?.amount)
      && after?.reason === `${TAG} the recorded amount is wrong` && chipAfter === 'Pending';
    (ok ? pass : fail)('A dispute is confidential to the member and the assigned reviewer, and keeps its original value and reviewer',
      `recorded=${recorded.status} raised=${raised.status}/original=${raised.body?.dispute?.original_value}/${entry?.amount} assigned=${Boolean(raised.body?.dispute?.assigned_to_user_id)} visibleMember=${visible(mine)} visibleTreasurer=${visible(staffView)} visibleOtherMember=${visible(outsiderView)} chip=${chipBefore}->${chip}->${chipAfter} resolve=${resolved.status} status=${after?.status} reviewer=${after?.reviewer_user_id === users['verifier@yopsa.demo']} resolvedAt=${Boolean(after?.resolved_at)}`);
  }

  // 4. R-MD-5 / R-LE-2 / R-LE-3 / R-LE-4 / R-WF-15: a lesson carries its
  //    content owner, language, version and review date; it can be assigned to
  //    a group and reached by a member between meetings; opened is separate
  //    from completed; and completing it never clears arrears.
  {
    const item = await manager.post('/learning', {
      title: `${TAG} Fraud prevention lesson`, category: 'fraud_prevention', language: 'Luganda', version: 2,
      contentOwner: 'Yopsa Learning Team', reviewDate: '2027-01-31', kind: 'pdf', url: 'https://example.test/lesson.pdf',
    });
    const itemId = item.body?.item?.id;
    if (itemId) {
      cleanup.push(['DELETE FROM learning_progress WHERE item_id=$1', [itemId]]);
      cleanup.push(['DELETE FROM learning_assignments WHERE item_id=$1', [itemId]]);
      cleanup.push(['DELETE FROM learning_items WHERE id=$1', [itemId]]);
    }
    const assigned = itemId ? await manager.post(`/learning/${itemId}/assign`, { groupId: g1.id }) : { status: 0, body: {} };
    const library = await member.get('/learning');
    const listed = (library.body?.items || []).find((i) => i.id === itemId);
    const arrearsQuery = `SELECT COALESCE(SUM(x.n),0)::int AS overdue FROM mock_ledger_accounts a
      JOIN memberships m ON m.group_id=a.group_id AND m.person_id=$1 AND m.status='active'
      CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM jsonb_array_elements(a.schedule) s
        WHERE (s->>'due_date')::date < current_date AND s->>'paid_date' IS NULL) x`;
    const [memberPerson] = await q('SELECT id FROM persons WHERE linked_user_id=$1', [users['member@yopsa.demo']]);
    const arrearsBefore = (await q(arrearsQuery, [memberPerson.id]))[0].overdue;
    const opened = itemId ? await member.post(`/learning/${itemId}/progress`, { status: 'opened' }) : { status: 0, body: {} };
    const completed = itemId ? await member.post(`/learning/${itemId}/progress`, { status: 'completed' }) : { status: 0, body: {} };
    const arrearsAfter = (await q(arrearsQuery, [memberPerson.id]))[0].overdue;
    const ok = item.status === 201 && item.body?.item?.content_owner === 'Yopsa Learning Team'
      && item.body?.item?.language === 'Luganda' && Number(item.body?.item?.version) === 2
      && iso(item.body?.item?.review_date) === '2027-01-31'
      && assigned.status === 201 && assigned.body?.assigned === true
      && Boolean(listed) && (listed?.assignedGroups || []).includes(g1.name)
      && opened.status === 200 && opened.body?.progress?.status === 'opened'
      && Boolean(opened.body?.progress?.opened_at) && opened.body?.progress?.completed_at === null
      && completed.status === 200 && completed.body?.progress?.status === 'completed'
      && Boolean(completed.body?.progress?.completed_at) && Boolean(completed.body?.progress?.opened_at)
      && arrearsBefore === arrearsAfter;
    (ok ? pass : fail)('Learning records its owner, language, version and review date; opened differs from completed and completion clears no arrears',
      `item=${item.status}/owner=${item.body?.item?.content_owner}/language=${item.body?.item?.language}/version=${item.body?.item?.version}/review=${iso(item.body?.item?.review_date)} assigned=${assigned.status}/${assigned.body?.assigned} listed=${Boolean(listed)} groups=${(listed?.assignedGroups || []).join(',')} opened=${opened.status}/${opened.body?.progress?.status}/at=${Boolean(opened.body?.progress?.opened_at)}/completedAt=${opened.body?.progress?.completed_at} completed=${completed.status}/${completed.body?.progress?.status}/at=${Boolean(completed.body?.progress?.completed_at)} arrears=${arrearsBefore}->${arrearsAfter}`);
  }

}

async function run() {
  let safetyAfter = null;
  try {
    await main();
  } catch (err) {
    fail('test harness', String(err.message));
  } finally {
    for (const [sql, params] of cleanup) {
      if (params.some((v) => v === null || v === undefined || v === '')) {
        console.error('cleanup skipped, missing id:', sql);
        continue;
      }
      try { await owner.query(sql, params); } catch (err) { console.error('cleanup failed:', sql, err.message); }
    }
    if (!ownerConnected) {
      console.error('owner database connection failed; cleanup verification skipped');
    } else {
      try {
        const left = (await owner.query(
          `SELECT
             (SELECT count(*)::int FROM meetings WHERE title LIKE $1) AS meetings,
             (SELECT count(*)::int FROM disputes WHERE reason LIKE $1) AS disputes,
             (SELECT count(*)::int FROM learning_items WHERE title LIKE $1) AS learning,
             (SELECT count(*)::int FROM persons WHERE full_name LIKE $1) AS persons`,
          [TAG + '%'],
        )).rows[0];
        const leftCount = Object.values(left).reduce((s, n) => s + Number(n), 0);
        (leftCount === 0 ? pass : fail)('Test data cleaned up', leftCount === 0 ? 'No test rows left behind' : `left behind ${JSON.stringify(left)}`);
      } catch (err) { fail('Test data cleaned up', String(err.message)); }
      try { safetyAfter = (await owner.query(SAFETY_QUERY)).rows[0]; } catch { /* reported below */ }
    }
    try { await owner.end(); } catch { /* already closed */ }
  }
  const width = Math.max(...results.map((r) => r.name.length), 10);
  console.log('\nWORKFLOW TESTS');
  console.log('='.repeat(100));
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${r.detail}`);
  const failed = results.filter((r) => !r.pass).length;
  console.log('='.repeat(100));
  console.log(`${results.length - failed} passed, ${failed} failed`);

  console.log('\nTEST DATA SAFETY (demo rows before -> after; audit log may only grow)');
  console.log('='.repeat(100));
  let unsafe = false;
  if (!safetyBefore || !safetyAfter) {
    console.log('FAIL  could not read the before/after snapshot');
    unsafe = true;
  } else {
    for (const key of Object.keys(safetyBefore)) {
      const b = Number(safetyBefore[key]);
      const a = Number(safetyAfter[key]);
      const ok = key === 'audit_rows' ? a >= b : a === b;
      if (!ok) unsafe = true;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${key.padEnd(width)}  ${b} -> ${a}`);
    }
  }
  console.log('='.repeat(100));
  // CI floor: a test may be added, but silently removing one must fail the run.
  const MIN_TESTS = Number(process.env.MIN_WORKFLOW_TESTS || 4);
  if (results.length < MIN_TESTS) {
    console.error(`expected at least ${MIN_TESTS} workflow tests, got ${results.length}`);
  }
  process.exit(failed || unsafe || results.length < MIN_TESTS ? 1 : 0);
}

run();
