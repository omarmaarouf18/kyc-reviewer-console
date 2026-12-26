// Uploaded documents and photos. They open by themselves, small, wherever they
// belong; a click shows one whole in the viewer, over the page.
//
// The browser gets them through the console with the reviewer's token, so they
// become blob: URLs here. Those of a page are freed when it is left.

import { api, isUnauthorized } from './api.js';
import { el } from './dom.js';
import { addTranslations, t } from './i18n.js';
import { openViewer } from './ui/viewer.js';

addTranslations('docs', {
  ar: {
    id_front: 'وش البطاقة',
    id_back: 'ضهر البطاقة',
    selfie: 'الصورة الشخصية',
    business_proof: 'إثبات النشاط',
    photo: 'الصورة',
    loading: 'جارٍ التحميل…',
    failed: 'ما اتحملش',
    open: 'فتح الملف',
    enlarge: 'فتح {name} بالحجم الكامل',
  },
  en: {
    id_front: 'ID front',
    id_back: 'ID back',
    selfie: 'Selfie',
    business_proof: 'Business proof',
    photo: 'Photo',
    loading: 'Loading…',
    failed: 'Could not be loaded',
    open: 'Open the file',
    enlarge: 'Open {name} in full size',
  },
});

const IMAGES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
let shown = []; // the blob: URLs on the page

export function freeDocuments() {
  for (const url of shown) URL.revokeObjectURL(url);
  shown = [];
}

// documentSlots lists the documents of an answer as [name, path].
export function documentSlots(answer) {
  return [
    ['id_front', answer.id_front_url],
    ['id_back', answer.id_back_url],
    ['selfie', answer.selfie_url],
    ['business_proof', answer.business_proof_url],
  ].filter(([, url]) => url).map(([name, url]) => [name, viewPath(url)]);
}

// viewPath is the console's own address of a signed link.
function viewPath(signedUrl) {
  const token = new URL(signedUrl, location.href).searchParams.get('token');
  return `/api/documents/view?token=${encodeURIComponent(token)}`;
}

// documentTiles shows [name, path] files side by side, each loading by itself.
export function documentTiles(files) {
  const box = el('div', 'doc-tiles');
  const group = []; // in their order on the page, a gap while one loads
  files.forEach(([name, path], i) => box.appendChild(tile(t(`docs.${name}`), path, group, i)));
  return box;
}

function tile(name, path, group, i) {
  const figure = el('figure', 'doc-tile');
  const frame = el('div', 'doc-frame muted small', t('docs.loading'));
  figure.append(frame, el('figcaption', '', name));
  fillFrame(frame, name, path, group, i);
  return figure;
}

async function fillFrame(frame, name, path, group, i) {
  let blob;
  try {
    const res = await api(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    blob = await res.blob();
  } catch (e) {
    if (!isUnauthorized(e)) frame.textContent = t('docs.failed');
    return;
  }
  const url = safeBlobUrl(blob);
  shown.push(url);
  const open = el('button', 'doc-open');
  open.type = 'button';
  open.title = t('docs.enlarge', { name });
  group[i] = { name, type: blob.type, url };
  open.addEventListener('click', () => {
    const files = group.filter(Boolean);
    openViewer(files, files.indexOf(group[i]));
  });
  if (IMAGES.includes(blob.type)) {
    const img = el('img');
    img.alt = name;
    img.src = url;
    open.appendChild(img);
  } else {
    open.textContent = t('docs.open');
  }
  frame.textContent = '';
  frame.appendChild(open);
}

export function safeBlobUrl(blob) {
  // Documents and attachments are opened from blob: URLs, which inherit this
  // origin. Only render types that cannot run script; anything else is
  // handed to the browser as a download.
  const type = [...IMAGES, 'application/pdf'].includes(blob.type) ? blob.type : 'application/octet-stream';
  return URL.createObjectURL(new Blob([blob], { type }));
}
