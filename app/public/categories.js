import { $, element, readSetting, saveSetting } from './shared.js';
import { profileId, username } from './catalog.js';

const sidebar = $('#categories');
const search = $('#categorySearch');
const manage = $('#manageCategories');
const dialog = $('#categoryDialog');
const filter = $('#categoryFilter');
const hiddenOnly = $('#hiddenOnly');
const list = $('#categoryChoices');
let groups = [],
  hidden = new Set(),
  draft = new Set();
let selected = '',
  storageKey,
  onSelect;

export function setCategories(categories, mode, label, select) {
  if (dialog.open) dialog.close();
  storageKey = 'cornpop-hidden-categories-' + profileId + '-' + mode;
  const saved = readSetting(storageKey, []);
  hidden = new Set(Array.isArray(saved) ? saved : []);
  selected = search.value = '';
  groups = categories
    .filter((c) => c?.category_id != null && String(c.category_id) !== '')
    .map((c) => {
      const name = String(c.category_name || 'Unnamed category');
      return { id: String(c.category_id), name, lower: name.toLowerCase() };
    });
  onSelect = select;
  $('#categoryLibrary').textContent = label.toUpperCase();
  search.hidden = manage.hidden = !groups.length;
  drawSidebar();
  sidebar.scrollTop = 0;
}

// Filtering the sidebar never changes the library or the TV guide.
function matching(input, include) {
  const words = input.value.toLowerCase().trim().split(/\s+/);
  return groups.filter(
    (group) => include(group) && words.every((word) => group.lower.includes(word)),
  );
}

function choose(id) {
  selected = id;
  for (const button of sidebar.querySelectorAll('button')) {
    const active = button.dataset.category === id;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  }
  onSelect(id);
}

function drawSidebar() {
  const shown = matching(search, (group) => !hidden.has(group.id));
  $('#categoryCount').textContent = shown.length;
  const content = document.createDocumentFragment();
  if (!groups.length) {
    sidebar.replaceChildren(
      element(
        'p',
        'muted',
        username
          ? 'Browse all titles in your library.'
          : 'Your provider’s categories will appear here.',
      ),
    );
    return;
  }
  for (const { id, name } of [{ id: '', name: 'All categories' }, ...shown]) {
    const button = element('button', id === selected ? 'selected' : '', name);
    button.dataset.category = id;
    button.setAttribute('aria-pressed', String(id === selected));
    button.title = name;
    button.onclick = () => choose(id);
    content.append(button);
  }
  if (!shown.length) {
    content.append(
      element(
        'p',
        'muted',
        search.value.trim()
          ? 'No visible matches.'
          : 'All categories hidden. Use Manage to show them again.',
      ),
    );
  }
  sidebar.replaceChildren(content);
}
search.oninput = () => {
  drawSidebar();
  sidebar.scrollTop = 0;
};
search.onkeydown = (event) => {
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    const first = sidebar.querySelector('button + button');
    if (!first) return;
    event.preventDefault();
    if (event.key === 'Enter') first.click();
    else first.focus();
  }
};

function editMatches() {
  return matching(filter, (group) => !hiddenOnly.checked || draft.has(group.id));
}
function updateSummary() {
  const count = groups.filter((group) => draft.has(group.id)).length;
  $('#categorySummary').textContent = groups.length - count + ' shown · ' + count + ' hidden';
}
function drawChoices() {
  const matches = editMatches();
  const filtered = !!filter.value.trim() || hiddenOnly.checked;
  $('#showCategories').textContent = filtered ? 'Show matches' : 'Show all';
  $('#hideCategories').textContent = filtered ? 'Hide matches' : 'Hide all';
  $('#hideCategories').hidden = hiddenOnly.checked;
  $('#showCategories').disabled = $('#hideCategories').disabled = !matches.length;
  const content = document.createDocumentFragment();
  for (const { id, name } of matches) {
    const row = element('label', 'check');
    const box = element('input');
    box.type = 'checkbox';
    box.checked = !draft.has(id);
    box.onchange = () => {
      if (box.checked) draft.delete(id);
      else draft.add(id);
      if (hiddenOnly.checked) {
        const next = row.nextElementSibling || row.previousElementSibling;
        if (!next) {
          drawChoices();
          hiddenOnly.focus();
          return;
        }
        row.remove();
        next.querySelector('input').focus({ preventScroll: true });
      }
      updateSummary();
    };
    row.append(box, element('span', '', name));
    content.append(row);
  }
  if (!matches.length)
    content.append(
      element(
        'p',
        '',
        hiddenOnly.checked && !filter.value.trim()
          ? 'No hidden categories.'
          : 'No categories match this search.',
      ),
    );
  list.replaceChildren(content);
  updateSummary();
}
manage.onclick = () => {
  draft = new Set(hidden);
  filter.value = search.value;
  hiddenOnly.checked = false;
  drawChoices();
  dialog.showModal();
  list.scrollTop = 0;
  filter.select();
};
filter.oninput = hiddenOnly.onchange = () => {
  drawChoices();
  list.scrollTop = 0;
};
function setMatchingVisible(show) {
  for (const { id } of editMatches()) {
    if (show) draft.delete(id);
    else draft.add(id);
  }
  drawChoices();
}
$('#showCategories').onclick = () => setMatchingVisible(true);
$('#hideCategories').onclick = () => setMatchingVisible(false);
$('#cancelCategories').onclick = () => dialog.close();
$('#saveCategories').onclick = () => {
  hidden = new Set(draft);
  saveSetting(storageKey, [...hidden]);
  dialog.close();
  search.value = '';
  if (hidden.has(selected)) choose('');
  drawSidebar();
  sidebar.scrollTop = 0;
};
