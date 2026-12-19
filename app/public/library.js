import { $, element, api, itemKey } from './shared.js';
import { favorites, username, toggleFavorite, getCatalog } from './catalog.js';
import { watchSelection, playingKeys } from './wall.js';
import { setCategories } from './categories.js';
let mode = 'live',
  category = '',
  items = [],
  visible = 60,
  onlyFavorites = false,
  loadVersion = 0;
const labels = { live: 'Live TV', movie: 'Movies', series: 'Series', favorites: 'Favorites' };

document.querySelectorAll('[data-mode]').forEach((button) => {
  button.onclick = () => switchMode(button.dataset.mode);
});
export async function switchMode(next) {
  const version = ++loadVersion;
  mode = next;
  category = '';
  onlyFavorites = false;
  visible = 60;
  items = [];
  setCategories([], mode, labels[mode], selectCategory);
  $('#search').value = '';
  document
    .querySelectorAll('[data-mode]')
    .forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#crumb').textContent = labels[mode];
  $('#libraryTitle').replaceChildren(
    document.createTextNode(mode === 'live' ? 'Find your channel ' : labels[mode] + ' '),
    element('span', '', ''),
  );
  $('#libraryTitle span').id = 'itemCount';
  $('#search').placeholder =
    'Search ' + (mode === 'live' ? 'channels' : labels[mode].toLowerCase()) + '…';
  $('#allFilter').textContent = mode === 'live' ? 'All channels' : 'All titles';
  $('#catalogStatus').textContent = '';
  render();
  if (!username) return;
  if (mode === 'favorites') {
    items = Object.values(favorites);
    render();
    return;
  }

  $('#catalogStatus').textContent = 'Loading your library…';
  try {
    const result = await getCatalog(next);
    if (version !== loadVersion) return;
    items = result.items;
    setCategories(result.categories, mode, labels[mode], selectCategory);
    $('#catalogStatus').textContent = result.partial
      ? 'Categories unavailable. You can still browse all titles.'
      : '';
    render();
  } catch (error) {
    if (version !== loadVersion) return;
    $('#catalogStatus').replaceChildren(document.createTextNode(error.message + ' '));
    const retry = element('button', '', 'Try again');
    retry.onclick = () => switchMode(mode);
    $('#catalogStatus').append(retry);
    render();
  }
}
function selectCategory(id) {
  category = id;
  visible = 60;
  render();
}
$('#wall').addEventListener('streams-changed', () => {
  const playing = playingKeys();
  for (const card of $('#grid').children) {
    card.classList.toggle('playing', playing.has(card.dataset.key));
  }
});

function render() {
  const query = $('#search').value.toLowerCase().trim();
  const filtered = items.filter(
    (item) =>
      (!category || item.category === category) &&
      (!onlyFavorites || favorites[itemKey(item)]) &&
      item.name.toLowerCase().includes(query),
  );
  $('#itemCount').textContent = filtered.length + (mode === 'live' ? ' channels' : ' titles');
  const cards = document.createDocumentFragment();
  const playing = playingKeys();
  for (const item of filtered.slice(0, visible)) {
    const key = itemKey(item);
    const card = element('article', 'card' + (playing.has(key) ? ' playing' : ''));
    card.dataset.key = key;
    const main = element('button', 'card-main');
    main.title = item.name;
    main.setAttribute('aria-label', 'Watch ' + item.name);
    main.append(
      element('div', 'channel-logo', item.name.slice(0, 2).toUpperCase()),
      element('h3', '', item.name),
      element('p', '', labels[item.kind]),
    );
    main.onclick = () => (item.kind === 'series' ? showSeries(item) : watchSelection(item));
    const fav = element(
      'button',
      'favorite' + (favorites[itemKey(item)] ? ' saved' : ''),
      favorites[itemKey(item)] ? '♥' : '♡',
    );
    fav.setAttribute('aria-label', 'Favorite ' + item.name);
    fav.setAttribute('aria-pressed', !!favorites[itemKey(item)]);
    fav.onclick = () => {
      toggleFavorite(item);
      if (mode === 'favorites') items = Object.values(favorites);
      render();
    };
    card.append(main, fav);
    cards.append(card);
  }
  $('#grid').replaceChildren(cards);
  $('#allFilter').classList.toggle('selected', !onlyFavorites);
  $('#favoriteFilter').classList.toggle('selected', onlyFavorites);
  $('#loadMore').hidden = filtered.length <= visible;
  $('#empty').hidden = filtered.length > 0;
  if (username) {
    $('#empty h3').textContent = items.length ? 'Nothing here just yet.' : 'Your library is quiet.';
    $('#empty p').textContent =
      query || category || onlyFavorites
        ? 'Try a different search or filter.'
        : mode === 'favorites'
          ? 'Tap the heart on a channel or title to keep it here.'
          : 'Your provider’s titles will appear here when available.';
  } else {
    $('#empty h3').textContent = 'A world of entertainment awaits.';
    $('#empty p').textContent = 'Add your Xtream Codes details to bring your library to life.';
  }
}
$('#search').oninput = () => {
  visible = 60;
  render();
};
$('#allFilter').onclick = () => {
  onlyFavorites = false;
  render();
};
$('#favoriteFilter').onclick = () => {
  onlyFavorites = true;
  render();
};
$('#loadMore').onclick = () => {
  visible += 60;
  render();
};

$('#closeEpisodes').onclick = () => $('#episodesDialog').close();
async function showSeries(item) {
  $('#seriesTitle').textContent = item.name;
  $('#episodes').textContent = 'Loading episodes…';
  $('#episodesDialog').showModal();
  try {
    const data = await api('catalog', { action: 'get_series_info', series_id: item.id });
    if (!$('#episodesDialog').open || $('#seriesTitle').textContent !== item.name) return;
    $('#episodes').replaceChildren();
    for (const [season, episodes] of Object.entries(data.episodes || {}).sort(
      (a, b) => Number(a[0]) - Number(b[0]),
    )) {
      $('#episodes').append(element('h3', '', 'Season ' + season));
      for (const episode of episodes) {
        const button = element('button', 'episode', episode.title || 'Episode ' + episode.episode_num);
        button.onclick = () => {
          $('#episodesDialog').close();
          watchSelection({
            id: String(episode.id),
            name: episode.title || item.name,
            kind: 'series',
            ext: episode.container_extension || 'mp4',
          });
        };
        $('#episodes').append(button);
      }
    }
    if (!$('#episodes').children.length)
      $('#episodes').textContent = 'No episodes available from the provider.';
  } catch (error) {
    $('#episodes').textContent = error.message;
  }
}
