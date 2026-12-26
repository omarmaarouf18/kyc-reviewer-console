// setFilters clears the filter form of a page and sets the given controls. The
// page then reads the form with its own applyFilters().
export function setFilters(page, values) {
  for (const control of document.querySelectorAll(`#${page}-filter-form input, #${page}-filter-form select`)) control.value = '';
  for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
}
