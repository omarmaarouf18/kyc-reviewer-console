// Ids in tables are cut to one line. One pair of listeners serves every page:
// the pointer over an id shows it whole, a click copies it.

import { t } from '../i18n.js';
import '../labels.js';
import { toast } from './toast.js';

const tagOf = (event) => event.target?.closest?.('code.id-tag');

export function wireIdTags() {
  document.addEventListener('mouseover', (event) => {
    const tag = tagOf(event);
    if (tag) tag.title = t('label.copyHint', { id: tag.textContent });
  });
  // Captured first, so copying an id does not also open its row.
  document.addEventListener('click', async (event) => {
    const tag = tagOf(event);
    if (!tag) return;
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(tag.textContent);
      toast(t('label.copied'), 'ok');
    } catch { /* no clipboard: the id can still be selected */ }
  }, true);
}
