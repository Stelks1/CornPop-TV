import { api, itemKey, readSetting, saveSetting, viewingKey } from './shared.js';

const apiKinds = { live: 'live', movie: 'vod', series: 'series' };

const libraryCache = new Map();
export let username = '';
export let profileId = '';
export let favorites = {};
function favoriteKey() {
  return viewingKey('favorites-' + username);
}

export function setProfile(name, profile) {
  username = name;
  profileId = profile || name;
  libraryCache.clear();
  const saved = name && readSetting(favoriteKey(), {});
  favorites = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

export function toggleFavorite(item) {
  const key = itemKey(item);
  if (favorites[key]) delete favorites[key];
  else favorites[key] = item;
  saveSetting(favoriteKey(), favorites);
}

async function fetchCatalog(mode) {
  const key = apiKinds[mode];
  const responses = await Promise.allSettled([
    api('catalog', { action: 'get_' + key + '_categories' }),
    api('catalog', { action: mode === 'series' ? 'get_series' : 'get_' + key + '_streams' }),
  ]);

  const categories =
    responses[0].status === 'fulfilled' && Array.isArray(responses[0].value) ? responses[0].value : [];
  if (responses[1].status === 'rejected') throw responses[1].reason;
  if (!Array.isArray(responses[1].value))
    throw new Error('The provider did not return a valid library.');
  const items = responses[1].value.map((item) => ({
    id: String(item.stream_id ?? item.series_id),
    epgId: String(item.epg_channel_id || item.tvg_id || '').trim().toLowerCase(),
    name: String(item.name || 'Untitled'),
    kind: mode,
    category: String(item.category_id ?? ''),
    ext: item.container_extension || (mode === 'live' ? 'm3u8' : 'mp4'),
  }));

  return { items, categories, partial: responses[0].status === 'rejected' };
}

// Browsing and the guide share both completed and in-flight requests.
export function getCatalog(mode) {
  const cached = libraryCache.get(mode);
  if (cached && cached.expires > Date.now()) return cached.request;
  const request = fetchCatalog(mode);
  libraryCache.set(mode, { request, expires: Date.now() + 300000 });
  function discard() {
    if (libraryCache.get(mode)?.request === request) libraryCache.delete(mode);
  }
  request.then((result) => {
    if (result.partial) discard();
  }, discard);
  return request;
}
