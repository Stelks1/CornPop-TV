import { $, element, api, itemKey } from './shared.js';
import { getCatalog, favorites, username } from './catalog.js';
import { watchSelection } from './wall.js';
import {
  configureGuide,
  ensureSearchData,
  fullListings,
  feedStale,
  liveListing,
  refreshing,
  refreshMessage,
} from './epg.js';

export function resetGuide() {
  guideRevision++;
  cacheVersion++;
  guideCache.clear();
  shortIndex.clear();
  guideItems = guideMatches = candidates = [];
  clearTimeout(searchDelay);
  visibleJobs = [];
  if ($('#tvGuide').open) $('#tvGuide').close();
  configureGuide(guideChanged, refreshChannels);
}
const guideCache = new Map();
const shortIndex = new Map();
let cacheVersion = 0,
  candidates = [],
  searchDelay,
  searchReady = false,
  scanLimit = 100;
const programQuery = $('#programQuery');
const searchText = () => programQuery.value.trim().toLowerCase();
let guideItems = [],
  guideRevision = 0,
  guideTimer;

const guideClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
function programTitle(value) {
  const raw = String(value || '');
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)),
    );
    if (decoded && !/[\x00-\x1f]/.test(decoded)) return decoded;
  } catch {}
  return raw || 'Untitled program';
}
function guideTime(stamp, fallback) {
  if (Number(stamp) > 0) return Number(stamp) * 1000;
  return Date.parse(String(fallback || '').replace(' ', 'T'));
}
async function programsFor(channel, version) {
  const key = channel.id;
  const saved = guideCache.get(key);
  if (saved && saved.expires > Date.now()) return saved.entries;
  const response = await api('catalog', { action: 'get_short_epg', stream_id: key, limit: 48 });
  const entries = (Array.isArray(response?.epg_listings) ? response.epg_listings : [])
    .map((p) => ({
      name: programTitle(p.title),
      description: p.description ? programTitle(p.description) : '',
      start: guideTime(p.start_timestamp, p.start),
      end: guideTime(p.stop_timestamp ?? p.end_timestamp, p.end),
    }))
    .filter((p) => Number.isFinite(p.start) && p.end > p.start)
    .sort((a, b) => a.start - b.start);
  if (version !== cacheVersion) return;
  if (!entries.length && saved?.entries.length) {
    recordFailure(channel);
    return [];
  }
  if (!saved && guideCache.size >= 256) guideCache.delete(guideCache.keys().next().value);
  guideCache.set(key, { entries, expires: Date.now() + 300000 });
  const now = Date.now();
  shortIndex.set(key, {
    program: entries.find((p) => p.start <= now && now < p.end),
    expires: now + 300000,
  });
  return entries;
}
async function refreshChannels(hasFeed) {
  const version = ++cacheVersion;
  visibleJobs = [];
  for (const cached of guideCache.values()) cached.expires = 0;
  shortIndex.clear();
  if (hasFeed) return 0;
  const channels = guideItems.length ? guideItems : (await getCatalog('live')).items;
  if (version !== cacheVersion) return 0;
  const start = $('#tvGuide').open ? Math.floor($('#epgScroll').scrollTop / rowHeight) : 0;
  const selected = $('#tvGuide').open && candidates.length ? candidates : channels;
  const batch = selected.slice(start, start + 12);
  if (!batch.length) batch.push(...selected.slice(0, 12));
  let count = 0;
  async function worker() {
    while (batch.length && version === cacheVersion) {
      const channel = batch.shift();
      try {
        const entries = await programsFor(channel, version);
        if (entries?.length) count++;
      } catch {
        if (version === cacheVersion) recordFailure(channel);
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return count;
}
function recordFailure(channel) {
  const expires = Date.now() + 60000;
  const old = guideCache.get(channel.id);
  if (!old && guideCache.size >= 256) guideCache.delete(guideCache.keys().next().value);
  guideCache.set(channel.id, { entries: old?.entries || [], expires, error: true });
  shortIndex.set(channel.id, {
    expires,
    program: old?.entries.find((p) => p.start <= Date.now() && Date.now() < p.end),
  });
}
$('#openGuide').onclick = async () => {
  if (!username) {
    $('#loginDialog').showModal();
    return;
  }
  const dialog = $('#tvGuide');
  clearInterval(guideTimer);
  clearTimeout(searchDelay);
  visibleJobs = [];
  dialog.showModal();
  const revision = ++guideRevision;
  guideItems = [];
  guideMatches = [];
  selectedRow = 0;
  selectedTime = Date.now();
  guideLeft = halfHour(selectedTime);
  updateDetails();
  $('#guideRows').textContent = 'Loading channels…';
  $('#guideCount').textContent = '';
  $('#guideQuery').value = '';
  programQuery.value = '';
  programQuery.disabled = true;
  searchReady = false;
  $('#guideMessage').hidden = true;
  $('#guidePrev').hidden = $('#guideNext').hidden = $('#guideNow').hidden = false;
  $('#guideQuery').disabled =
    $('#guideGroup').disabled =
    $('#guidePrev').disabled =
    $('#guideNext').disabled =
      true;
  try {
    const { items: channels, categories: groups } = await getCatalog('live');
    if (revision !== guideRevision) return;
    guideItems = channels;
    const select = $('#guideGroup');
    select.replaceChildren(new Option('All channels', ''), new Option('Favorites', 'favorites'));
    for (const group of groups)
      select.add(new Option(group.category_name, String(group.category_id)));
    $('#guidePrev').disabled =
      $('#guideNext').disabled =
      programQuery.disabled =
      $('#guideQuery').disabled =
      select.disabled =
        false;
    filterGuide();
    $('#epgScroll').focus();
    guideTimer = setInterval(guideChanged, 15000);
  } catch {
    if (revision === guideRevision)
      $('#guideRows').textContent = 'Could not load channels. Close and reopen the guide to retry.';
  }
};
const halfHourMs = 1800000,
  guideSpan = 4 * halfHourMs,
  rowHeight = 60;
const halfHour = (time) => Math.floor(time / halfHourMs) * halfHourMs;
let guideMatches = [],
  selectedRow = 0,
  selectedTime = Date.now(),
  guideLeft = halfHour(selectedTime);
let visibleJobs = [],
  runningJobs = 0,
  framePending = false;
const pendingGuideIds = new Set();
let liveMatches = new Map(),
  needsFilter = false,
  scanRemaining = 0,
  scanBusy = false;
function listings(channel) {
  const short = guideCache.get(channel?.id)?.entries;
  const full = fullListings(channel);
  if (!short?.length) return full;
  if (feedStale && shortIndex.get(channel.id)?.program) return short;
  if (!full.length) return short;
  const from = full[0].start,
    until = full.at(-1).end;
  const detail = new Map(short.map((p) => [p.start, p]));
  return [
    ...short.filter((p) => p.end <= from),
    ...full.map((p) => ({
      ...p,
      description: detail.get(p.start)?.name === p.name ? detail.get(p.start).description : '',
    })),
    ...short.filter((p) => p.start >= until),
  ];
}
function updateDetails() {
  const channel = guideMatches[selectedRow];
  const program = searchText()
    ? liveMatches.get(channel?.id)
    : listings(channel).find((p) => p.start <= selectedTime && selectedTime < p.end);
  $('#epgMeta').textContent = channel
    ? channel.name +
      (program
        ? '  ·  ' + guideClock.format(program.start) + ' – ' + guideClock.format(program.end)
        : '')
    : 'Program details';
  $('#epgName').textContent =
    program?.name || (channel ? 'No listing for this time' : 'Select a channel');
  $('#epgSynopsis').textContent = program?.description || '';
  $('#epgWatch').disabled = !channel;
}
function tuneGuide() {
  const channel = guideMatches[selectedRow];
  if (channel) {
    $('#tvGuide').close();
    watchSelection(channel);
    $('#wall').scrollIntoView({ block: 'start' });
  }
}
function filterGuide() {
  const group = $('#guideGroup').value,
    query = $('#guideQuery').value.trim().toLowerCase();
  candidates = guideItems.filter(
    (c) =>
      (!group || (group === 'favorites' ? favorites[itemKey(c)] : c.category === group)) &&
      c.name.toLowerCase().includes(query),
  );
  selectedRow = 0;
  $('#epgScroll').scrollTop = 0;
  scanLimit = 100;
  needsFilter = true;
  guideMatches = [];
  renderTimeline();
}
function guideChanged() {
  needsFilter = true;
  if ($('#tvGuide').open && !programQuery.disabled) schedulePaint();
}
function matchPrograms(now) {
  const query = searchText(),
    previous = guideMatches[selectedRow]?.id;
  liveMatches = new Map();
  scanRemaining = 0;
  scanBusy = false;
  guideMatches = query ? [] : candidates;
  if (query) {
    let missing = 0;
    for (const channel of candidates) {
      const cached = shortIndex.get(channel.id);
      const bulk = liveListing(channel, now);
      let program = bulk;
      if (!bulk || feedStale) {
        const recent = cached?.program?.end > now ? cached.program : null;
        const short = guideCache
          .get(channel.id)
          ?.entries.find((p) => p.start <= now && now < p.end);
        program = recent || short || bulk;
        if (
          (!program || feedStale) &&
          (!cached || cached.expires <= now || cached.program?.end <= now)
        ) {
          missing++;
          if (searchReady && !refreshing && missing <= scanLimit) visibleJobs.push(channel);
        }
      }
      if (program?.name.toLowerCase().includes(query)) {
        guideMatches.push(channel);
        liveMatches.set(channel.id, program);
      }
    }
    scanRemaining = missing;
    scanBusy = !!visibleJobs.length;
    selectedRow = Math.max(
      0,
      guideMatches.findIndex((c) => c.id === previous),
    );
    if (selectedRow === 0 && !previous) $('#epgScroll').scrollTop = 0;
  }
  $('#guideCount').textContent =
    guideMatches.length.toLocaleString() + (guideMatches.length === 1 ? ' channel' : ' channels');
  $('#guidePrev').hidden = $('#guideNext').hidden = $('#guideNow').hidden = !!query;
  const more = query && searchReady && !refreshing && !scanBusy && scanRemaining > 0;
  $('#checkMore').hidden = !more;
  let status = refreshMessage;
  if (query && !refreshing) {
    if (!searchReady || scanBusy) status = 'Checking live listings…';
    else if (more)
      status =
        scanRemaining.toLocaleString() + ' channels still to check. Narrow by group or continue.';
    else status = feedStale ? refreshMessage : 'Showing programs airing now.';
  }
  $('#guideMessage').hidden = !status;
  $('#guideProgress').textContent = status;
  needsFilter = false;
}
function schedulePaint() {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(() => {
    framePending = false;
    if ($('#tvGuide').open) renderTimeline();
  });
}
function loadVisible() {
  while (runningJobs < 3 && visibleJobs.length) {
    const channel = visibleJobs.shift(),
      revision = guideRevision,
      version = cacheVersion;
    if (pendingGuideIds.has(channel.id)) continue;
    pendingGuideIds.add(channel.id);
    runningJobs++;
    programsFor(channel, version)
      .catch(() => {
        if (version === cacheVersion) recordFailure(channel);
      })
      .finally(() => {
        pendingGuideIds.delete(channel.id);
        runningJobs--;
        if ($('#tvGuide').open) {
          if (searchText() && revision === guideRevision && version === cacheVersion)
            scanLimit = Math.max(0, scanLimit - 1);
          guideChanged();
        }
      });
  }
}
function renderTimeline() {
  const scroller = $('#epgScroll'),
    rows = $('#guideRows');
  const now = Date.now(),
    searching = !!searchText();
  if (needsFilter) {
    visibleJobs = [];
    matchPrograms(now);
  }
  const first = Math.max(0, Math.floor(scroller.scrollTop / rowHeight) - 1);
  const last = Math.min(
    guideMatches.length,
    first + Math.ceil(scroller.clientHeight / rowHeight) + 3,
  );
  const content = document.createDocumentFragment();
  rows.style.height = guideMatches.length * rowHeight + 'px';
  $('#epgDay').textContent = new Date(guideLeft).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  if (searching) {
    $('#epgDay').textContent = 'Channel';
    $('#epgTicks').replaceChildren(
      element('span', 'now-caption', 'On now · ' + guideClock.format(now)),
    );
  } else
    $('#epgTicks').replaceChildren(
      ...Array.from({ length: 4 }, (_, i) =>
        element('span', '', guideClock.format(guideLeft + i * halfHourMs)),
      ),
    );
  if (!searching) visibleJobs = [];
  for (let i = first; i < last; i++) {
    const channel = guideMatches[i],
      cached = guideCache.get(channel.id);
    const row = element('div', 'epg-channel' + (i === selectedRow ? ' selected' : ''));
    row.style.top = i * rowHeight + 'px';
    const label = element('button', 'epg-channel-name', channel.name);
    label.title = 'Watch ' + channel.name;
    label.onclick = () => {
      selectedRow = i;
      tuneGuide();
    };
    const track = element('div', 'epg-track');
    if (searching) {
      const program = liveMatches.get(channel.id);
      track.classList.add('live-result');
      const button = element('button', 'epg-on-now');
      button.append(
        element('strong', '', program.name),
        element(
          'span',
          '',
          guideClock.format(program.start) + ' – ' + guideClock.format(program.end),
        ),
      );
      button.title = 'Watch ' + program.name + ' on ' + channel.name;
      button.onclick = label.onclick;
      track.append(button);
      row.append(label, track);
      content.append(row);
      continue;
    }
    if ((!cached || cached.expires <= now) && !refreshing) visibleJobs.push(channel);
    for (const program of listings(channel)) {
      const left = Math.max(guideLeft, program.start),
        right = Math.min(guideLeft + guideSpan, program.end);
      if (right <= left) continue;
      const active =
        i === selectedRow && program.start <= selectedTime && selectedTime < program.end;
      const block = element(
        'button',
        'epg-block' +
          (active ? ' picked' : '') +
          (program.start <= now && now < program.end ? ' airing' : ''),
        program.name,
      );
      block.title =
        guideClock.format(program.start) +
        ' – ' +
        guideClock.format(program.end) +
        ' · ' +
        program.name;
      block.style.left = ((left - guideLeft) / guideSpan) * 100 + '%';
      block.style.width = ((right - left) / guideSpan) * 100 + '%';
      block.onclick = () => {
        selectedRow = i;
        selectedTime = left;
        renderTimeline();
        scroller.focus({ preventScroll: true });
      };
      track.append(block);
    }
    if (!track.childElementCount)
      track.textContent = cached
        ? cached.error
          ? 'Schedule unavailable'
          : 'No listings for this time'
        : 'Loading schedule…';
    if (now >= guideLeft && now < guideLeft + guideSpan) {
      const marker = element('i', 'epg-marker');
      marker.style.left = ((now - guideLeft) / guideSpan) * 100 + '%';
      track.append(marker);
    }
    row.append(label, track);
    content.append(row);
  }
  rows.replaceChildren(content);
  if (!guideMatches.length)
    rows.append(
      element(
        'div',
        'epg-empty',
        !searching
          ? 'No matching channels'
          : refreshing || !searchReady || scanBusy
            ? 'Searching programs airing now…'
            : 'No matching programs airing now.',
      ),
    );
  updateDetails();
  loadVisible();
}
function shiftGuide(delta) {
  guideLeft += delta;
  selectedTime = guideLeft;
  renderTimeline();
}
$('#guideGroup').onchange = $('#guideQuery').oninput = filterGuide;
programQuery.oninput = () => {
  clearTimeout(searchDelay);
  searchReady = false;
  selectedTime = Date.now();
  guideLeft = halfHour(selectedTime);
  filterGuide();
  if (searchText())
    searchDelay = setTimeout(() => {
      searchReady = true;
      if (candidates.length) ensureSearchData();
      guideChanged();
    }, 350);
};
programQuery.onkeydown = (event) => {
  if (event.key === 'Enter' && guideMatches.length) {
    event.preventDefault();
    tuneGuide();
  }
  if (event.key === 'ArrowDown' && guideMatches.length) {
    event.preventDefault();
    $('#epgScroll').focus();
  }
};
$('#checkMore').onclick = () => {
  scanLimit = 100;
  guideChanged();
};
$('#guidePrev').onclick = () => shiftGuide(-guideSpan);
$('#guideNext').onclick = () => shiftGuide(guideSpan);
$('#guideNow').onclick = () => {
  selectedTime = Date.now();
  guideLeft = halfHour(selectedTime);
  renderTimeline();
};
$('#epgWatch').onclick = tuneGuide;
$('#epgScroll').onscroll = schedulePaint;
$('#epgScroll').onkeydown = (event) => {
  const key = event.key;
  if (key === 'Enter') {
    event.preventDefault();
    tuneGuide();
    return;
  }
  if (!key.startsWith('Arrow') || !guideMatches.length) return;
  event.preventDefault();
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    selectedRow = Math.max(
      0,
      Math.min(guideMatches.length - 1, selectedRow + (key === 'ArrowUp' ? -1 : 1)),
    );
    const top = selectedRow * rowHeight,
      scroller = $('#epgScroll');
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    if (top + rowHeight > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + rowHeight - scroller.clientHeight;
  } else {
    if (searchText()) return;
    const schedule = listings(guideMatches[selectedRow]);
    const current = schedule.find((p) => p.start <= selectedTime && selectedTime < p.end);
    if (key === 'ArrowRight')
      selectedTime =
        current?.end ??
        schedule.find((p) => p.start > selectedTime)?.start ??
        selectedTime + halfHourMs;
    else
      selectedTime =
        schedule.filter((p) => p.start < (current?.start ?? selectedTime)).at(-1)?.start ??
        selectedTime - halfHourMs;
    if (selectedTime < guideLeft || selectedTime >= guideLeft + guideSpan)
      guideLeft = halfHour(selectedTime);
  }
  renderTimeline();
};
$('#closeGuide').onclick = () => $('#tvGuide').close();
$('#tvGuide').onclose = () => {
  // A queued close event can arrive after the next open and cancel its search.
  if ($('#tvGuide').open) return;
  guideRevision++;
  clearTimeout(searchDelay);
  visibleJobs = [];
  clearInterval(guideTimer);
};
