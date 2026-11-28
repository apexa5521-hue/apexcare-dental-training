'use strict';
// Team page: create accounts directly, remove or delete accounts, restore removed members.
// Rows in #teamList carry data-user-id and data-role (set by live.js).
(() => {
  const T = {
    method: ['طريقة إنشاء الحساب', 'How to add this person'],
    create: ['إنشاء الحساب الآن بكلمة مرور مؤقتة', 'Create the account now with a temporary password'],
    invite: ['إرسال دعوة بالبريد', 'Send an email invitation'],
    createBtn: ['إنشاء الحساب', 'Create account'],
    inviteBtn: ['إرسال الدعوة', 'Send invitation'],
    createdTitle: ['تم إنشاء الحساب', 'Account created'],
    createdNote: ['أعطِ هذه البيانات للموظفة بنفسك. كلمة المرور المؤقتة تظهر هنا مرة واحدة فقط، وعند أول دخول ستطلب المنصة كلمة مرور جديدة.', 'Give these details to the person directly. The temporary password is shown only once here; at first sign-in the platform asks for a new password.'],
    email: ['البريد', 'Email'], temp: ['كلمة المرور المؤقتة', 'Temporary password'], copy: ['نسخ', 'Copy'], copied: ['تم النسخ', 'Copied'], done: ['تم', 'Done'],
    remove: ['إزالة', 'Remove'],
    removeTitle: ['إزالة الحساب', 'Remove account'],
    removeKeep: ['إيقاف الحساب مع الاحتفاظ بسجل التدريب', 'Stop access and keep the training record'],
    removeKeepHelp: ['يُمنع الدخول فورًا. تبقى نتائج الاختبارات والدروس والبطاقات محفوظة، ويمكن إرجاع الحساب لاحقًا.', 'Sign-in stops immediately. Assessment results, lessons and cards stay on record, and the account can be restored later.'],
    removeDelete: ['حذف الحساب نهائيًا', 'Delete the account permanently'],
    removeDeleteHelp: ['متاح فقط لحساب بلا أي سجل تدريب، مثل حساب أُنشئ بالخطأ. لا يمكن التراجع.', 'Only for an account with no training record at all, such as one created by mistake. Cannot be undone.'],
    confirm: ['تأكيد', 'Confirm'], cancel: ['إلغاء', 'Cancel'],
    removedTitle: ['حسابات موقوفة', 'Removed accounts'],
    removedHelp: ['لا تستطيع الدخول، وسجل تدريبها محفوظ.', 'They cannot sign in; their training record is kept.'],
    restore: ['إرجاع', 'Restore'],
    you: ['أنت', 'You'],
    errors: {
      HAS_TRAINING_RECORDS: ['هذا الحساب له سجل تدريب، فلا يُحذف نهائيًا. استخدم «إيقاف الحساب» بدلًا من ذلك.', 'This account has a training record, so it cannot be deleted. Use "Stop access" instead.'],
      LAST_ADMIN: ['لا يمكن إزالة آخر مسؤول في المركز.', 'The last administrator of the center cannot be removed.'],
      CANNOT_REMOVE_SELF: ['لا يمكنك إزالة حسابك.', 'You cannot remove your own account.'],
      EMAIL_ALREADY_REGISTERED: ['هذا البريد مسجل مسبقًا. إن كان الحساب موقوفًا فأرجعه من «حسابات موقوفة».', 'This email already has an account. If it was removed, restore it under "Removed accounts".'],
      ACCOUNTS_NOT_CONFIGURED: ['إنشاء الحسابات غير مفعّل: مفتاح Supabase السري غير مضاف في إعدادات Render.', 'Account creation is not set up: the Supabase secret key is missing in the Render settings.'],
      INVALID_ACCOUNT: ['تحقق من البريد والاسم (حرفان على الأقل).', 'Check the email and the name (at least 2 characters).'],
      MEMBER_OF_OTHER_CENTERS: ['الحساب عضو في مركز آخر، فلا يُحذف نهائيًا.', 'The account belongs to another center, so it cannot be deleted.']
    }
  };
  const lang = () => document.getElementById('language')?.value === 'ar' ? 0 : 1;
  const t = k => T[k][lang()];
  const errText = e => { const code = String(e.message || '').split(/[ (·]/)[0]; return T.errors[code]?.[lang()] || e.message; };
  const mk = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };

  if (!document.getElementById('nseTeamAccountsStyle')) {
    const s = document.createElement('style'); s.id = 'nseTeamAccountsStyle';
    s.textContent = `
.nse-method{display:grid;gap:8px;margin:0 0 12px;border:0;padding:0}
.nse-method legend{font-weight:600;margin-bottom:6px}
.nse-method label{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid var(--nse-line);border-radius:12px;cursor:pointer;line-height:1.5}
.nse-method label:has(input:checked){border-color:var(--nse-green);background:color-mix(in srgb,var(--nse-green) 8%,transparent)}
.nse-method input{margin-top:4px;accent-color:var(--nse-green)}
.nse-secret{display:grid;gap:12px;margin:16px 0}
.nse-secret .line{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid var(--nse-line);border-radius:12px;background:var(--nse-bg)}
.nse-secret code{font:600 17px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.5px;direction:ltr;unicode-bidi:isolate;word-break:break-all}
.nse-remove-btn{color:#b42318;border-color:color-mix(in srgb,#b42318 35%,var(--nse-line))}
:root[data-theme="dark"] .nse-remove-btn{color:#ffb4a8}
.nse-choice{display:grid;gap:10px;margin:14px 0}
.nse-choice label{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;padding:12px;border:1px solid var(--nse-line);border-radius:12px;cursor:pointer}
.nse-choice label:has(input:checked){border-color:var(--nse-green)}
.nse-choice input{grid-row:1/3;margin-top:4px}
.nse-choice small{color:var(--nse-muted);line-height:1.5}
.nse-removed{margin-top:20px}
.nse-removed .row{opacity:.85}
.nse-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}`;
    document.head.append(s);
  }

  function modal(build) {
    const m = document.getElementById('modal'), b = document.getElementById('modalBody');
    b.replaceChildren(); build(b, () => m.close()); if (!m.open) m.showModal();
  }

  // Invite area: a choice between creating the account now and sending an email invitation.
  function setupForm({ post, reload, showError }) {
    const form = document.getElementById('inviteForm'); if (!form) return;
    let box = document.getElementById('inviteMethod');
    if (!box) {
      box = mk('fieldset', null, 'nse-method'); box.id = 'inviteMethod';
      form.prepend(box);
      form.addEventListener('submit', async e => {
        if (box.querySelector('input:checked')?.value !== 'create') return; // the invitation handler in live.js runs
        e.preventDefault(); e.stopImmediatePropagation();
        const btn = form.querySelector('button.btn'); btn.disabled = true;
        try {
          const r = await post('/api/team/create-account', {
            email: document.getElementById('inviteEmail').value, displayName: document.getElementById('inviteName').value,
            role: document.getElementById('inviteRole').value, department: document.getElementById('inviteDepartment')?.value,
            specialtyId: document.getElementById('inviteSpecialty').value
          });
          form.reset(); paint();
          modal((b, close) => {
            b.append(mk('h2', t('createdTitle')), mk('p', t('createdNote'), 'muted'));
            const wrap = mk('div', null, 'nse-secret');
            for (const [label, value] of [[t('email'), r.email], [t('temp'), r.temporaryPassword]]) {
              const line = mk('div', null, 'line'), left = mk('div'); left.append(mk('div', label, 'small'), mk('code', value));
              const c = mk('button', t('copy'), 'btn sub'); c.type = 'button';
              c.onclick = async () => { try { await navigator.clipboard.writeText(value); c.textContent = t('copied'); } catch { } };
              line.append(left, c); wrap.append(line);
            }
            const ok = mk('button', t('done'), 'btn'); ok.type = 'button'; ok.onclick = close;
            b.append(wrap, ok);
          });
          await reload();
        } catch (ex) { showError(Error(errText(ex))); }
        finally { btn.disabled = false; }
      }, true);
    }
    const paint = () => {
      const current = box.querySelector('input:checked')?.value || 'create';
      box.replaceChildren(mk('legend', t('method')));
      for (const v of ['create', 'invite']) {
        const l = mk('label'), r = mk('input'); r.type = 'radio'; r.name = 'inviteMethodChoice'; r.value = v; r.checked = v === current;
        r.onchange = () => { form.querySelector('button.btn').textContent = t(v === 'create' ? 'createBtn' : 'inviteBtn'); };
        l.append(r, mk('span', t(v))); box.append(l);
      }
      form.querySelector('button.btn').textContent = t(current === 'create' ? 'createBtn' : 'inviteBtn');
    };
    paint();
  }

  // Member rows: a remove button; below the list, removed members with restore.
  function decorate({ data, post, reload, showError }) {
    const list = document.getElementById('teamList'); if (!list) return;
    list.querySelectorAll('.row[data-user-id]').forEach(row => {
      if (row.querySelector('.nse-remove-btn')) return;
      if (row.dataset.userId === data.me) { row.querySelector('.pill')?.after(mk('span', t('you'), 'small')); return; }
      const btn = mk('button', t('remove'), 'btn sub nse-remove-btn'); btn.type = 'button';
      btn.onclick = () => modal((b, close) => {
        const name = row.querySelector('strong')?.textContent || '';
        b.append(mk('h2', t('removeTitle') + ' · ' + name));
        const choice = mk('div', null, 'nse-choice');
        for (const [v, k, h] of [['deactivate', 'removeKeep', 'removeKeepHelp'], ['delete', 'removeDelete', 'removeDeleteHelp']]) {
          const l = mk('label'), r = mk('input'); r.type = 'radio'; r.name = 'removeMode'; r.value = v; r.checked = v === 'deactivate';
          l.append(r, mk('strong', t(k)), mk('small', t(h))); choice.append(l);
        }
        const msg = mk('p', '', 'error'); msg.setAttribute('aria-live', 'polite');
        const go = mk('button', t('confirm'), 'btn'), no = mk('button', t('cancel'), 'btn sub'); go.type = no.type = 'button';
        no.onclick = close;
        go.onclick = async () => {
          go.disabled = true; msg.textContent = '';
          try { await post('/api/team/remove', { userId: row.dataset.userId, mode: choice.querySelector('input:checked').value }); close(); await reload(); }
          catch (ex) { msg.textContent = errText(ex); }
          finally { go.disabled = false; }
        };
        const actions = mk('div', null, 'nse-actions'); actions.append(go, no);
        b.append(choice, msg, actions);
      });
      row.append(btn);
    });
    document.getElementById('nseRemovedMembers')?.remove();
    if (!data.removed?.length) return;
    const box = mk('section', null, 'nse-removed'); box.id = 'nseRemovedMembers';
    box.append(mk('h3', t('removedTitle')), mk('p', t('removedHelp'), 'small'));
    for (const x of data.removed) {
      const row = mk('div', null, 'row'), copy = mk('div');
      copy.append(mk('strong', x.display_name), mk('p', x.role + ' · ' + new Date(x.deactivated_at).toLocaleDateString(), 'small'));
      const b = mk('button', t('restore'), 'btn sub'); b.type = 'button';
      b.onclick = async () => { b.disabled = true; try { await post('/api/team/restore', { userId: x.user_id }); await reload(); } catch (ex) { showError(Error(errText(ex))); b.disabled = false; } };
      row.append(copy, b); box.append(row);
    }
    list.after(box);
  }

  window.nseTeamAccounts = { setupForm, decorate, errText };
})();
