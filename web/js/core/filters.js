// filterFromLink opens a list page with the filter of its link, such as
// #/jobs?customer=ID. params maps the names in the link to the controls. The
// link then becomes the plain page, so a later search is not undone by it.
export function filterFromLink(page, link, controls) {
  const values = {};
  for (const [name, control] of Object.entries(controls)) if (link?.get(name)) values[control] = link.get(name);
  if (!Object.keys(values).length) return false;
  setFilters(page, values);
  globalThis.history?.replaceState?.(null, '', `#/${page}`);
  return true;
}

// setFilters clears the filter form of a page and sets the given controls. The
// page then reads the form with its own applyFilters().
export function setFilters(page, values) {
  for (const control of document.querySelectorAll(`#${page}-filter-form input, #${page}-filter-form select`)) control.value = '';
  for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
}
