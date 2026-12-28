// The media viewer: pictures and PDF files open over the page, in the same
// tab. A picture zooms with the wheel, two fingers, a double click or the
// buttons, moves by dragging, and turns, since ID photos often lie sideways.

import { el, icon } from '../dom.js';
import { addTranslations, t } from '../i18n.js';

addTranslations('viewer', {
  ar: {
    close: 'إغلاق',
    zoomIn: 'تكبير',
    zoomOut: 'تصغير',
    rotate: 'لف الصورة',
    next: 'التالي',
    previous: 'السابق',
    count: '{index} من {count}',
    openFile: 'فتح الملف',
    noPreview: 'الملف ده مش بيتعرض هنا.',
  },
  en: {
    close: 'Close',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    rotate: 'Turn the picture',
    next: 'Next',
    previous: 'Previous',
    count: '{index} of {count}',
    openFile: 'Open the file',
    noPreview: 'This file cannot be shown here.',
  },
});

const MAX_ZOOM = 6;
const clamp = (value, limit) => Math.min(limit, Math.max(-limit, value));

// openViewer shows files, each { name, type, url } with a blob: URL, starting
// with the one at index. onClose runs once it is closed, however that happens.
export function openViewer(files, index = 0, onClose = () => {}) {
  const dlg = el('dialog', 'viewer');
  dlg.setAttribute('data-dynamic', 'true');
  const title = el('strong', 'viewer-title');
  title.setAttribute('aria-live', 'polite');
  const stage = el('div', 'viewer-stage');
  const zoomTools = [
    tool('zoomOut', 'minus', () => zoomBy(1 / 1.5)),
    tool('zoomIn', 'plus', () => zoomBy(1.5)),
    tool('rotate', 'rotate', () => { view.turn += 90; view.x = 0; view.y = 0; place(); }),
  ];
  const bar = el('div', 'viewer-bar');
  bar.append(title, ...zoomTools, tool('close', 'close', () => dlg.close()));
  dlg.append(bar, stage);
  if (files.length > 1) {
    dlg.append(tool('previous', 'chevron', () => step(-1), 'viewer-previous'), tool('next', 'chevron', () => step(1), 'viewer-next'));
  }

  let img = null;
  let view;

  function open() {
    const file = files[index];
    view = { zoom: 1, turn: 0, x: 0, y: 0 };
    stage.textContent = '';
    img = null;
    title.textContent = files.length > 1 ? `${file.name} (${t('viewer.count', { index: index + 1, count: files.length })})` : file.name;
    if (file.type.startsWith('image/')) {
      img = el('img');
      img.alt = file.name;
      img.draggable = false;
      img.src = file.url;
      stage.appendChild(img);
    } else {
      stage.appendChild(fileView(file));
    }
    for (const b of zoomTools) b.hidden = !img;
  }

  function step(by) {
    index = (index + by + files.length) % files.length;
    open();
  }

  // place moves the picture to where view says. A picture on its side is made
  // smaller first, so that all of it is on the screen.
  function place() {
    if (!img) return;
    const sideways = view.turn % 180 !== 0;
    const [width, height] = sideways ? [img.offsetHeight, img.offsetWidth] : [img.offsetWidth, img.offsetHeight];
    const fit = sideways && width && height ? Math.min(1, stage.clientWidth / width, stage.clientHeight / height) : 1;
    const scale = fit * view.zoom;
    view.x = clamp(view.x, Math.max(0, (width * scale - stage.clientWidth) / 2));
    view.y = clamp(view.y, Math.max(0, (height * scale - stage.clientHeight) / 2));
    img.style.transform = `translate(${view.x}px, ${view.y}px) scale(${scale}) rotate(${view.turn}deg)`;
    stage.classList.toggle('is-zoomed', view.zoom > 1);
  }

  function zoomBy(factor) {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * factor));
    view.x *= zoom / view.zoom;
    view.y *= zoom / view.zoom;
    view.zoom = zoom;
    place();
  }

  // One finger or the mouse moves the picture, two fingers zoom it.
  const fingers = new Map();
  let swipe = 0;
  const gap = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  stage.addEventListener('pointerdown', (e) => {
    if (!img) return;
    stage.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    swipe = 0;
  });
  stage.addEventListener('pointermove', (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const before = fingers.size === 2 ? gap() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before) {
      zoomBy(gap() / before);
    } else if (view.zoom > 1) {
      view.x += e.clientX - last.x;
      view.y += e.clientY - last.y;
      place();
    } else if (e.pointerType === 'touch') {
      swipe += e.clientX - last.x;
    }
  });
  const lift = (e) => {
    fingers.delete(e.pointerId);
    if (files.length > 1 && Math.abs(swipe) > 60) step(swipe > 0 === rightToLeft() ? 1 : -1);
    swipe = 0;
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', (e) => { swipe = 0; lift(e); });
  stage.addEventListener('wheel', (e) => {
    if (!img) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2);
  }, { passive: false });
  stage.addEventListener('dblclick', () => { if (img) zoomBy(view.zoom > 1 ? 1 / MAX_ZOOM : 2.5); });

  dlg.addEventListener('keydown', (e) => {
    const forward = rightToLeft() ? 'ArrowLeft' : 'ArrowRight';
    if (files.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === forward ? 1 : -1);
    else if (img && (e.key === '+' || e.key === '=')) zoomBy(1.5);
    else if (img && e.key === '-') zoomBy(1 / 1.5);
    else return;
    e.preventDefault();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    onClose();
  });

  open();
  document.body.appendChild(dlg);
  dlg.showModal();
  return dlg;
}

const rightToLeft = () => document.documentElement.dir === 'rtl';

function tool(name, iconName, onClick, className = '') {
  const b = el('button', `viewer-tool ${className}`.trim());
  b.type = 'button';
  b.title = t(`viewer.${name}`);
  b.setAttribute('aria-label', b.title);
  b.appendChild(icon(iconName));
  b.addEventListener('click', onClick);
  return b;
}

// fileView shows a PDF where the browser can, which phones cannot, and
// otherwise gives a link to it.
function fileView(file) {
  const pdf = file.type === 'application/pdf';
  if (pdf && navigator.pdfViewerEnabled) {
    const frame = el('iframe', 'viewer-frame');
    frame.title = file.name;
    frame.src = file.url;
    return frame;
  }
  const box = el('div', 'viewer-file');
  const link = el('a', 'viewer-link', t('viewer.openFile'));
  link.href = file.url;
  link.download = file.name;
  box.append(el('p', '', t('viewer.noPreview')), link);
  return box;
}
