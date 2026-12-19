import { $, api, readSetting, saveSetting } from './shared.js';
import { getCatalog, username } from './catalog.js';

const hour = 3600000;
const options = $('#epgOptions');
const frequency = $('#epgFrequency');
const time = $('#epgTime');
export let feedStale = false;
const defaults = { frequency: 'off', time: '06:00', last: 0, next: 0 };
let settings = { ...defaults },
  profile = '',
  generation = 0,
  onChange,
  fallback;
let index = new Map(),
  loaded = 0,
  retryAt = 0;
export let refreshing = false,
  refreshMessage = '';
const format = (value) =>
  new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

function nextTime(now) {
  if (settings.frequency === 'off') return 0;
  if (settings.frequency !== 'daily') return now + Number(settings.frequency) * hour;
  const date = new Date(now);
  const [h, m] = settings.time.split(':').map(Number);
  date.setHours(h, m, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}
function display() {
  for (const button of [$('#refreshGuide'), $('#epgManual')]) {
    button.disabled = refreshing;
    button.textContent = refreshing ? 'Refreshing…' : 'Refresh now';
  }
  $('#epgLast').textContent = settings.last ? 'Updated ' + format(settings.last) : 'No refresh yet';
  $('#epgNext').textContent = settings.next
    ? 'Next ' + format(settings.next)
    : 'Automatic refresh off';
  $('#epgStatus').textContent = refreshMessage;
  onChange?.();
}
export function configureGuide(changed, refreshChannels) {
  generation++;
  if (options.open) options.close();
  onChange = changed;
  fallback = refreshChannels;
  profile = username ? 'cornpop-epg-v1-' + username : '';
  settings = { ...defaults, ...(profile && readSetting(profile, {})) };
  index = new Map();
  feedStale = false;
  loaded = retryAt = 0;
  refreshing = false;
  refreshMessage = '';
  display();
  checkDue();
}

function buildIndex(feed, channels) {
  const schedules = new Map(Object.entries(feed.schedules));
  const aliases = new Map(Object.entries(feed.aliases));
  const result = new Map();
  for (const channel of channels) {
    const name = channel.name.trim().toLowerCase();
    const entries =
      schedules.get(channel.epgId) ||
      schedules.get(aliases.get(name)) ||
      schedules.get(name) ||
      schedules.get(channel.id);
    if (entries) result.set(channel.id, entries);
  }
  if (!result.size) throw new Error('No listings');
  return result;
}
export function fullListings(channel) {
  return (index.get(channel?.id) || []).map(([a, b, name]) => ({
    start: a * 1000,
    end: b * 1000,
    name,
  }));
}
export function liveListing(channel, now) {
  const entries = index.get(channel.id);
  if (!entries) return;
  const seconds = now / 1000;
  const match = entries.find(([a, b]) => a <= seconds && seconds < b);
  if (match) return { start: match[0] * 1000, end: match[1] * 1000, name: match[2] };
}
export function ensureSearchData() {
  if (Date.now() >= retryAt && Date.now() - loaded >= 24 * hour) refresh('search');
}

async function refresh(reason) {
  if (!profile || refreshing) return;
  const version = generation;
  refreshing = true;
  refreshMessage = 'Loading program listings…';
  display();
  let success = false;
  try {
    const { items } = await getCatalog('live');
    if (version !== generation) return;
    const feed = await api('epg', {});
    if (version !== generation) return;
    const next = buildIndex(feed, items);
    index = next;
    feedStale = false;
    loaded = Date.now();
    retryAt = 0;
    success = true;
    refreshMessage =
      'Updated listings for ' +
      index.size.toLocaleString() +
      (index.size === 1 ? ' channel.' : ' channels.');
    if (reason !== 'search') fallback(true);
  } catch {
    if (version !== generation) return;
    feedStale = true;
    retryAt = Date.now() + 5 * 60000;
    refreshMessage = 'Full guide unavailable. Checking channel listings…';
    display();
    try {
      const count = await fallback(false);
      if (version !== generation) return;
      success = count > 0;
      refreshMessage = success
        ? 'Full guide unavailable. Refreshed ' +
          count +
          (count === 1 ? ' channel individually.' : ' channels individually.')
        : 'Could not refresh. Keeping existing listings. Try again later.';
    } catch {
      if (version === generation) refreshMessage = 'Could not refresh. Try again later.';
    }
  } finally {
    if (version === generation) {
      refreshing = false;
      const now = Date.now();
      if (success) settings.last = now;
      if (settings.next && settings.next <= now) settings.next = nextTime(now);
      saveSetting(profile, settings);
      display();
    }
  }
}
function checkDue() {
  if (profile && settings.next && settings.next <= Date.now()) refresh('schedule');
}
setInterval(checkDue, 15000);
window.addEventListener('focus', checkDue);
document.addEventListener('visibilitychange', checkDue);
$('#refreshGuide').onclick = $('#epgManual').onclick = () => refresh('manual');
frequency.onchange = () => {
  time.required = frequency.value === 'daily';
  $('#epgTimeLabel').hidden = !time.required;
};
$('#epgSettings').onclick = () => {
  frequency.value = settings.frequency;
  time.value = settings.time;
  frequency.onchange();
  display();
  options.showModal();
};
$('#cancelEpg').onclick = () => options.close();
$('#epgForm').onsubmit = (event) => {
  event.preventDefault();
  settings.frequency = frequency.value;
  settings.time = time.value || '06:00';
  settings.next = nextTime(Date.now());
  saveSetting(profile, settings);
  options.close();
  refreshMessage = settings.next
    ? 'Schedule saved. Next refresh ' + format(settings.next) + '.'
    : 'Automatic refresh off.';
  display();
};
