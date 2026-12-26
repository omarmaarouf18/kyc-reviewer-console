// User KYC documents dialog (admin access with mandatory audit reason) —
// shared by the Accounts page and the ticket chat. The user-documents POST
// carries the reason in the JSON body per the ADMIN API contract; the console
// proxy keeps using the transitional GET with query parameters.

import { api, isUnauthorized, readError } from '../core/api.js';
import { badge, el, show, hide, verificationBadgeClass } from '../core/dom.js';
import { addTranslations, t } from '../core/i18n.js';
import { verificationLabel } from '../core/labels.js';
import state from '../core/state.js';
import { openDialog, closeDialog } from '../core/ui/dialog.js';
import { openDocument } from './kyc.js';

addTranslations('kycdocs', {
  ar: {
    title: 'مستندات التوثيق',
    target: '{name} (معرف {id})',
    info: 'فتح مستندات الهوية محتاج سبب، والسبب بيتسجل باسمك.',
    reason: 'السبب',
    placeholder: 'مثلاً: التأكد من الهوية في شكوى',
    required: 'السبب مطلوب عشان تفتح المستندات.',
    tooLong: 'السبب أطول من 1000 حرف.',
    fetch: 'فتح المستندات',
    refresh: 'تجديد الروابط',
    empty: 'مفيش مستندات للحساب ده.',
    failed: 'المستندات ما اتحملتش',
    kyc: 'توثيق صاحب النشاط',
    kye: 'توثيق المندوب',
    idFront: 'وش البطاقة',
    idBack: 'ضهر البطاقة',
    selfie: 'الصورة الشخصية',
    business: 'إثبات النشاط',
  },
  en: {
    title: 'Identity documents',
    target: '{name} (ID {id})',
    info: 'Opening identity documents needs a reason, which is recorded under your name.',
    reason: 'Reason',
    placeholder: 'For example: checking the identity for a complaint',
    required: 'A reason is required to open the documents.',
    tooLong: 'The reason is longer than 1000 characters.',
    fetch: 'Open documents',
    refresh: 'Renew links',
    empty: 'This account has no documents.',
    failed: 'The documents could not be loaded',
    kyc: 'Business verification',
    kye: 'Courier verification',
    idFront: 'ID front',
    idBack: 'ID back',
    selfie: 'Selfie',
    business: 'Business proof',
  },
});

export function openUserDocsDialog(user) {
  state.currentUserDocsTarget = user;
  state.lastUserDocsReason = '';
  const dlg = document.getElementById('user-docs-dialog');
  const targetP = document.getElementById('user-docs-target');
  targetP.textContent = t('kycdocs.target', { name: user.username || user.email || user.id, id: user.id });

  document.getElementById('user-docs-reason').value = '';
  hide(document.getElementById('user-docs-reason-error'));
  hide(document.getElementById('user-docs-error'));
  show(document.getElementById('user-docs-reason-form'));
  hide(document.getElementById('user-docs-results'));
  document.getElementById('user-docs-links').textContent = '';

  dlg.showModal();
}

export async function retrieveUserDocs(user, reason) {
  const reasonError = document.getElementById('user-docs-reason-error');
  const resultsError = document.getElementById('user-docs-error');
  hide(reasonError);
  hide(resultsError);

  const cleanReason = (reason || '').trim();
  if (!cleanReason) {
    reasonError.textContent = t('kycdocs.required');
    show(reasonError);
    return;
  }
  if (cleanReason.length > 1000) {
    reasonError.textContent = t('kycdocs.tooLong');
    show(reasonError);
    return;
  }

  const fetchBtn = document.getElementById('user-docs-fetch-btn');
  const refreshBtn = document.getElementById('user-docs-refresh-btn');
  fetchBtn.disabled = true;
  refreshBtn.disabled = true;

  try {
    const res = await api(`/api/documents/user?user_id=${encodeURIComponent(user.id)}&reason=${encodeURIComponent(cleanReason)}`);
    if (!res.ok) {
      const msg = await readError(res, t('kycdocs.failed'));
      reasonError.textContent = msg;
      show(reasonError);
      resultsError.textContent = msg;
      show(resultsError);
      return;
    }

    state.lastUserDocsReason = cleanReason;
    const data = await res.json();

    hide(document.getElementById('user-docs-reason-form'));
    show(document.getElementById('user-docs-results'));

    const statusBar = document.getElementById('user-docs-status-bar');
    statusBar.textContent = '';
    for (const [i, [label, status]] of [[t('kycdocs.kyc'), data.kyc_status], [t('kycdocs.kye'), data.kye_status]].entries()) {
      if (i > 0) statusBar.appendChild(document.createTextNode(' | '));
      statusBar.appendChild(el('strong', '', `${label}:`));
      statusBar.appendChild(document.createTextNode(' '));
      statusBar.appendChild(badge(verificationBadgeClass(status), verificationLabel(status)));
    }

    const linksContainer = document.getElementById('user-docs-links');
    linksContainer.textContent = '';

    const slots = [
      [t('kycdocs.idFront'), data.id_front_url],
      [t('kycdocs.idBack'), data.id_back_url],
      [t('kycdocs.selfie'), data.selfie_url],
      [t('kycdocs.business'), data.business_proof_url],
    ].filter(([, url]) => url);

    const emptyP = document.getElementById('user-docs-empty');
    if (slots.length === 0) {
      show(emptyP);
    } else {
      hide(emptyP);
      for (const [name, url] of slots) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-sm';
        btn.textContent = name;
        btn.style.margin = '0.35rem';
        btn.addEventListener('click', () => openDocument(url));
        linksContainer.appendChild(btn);
      }
    }

    if (data.document_errors && data.document_errors.length > 0) {
      resultsError.textContent = data.document_errors.join(', ');
      show(resultsError);
    }
  } catch (err) {
    if (isUnauthorized(err)) return;
    reasonError.textContent = `${t('kycdocs.failed')}: ${err.message}`;
    show(reasonError);
  } finally {
    fetchBtn.disabled = false;
    refreshBtn.disabled = false;
  }
}

export function wire() {
  const fetchBtn = document.getElementById('user-docs-fetch-btn');
  if (fetchBtn) {
    fetchBtn.addEventListener('click', () => {
      const reason = document.getElementById('user-docs-reason').value;
      if (state.currentUserDocsTarget) {
        retrieveUserDocs(state.currentUserDocsTarget, reason);
      }
    });
  }

  const refreshBtn = document.getElementById('user-docs-refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      if (state.currentUserDocsTarget) {
        retrieveUserDocs(state.currentUserDocsTarget, state.lastUserDocsReason);
      }
    });
  }

  for (const id of ['user-docs-reason-cancel', 'user-docs-close']) {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', () => closeDialog('user-docs-dialog'));
  }
}
