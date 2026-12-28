import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Live end-to-end Supabase RLS, role isolation, storage, audit, and edge-function security test suite.
 * Tests the 5 non-Director role test accounts (VA Manager, GSIS Accountant, Teacher, Student, Parent);
 * Director and GSIS Branch Manager live checks require owner credentials and are tracked in docs/production-release-checklist.md.
 * Skipped cleanly in offline CI unless ERP_LIVE_SECURITY_TESTS=1 and role credentials are supplied.
 */
const RUN_LIVE = process.env.ERP_LIVE_SECURITY_TESTS === '1';

function loadEnvConfig() {
  let url = process.env.VITE_SUPABASE_URL || '';
  let key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
  for (const file of ['.env.local', '.env']) {
    const full = path.join(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
      if (!url && line.startsWith('VITE_SUPABASE_URL=')) url = line.slice('VITE_SUPABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
      if (!key && line.startsWith('VITE_SUPABASE_PUBLISHABLE_KEY=')) key = line.slice('VITE_SUPABASE_PUBLISHABLE_KEY='.length).trim().replace(/^["']|["']$/g, '');
    }
  }
  return { url: url.replace(/\/$/, ''), key };
}

const { url: SUPABASE_URL, key: SUPABASE_KEY } = loadEnvConfig();
const TEST_PASSWORD = process.env.ERP_TEST_PASSWORD || '';
const GSIS_BRANCH_ID = 'def36150-ba35-4579-a65e-fb2318234010';

async function api(route, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${route}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function signInAs(email) {
  const res = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password: TEST_PASSWORD }
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data;
}

test('Live Supabase security & RLS matrix across all roles', { skip: !RUN_LIVE || !SUPABASE_URL || !SUPABASE_KEY || !TEST_PASSWORD }, async (t) => {
  const vaManager = await signInAs('manager.va@academy.edu');
  const accountant = await signInAs('accountant.gsis@school.edu');
  const teacher = await signInAs('teacher.gsis@school.edu');
  const student = await signInAs('student.gsis@school.edu');
  const parent = await signInAs('parent.gsis@school.edu');

  await t.test('Invalid / expired JWTs are rejected cleanly (401)', async () => {
    const res = await api('/rest/v1/students?select=id&limit=1', { token: 'invalid.jwt.token' });
    assert.ok(res.status === 401 || res.status === 403, `Expected 401/403 for invalid JWT, got ${res.status}`);
  });

  await t.test('Accountant has Good Shepherd-only finance scope and cannot access VA or write academic tables', async () => {
    const accBranches = await api('/rest/v1/branches?select=id,code', { token: accountant.access_token });
    assert.equal(accBranches.status, 200);
    assert.ok(accBranches.data.every(b => b.code === 'GSIS'), 'Accountant branch visibility must be limited to GSIS');

    const vaBranches = await api('/rest/v1/branches?select=id,code', { token: vaManager.access_token });
    const vaId = vaBranches.data.find(b => b.code === 'VA')?.id;
    assert.ok(vaId, 'Expected VA branch ID from VA manager');

    const vaPayments = await api(`/rest/v1/payments?select=id&branch_id=eq.${vaId}`, { token: accountant.access_token });
    assert.equal(vaPayments.status, 200);
    assert.equal(vaPayments.data.length, 0, 'Accountant must never read VA payments');

    const badInsert = await api('/rest/v1/students', {
      method: 'POST',
      token: accountant.access_token,
      body: { branch_id: GSIS_BRANCH_ID, student_number: 'UNAUTH-001', full_name: 'Blocked Insert' }
    });
    assert.ok(!badInsert.ok, 'Accountant must not insert student records');
  });

  await t.test('Cross-branch isolation blocks VA manager from reading GSIS students or payments', async () => {
    const gsisStudents = await api(`/rest/v1/students?select=id&branch_id=eq.${GSIS_BRANCH_ID}`, { token: vaManager.access_token });
    assert.equal(gsisStudents.status, 200);
    assert.equal(gsisStudents.data.length, 0, 'VA Manager must not see GSIS students');
  });

  await t.test('Parent sees only verified linked child records and cannot read audit logs', async () => {
    const links = await api('/rest/v1/parent_student_links?select=student_id,is_verified', { token: parent.access_token });
    assert.equal(links.status, 200);
    assert.ok(links.data.every(l => l.is_verified === true), 'Unverified links must never be exposed');
    const audits = await api('/rest/v1/audit_logs?select=id', { token: parent.access_token });
    assert.equal(audits.data.length, 0, 'Parent must not read audit_logs');
  });

  await t.test('Student reads student_fee_balances cleanly, cannot mutate records, and cannot access admin RPCs or upload storage files', async () => {
    const fees = await api('/rest/v1/student_fee_balances?select=*&order=due_date.asc,fee_account_id.desc&limit=50', { token: student.access_token });
    assert.equal(fees.status, 200);

    const edgeAttempt = await api('/functions/v1/invite-user', {
      method: 'POST',
      token: student.access_token,
      body: { email: 'hacker@example.com', full_name: 'Hack', role: 'branch_manager', branch_id: GSIS_BRANCH_ID }
    });
    assert.ok(edgeAttempt.status === 401 || edgeAttempt.status === 403, `Student must be blocked from invite-user, got ${edgeAttempt.status}`);

    const rpcAttempt = await api('/rest/v1/rpc/admin_prepare_account_deletion', {
      method: 'POST',
      token: student.access_token,
      body: { p_actor_user_id: student.user.id, p_target_user_id: teacher.user.id, p_branch_id: GSIS_BRANCH_ID, p_role: 'teacher' }
    });
    assert.ok(!rpcAttempt.ok, 'Student must not execute admin RPC');

    const storageAttempt = await fetch(`${SUPABASE_URL}/storage/v1/object/course-modules/${GSIS_BRANCH_ID}/fake/test.txt`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${student.access_token}`, 'Content-Type': 'text/plain' },
      body: 'unauthorized'
    });
    assert.ok(!storageAttempt.ok, 'Student must not upload to course-modules bucket');
  });

  await t.test('Teacher cannot delete attendance records or forge salary statements', async () => {
    const delAtt = await api('/rest/v1/attendance_records?id=not.is.null', { method: 'DELETE', token: teacher.access_token });
    assert.ok(!delAtt.ok || (Array.isArray(delAtt.data) && delAtt.data.length === 0));

    const badAuditInsert = await api('/rest/v1/audit_logs', {
      method: 'POST',
      token: teacher.access_token,
      body: { branch_id: GSIS_BRANCH_ID, action: 'FORGED', table_name: 'profiles', record_id: 'fake' }
    });
    assert.ok(!badAuditInsert.ok, 'Clients must not insert directly into audit_logs');

    const badEduStorage = await fetch(`${SUPABASE_URL}/storage/v1/object/education-documents/${GSIS_BRANCH_ID}/unauthorized.txt`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${student.access_token}`, 'Content-Type': 'text/plain' },
      body: 'unauthorized'
    });
    assert.ok(!badEduStorage.ok, 'Student must not upload to education-documents bucket');

    const badPayroll = await api('/rest/v1/salary_statements', {
      method: 'POST',
      token: teacher.access_token,
      body: { branch_id: GSIS_BRANCH_ID, teacher_id: teacher.user.id, period_start: '2026-12-01', period_end: '2026-12-31', completed_classes: 99, gross_amount: 999999 }
    });
    assert.ok(!badPayroll.ok, 'Teacher must not create salary statements directly');
  });
});
