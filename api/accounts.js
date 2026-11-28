'use strict';
// Account lifecycle for center administrators.
//  POST /api/team/create-account  creates a sign-in directly (no email needed) with a one-time
//                                 temporary password; the person must choose their own at first sign-in.
//  POST /api/team/remove          removes a member from the center: sign-in is blocked at once,
//                                 training and assessment records stay. mode 'delete' erases the
//                                 account only when it has no training records at all.
//  POST /api/team/restore         gives a removed member access again.
//  POST /api/account/password-changed  clears the first-sign-in flag after the person sets a password.
const { randomInt } = require('node:crypto');
const fail = (message, status = 400) => { throw Object.assign(Error(message), { status }); };

// Supabase admin client; replaceable in tests.
let adminFactory = () => {
  if (!process.env.SUPABASE_SECRET_KEY) fail('ACCOUNTS_NOT_CONFIGURED', 503);
  const { createClient } = require('@supabase/supabase-js');
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
};

// 16 characters from an alphabet without look-alikes (no 0/O, 1/l/I), grouped for reading aloud.
function temporaryPassword() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let s = ''; for (let i = 0; i < 16; i++) s += A[randomInt(A.length)];
  return s.match(/.{4}/g).join('-');
}

// Tables that hold a person's training history. An account with rows here is never erased.
const HISTORY = ['attempts', 'module_progress', 'certificates', 'skill_observations', 'study_sessions', 'tray_rounds', 'daily_drills', 'learning_plans'];

async function historyCount(c, userId) {
  let total = 0;
  for (const t of HISTORY) {
    const exists = (await c.query('select to_regclass($1) as t', ['qib.' + t])).rows[0].t;
    if (!exists) continue;
    total += (await c.query(`select count(*)::int as n from qib.${t} where user_id=$1`, [userId])).rows[0].n;
  }
  return total;
}

async function handle({ req, url, body, c, userId, centerId, role, deny, mustUUID, enroll }) {
  const route = url.pathname;
  if (req.method !== 'POST' || !['/api/team/create-account', '/api/team/remove', '/api/team/restore'].includes(route)) return { handled: false };
  if (role.role !== 'admin') deny();

  if (route === '/api/team/create-account') {
    const email = String(body.email || '').trim().toLowerCase(), displayName = String(body.displayName || '').trim(), targetRole = body.role || 'nurse';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || displayName.length < 2 || displayName.length > 100 || !['nurse', 'supervisor', 'admin'].includes(targetRole)) fail('INVALID_ACCOUNT');
    const admin = adminFactory(), password = temporaryPassword();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: displayName }, app_metadata: { must_change_password: true } });
    if (created.error || !created.data?.user?.id) fail(/already|exists|registered/i.test(created.error?.message || '') ? 'EMAIL_ALREADY_REGISTERED' : 'ACCOUNT_CREATION_FAILED', 409);
    const uid = created.data.user.id;
    try { await enroll(c, { uid, targetRole, displayName, body }); }
    catch (e) { await admin.auth.admin.deleteUser(uid).catch(() => {}); throw e; }
    return { handled: true, data: { created: true, userId: uid, email, temporaryPassword: password, mustChangePassword: true } };
  }

  const target = mustUUID(body.userId);
  if (target === userId) fail('CANNOT_REMOVE_SELF');
  const m = (await c.query('select role,deactivated_at from qib.memberships where user_id=$1 and center_id=$2', [target, centerId])).rows[0];
  if (!m) deny();

  if (route === '/api/team/restore') {
    if (!m.deactivated_at) return { handled: true, data: { restored: false, alreadyActive: true } };
    await c.query('update qib.memberships set deactivated_at=null,deactivated_by=null where user_id=$1 and center_id=$2', [target, centerId]);
    const admin = adminFactory(); const r = await admin.auth.admin.updateUserById(target, { ban_duration: 'none' });
    if (r.error) fail('ACCOUNT_UPDATE_FAILED', 409);
    return { handled: true, data: { restored: true } };
  }

  // remove
  if (m.role === 'admin' && !m.deactivated_at) {
    const admins = (await c.query("select count(*)::int as n from qib.memberships where center_id=$1 and role='admin' and deactivated_at is null", [centerId])).rows[0].n;
    if (admins <= 1) fail('LAST_ADMIN');
  }
  const mode = body.mode === 'delete' ? 'delete' : 'deactivate';
  const records = await historyCount(c, target);
  const otherCenters = (await c.query('select count(*)::int as n from qib.memberships where user_id=$1 and center_id<>$2 and deactivated_at is null', [target, centerId])).rows[0].n;
  const admin = adminFactory();

  if (mode === 'delete') {
    if (records > 0) fail('HAS_TRAINING_RECORDS', 409);
    if (otherCenters > 0) fail('MEMBER_OF_OTHER_CENTERS', 409);
    await c.query('delete from qib.assignments where user_id=$1', [target]);
    await c.query('delete from qib.notifications where user_id=$1', [target]);
    await c.query('delete from qib.memberships where user_id=$1', [target]);
    await c.query('delete from auth.sessions where user_id=$1', [target]);
    const r = await admin.auth.admin.deleteUser(target);
    if (r.error) fail('ACCOUNT_DELETE_FAILED', 409);
    return { handled: true, data: { removed: true, deleted: true, records: 0 } };
  }

  await c.query('update qib.memberships set deactivated_at=now(),deactivated_by=$3 where user_id=$1 and center_id=$2', [target, centerId, userId]);
  if (!otherCenters) {
    // Block sign-in everywhere and end open sessions, so access stops now rather than at token expiry.
    const r = await admin.auth.admin.updateUserById(target, { ban_duration: '876000h' });
    if (r.error) fail('ACCOUNT_UPDATE_FAILED', 409);
    await c.query('delete from auth.sessions where user_id=$1', [target]);
  }
  return { handled: true, data: { removed: true, deleted: false, records, signInBlocked: !otherCenters } };
}

// Called without a center: the signed-in person finished setting their own password.
async function passwordChanged(userId) {
  const admin = adminFactory();
  const r = await admin.auth.admin.updateUserById(userId, { app_metadata: { must_change_password: false } });
  if (r.error) fail('ACCOUNT_UPDATE_FAILED', 409);
  return { ok: true };
}

module.exports = { handle, passwordChanged, temporaryPassword, setAdminFactory: f => { adminFactory = f; } };
