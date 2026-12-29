import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const migrationFiles = fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort();
const allSql = migrationFiles.map(f => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).join('\n');

test('SQL migrations are chronologically ordered with unique timestamp prefixes', () => {
  assert.ok(migrationFiles.length >= 15, `Expected at least 15 migrations, found ${migrationFiles.length}`);
  const timestamps = migrationFiles.map(f => f.split('_')[0]);
  for (let i = 1; i < timestamps.length; i++) {
    assert.ok(timestamps[i] > timestamps[i - 1], `Migration order invalid: ${migrationFiles[i - 1]} before ${migrationFiles[i]}`);
  }
});

test('Every public table enables PostgreSQL Row Level Security', () => {
  const tableMatches = [...new Set([...allSql.matchAll(/create table(?:\s+if not exists)?\s+public\.([a-z_]+)/gi)].map(m => m[1].toLowerCase()))];
  assert.ok(tableMatches.length >= 20, `Expected core schema tables to be detected, got ${tableMatches.length}`);

  const rlsEnabled = new Set(
    [...allSql.matchAll(/alter table public\.([a-z_]+)\s+enable row level security/gi)].map(m => m[1].toLowerCase())
  );
  const loopMatch = allSql.match(/foreach\s+t\s+in\s+array\s+array\[([\s\S]*?)\]\s+loop[\s\S]*?enable row level security/i);
  if (loopMatch) {
    for (const item of loopMatch[1].matchAll(/'([a-z_]+)'/gi)) {
      rlsEnabled.add(item[1].toLowerCase());
    }
  }

  for (const table of tableMatches) {
    assert.ok(rlsEnabled.has(table), `Table public.${table} is missing ENABLE ROW LEVEL SECURITY`);
  }
});

test('Immutable ledger & timetable exclusion constraints are defined in migrations', () => {
  assert.match(allSql, /timetable_teacher_no_overlap/i);
  assert.match(allSql, /timetable_class_no_overlap/i);
  assert.match(allSql, /timetable_classroom_no_overlap/i);
  assert.match(allSql, /create or replace function public\.reverse_payment/i);
  assert.match(allSql, /create or replace function public\.generate_teacher_salary_statement/i);
  assert.match(allSql, /create or replace function public\.apply_fee_structure_to_students/i);
  assert.match(allSql, /create or replace function public\.review_attendance_correction/i);
});

test('Role & parent security restrictions exist in SQL RLS policies', () => {
  assert.match(allSql, /code\s*=\s*'GSIS'/i, 'Accountant GSIS-only policy missing');
  assert.match(allSql, /is_verified/i, 'Parent verified-link check missing');
  assert.match(allSql, /teacher_class_assignments/i, 'Teacher class assignment check missing');
  assert.match(allSql, /guard_course_module_immutable_fields/i, 'Course module immutable ownership trigger missing');
});

test('Storage bucket course-modules restricts MIME types and enforces replacement ownership', () => {
  assert.doesNotMatch(allSql, /allowed_mime_types\s*=\s*array\[[^\]]*application\/octet-stream/i);
  assert.match(allSql, /teachers and managers replace course module files/i);
});

test('Transactional account management RPCs are restricted strictly to service_role', () => {
  const rpcs = [
    'admin_create_invited_profile',
    'admin_transfer_or_update_account',
    'admin_prepare_account_deletion'
  ];
  for (const fn of rpcs) {
    assert.match(allSql, new RegExp(`create or replace function public\\.${fn}`, 'i'), `Missing RPC ${fn}`);
    assert.match(allSql, new RegExp(`revoke all on function public\\.${fn}[^;]+from public,\\s*anon,\\s*authenticated`, 'i'), `Public/anon/authenticated execute not revoked on ${fn}`);
    assert.match(allSql, new RegExp(`grant execute on function public\\.${fn}[^;]+to service_role`, 'i'), `service_role execute missing on ${fn}`);
  }
  assert.match(allSql, /TRANSFER_CONFLICT:/);
  assert.match(allSql, /RETENTION_CONFLICT:/);
});

test('Edge functions use transactional RPCs and never swallow audit log failures', () => {
  const inviteFn = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'invite-user', 'index.ts'), 'utf8');
  const manageFn = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'manage-user', 'index.ts'), 'utf8');

  assert.match(inviteFn, /rpc\("admin_create_invited_profile"/);
  assert.match(manageFn, /rpc\("admin_transfer_or_update_account"/);
  assert.match(manageFn, /rpc\("admin_prepare_account_deletion"/);
  assert.doesNotMatch(inviteFn, /ignore audit error/i);
  assert.doesNotMatch(manageFn, /ignore audit error/i);
});

test('vercel.json Content Security Policy pins HTTPS/WSS Supabase origins and matches configured VITE_SUPABASE_URL if present', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const headerBlock = vercelCfg.headers.find(h => h.source === '/(.*)');
  assert.ok(headerBlock, 'Missing global headers in vercel.json');
  const cspHeader = headerBlock.headers.find(h => h.key === 'Content-Security-Policy');
  assert.ok(cspHeader, 'Missing Content-Security-Policy header in vercel.json');

  assert.doesNotMatch(cspHeader.value, /connect-src[^;]*\bhttps:\s/i, 'CSP connect-src must not allow arbitrary https: hosts');
  assert.doesNotMatch(cspHeader.value, /connect-src[^;]*\bwss:\s/i, 'CSP connect-src must not allow arbitrary wss: hosts');

  let configuredUrl = process.env.VITE_SUPABASE_URL || '';
  if (!configuredUrl) {
    for (const envName of ['.env.local', '.env']) {
      const envPath = path.join(ROOT, envName);
      if (!fs.existsSync(envPath)) continue;
      const line = fs.readFileSync(envPath, 'utf8').split(/\r?\n/).find(l => l.startsWith('VITE_SUPABASE_URL='));
      if (line) {
        configuredUrl = line.slice('VITE_SUPABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
        break;
      }
    }
  }
  if (configuredUrl) {
    const host = new URL(configuredUrl).origin;
    assert.ok(cspHeader.value.includes(host), `vercel.json CSP must include configured Supabase host ${host}`);
  }
});


test('Student and parent RLS access requires an active branch membership', () => {
  const migration = fs.readFileSync(path.join(MIGRATIONS_DIR, '20261229130000_revoke_inactive_family_access.sql'), 'utf8');
  assert.match(migration, /m\.role = 'student'[\s\S]*m\.is_active/i);
  assert.match(migration, /m\.role = 'parent'[\s\S]*m\.is_active/i);
  assert.match(migration, /or private\.is_linked_student\(student_id\)/i);
  assert.match(migration, /drop policy if exists "family and branch managers view parent links"/i);
});
