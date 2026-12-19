import { $, element, itemKey, readSetting, saveSetting, viewingKey } from './shared.js';
import { createPlayer } from './player.js';

function setTheaterMode(enabled) {
  document.body.classList.toggle('theater', enabled);
  const button = $('#theaterToggle');
  button.setAttribute('aria-pressed', String(enabled));
  $('#theaterLabel').textContent = enabled ? 'Exit theater' : 'Theater mode';
  button.title = enabled ? 'Exit theater (T or Esc)' : 'Theater mode (T)';
  $('#wallTheater').textContent = enabled ? 'Exit theater' : 'Theater mode';
  (multiview ? $('#viewTools') : $('#watchArea')).scrollIntoView({ block: 'start' });
}
$('#theaterToggle').onclick = () => setTheaterMode(!document.body.classList.contains('theater'));
document.addEventListener('keydown', (event) => {
  if (
    event.repeat ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    document.fullscreenElement ||
    document.querySelector('dialog[open]') ||
    event.target.isContentEditable ||
    event.target.closest?.('input,textarea,select')
  )
    return;
  const enabled = document.body.classList.contains('theater');
  if (event.key.toLowerCase() === 't' || (enabled && event.key === 'Escape')) {
    event.preventDefault();
    setTheaterMode(!enabled);
  }
});

let historyKey = '';
let recentChannels = [];
const panes = new Map();
let multiview = false;
let screenOrder = [0, 1, 2, 3];
let movingTile = null;

export function resetViewing(username) {
  main.player.stop();
  setMultiview(false);
  historyKey = username ? viewingKey('recent-' + username) : '';
  const saved = historyKey && readSetting(historyKey, []);
  recentChannels = Array.isArray(saved)
    ? saved.filter((entry) => entry?.kind === 'live' && entry.id && entry.name).slice(0, 12)
    : [];
  renderRecent();
}
function recordRecent(item) {
  if (!historyKey || item.kind !== 'live') return;
  recentChannels = [item, ...recentChannels.filter((entry) => entry.id !== item.id)].slice(0, 12);
  saveSetting(historyKey, recentChannels);
  renderRecent();
}
function renderRecent() {
  const list = $('#recentList');
  list.replaceChildren();
  for (const item of recentChannels) {
    const button = element('button', 'chip', item.name);
    button.onclick = () => watchSelection(item);
    list.append(button);
  }
  $('#recentSection').hidden = !recentChannels.length;
}

const transport = $('#transport');
const transportKey = viewingKey('transport');
try {
  if (localStorage.getItem(transportKey) === 'hls') transport.value = 'hls';
} catch {}
transport.onchange = () => {
  try {
    localStorage.setItem(transportKey, transport.value);
  } catch {}
  if (main.player.current?.kind === 'live') main.player.play(main.player.current, transport.value);
};

function makePane({ index, tile, video, title, message, popout, sound, close, description }) {
  const player = createPlayer({ video, message, popout, description, onStarted: recordRecent });
  const pane = { index, tile, title, player };
  tile.dataset.slot = String(index);
  video.addEventListener('volumechange', () => {
    if (!player.output.muted) selectAudio(pane);
  });
  sound.onclick = () => selectAudio(pane);
  close.onclick = () => {
    const audible = !player.output.muted;
    player.stop();
    if (audible) restoreAudio();
    refreshPlayers();
  };
  return pane;
}
const main = makePane({
  index: 0,
  tile: $('#watchArea'),
  video: $('#video'),
  title: $('#nowTitle'),
  message: $('#playStatus'),
  popout: $('#popout'),
  sound: $('#mainListen'),
  close: $('#stop'),
  description: $('#nowDescription'),
});
$('#retry').onclick = () => {
  if (main.player.current) main.player.play(main.player.current, transport.value);
};

function extraPane(index) {
  const tile = element('section', 'extra-pane');
  const bar = element('div', 'pane-bar');
  const video = element('video');
  video.controls = true;
  video.playsInline = true;
  video.muted = true;
  const title = element('strong');
  const message = element('div', 'pane-status');
  message.setAttribute('role', 'status');
  const sound = element('button', '', 'Listen');
  const close = element('button', '', 'Close');
  const popout = element('button', 'popout', 'Pop out');
  bar.append(moveHandle(tile), title, sound, popout, close);
  tile.append(bar, video, message);
  $('#wall').append(tile);
  return makePane({ index, tile, video, title, message, popout, sound, close });
}

function activePanes() {
  return [main, ...panes.values()].filter((pane) => pane.player.current);
}
export function playingKeys() {
  return new Set(activePanes().map((pane) => itemKey(pane.player.current)));
}
function selectAudio(selected) {
  for (const pane of [main, ...panes.values()]) pane.player.output.muted = pane !== selected;
}
function restoreAudio() {
  const active = activePanes();
  if (active.length) selectAudio(active[0]);
  else main.player.output.muted = false;
}
function chooseScreen(index) {
  $('#paneTarget').value = String(index);
  $('#search').scrollIntoView({ block: 'center' });
  $('#search').focus({ preventScroll: true });
}

function setMultiview(enabled) {
  finishMove();
  screenOrder = [0, 1, 2, 3];
  multiview = enabled;
  document.body.classList.toggle('multiview', enabled);
  $('#multiToggle').setAttribute('aria-pressed', String(enabled));
  $('#multiToggle').textContent = enabled ? 'Exit multiview' : 'Multiview';
  $('#targetLabel').hidden = $('#multiHint').hidden = $('#wallTheater').hidden = !enabled;
  $('#paneTarget').value = '0';
  const hadSound = [...panes.values()].some((pane) => pane.player.current && !pane.player.output.muted);
  for (const pane of panes.values()) {
    pane.player.stop();
    pane.tile.remove();
  }
  panes.clear();
  if (hadSound) restoreAudio();
  refreshPlayers();
}
$('#multiToggle').onclick = () => setMultiview(!multiview);
export function watchSelection(item) {
  if (multiview && document.body.classList.contains('theater')) window.scrollTo(0, 0);
  const index = multiview ? Number($('#paneTarget').value) : 0;
  if (index && !panes.has(index)) panes.set(index, extraPane(index));
  const pane = index ? panes.get(index) : main;
  if (!activePanes().length && index) selectAudio(pane);
  pane.player.video.setAttribute('aria-label', item.name);
  pane.player.play(item, transport.value);
  pane.title.textContent = item.name;
  pane.title.title = item.name;
  refreshPlayers();
}

function refreshPlayers() {
  const playing = !!main.player.current;
  main.tile.hidden = multiview && !playing;
  main.player.video.hidden = $('#playActions').hidden = !playing;
  $('#placeholder').hidden = playing;
  if (!playing) {
    main.title.textContent = 'Your next watch starts here.';
    main.title.title = '';
    $('#nowDescription').textContent = 'Select something from your library to start watching.';
  }
  for (const pane of panes.values()) pane.tile.hidden = !pane.player.current;
  updateWall();
  $('#wall').dispatchEvent(new Event('streams-changed'));
}
function updateWall() {
  const tiles = [main, ...panes.values()]
    .filter((pane) => !pane.tile.hidden)
    .sort((a, b) => screenOrder.indexOf(a.index) - screenOrder.indexOf(b.index));
  $('#wall').dataset.count = String(tiles.length);
  tiles.forEach((pane, index) => {
    pane.tile.style.gridArea = multiview ? 'p' + index : '';
  });
  $('#addScreen').hidden = !multiview || tiles.length >= 4;
  $('#multiHint').textContent = tiles.length ? '' : 'Choose a channel to start watching.';
}
$('#addScreen').onclick = () => {
  const free = [0, 1, 2, 3].find((index) => !(index ? panes.get(index) : main)?.player.current);
  if (free !== undefined) chooseScreen(free);
};
$('#wallTheater').onclick = () => setTheaterMode(!document.body.classList.contains('theater'));
new ResizeObserver((entries) => {
  document.body.style.setProperty('--wall-toolbar-height', entries[0].target.offsetHeight + 'px');
}).observe($('#viewTools'));

function finishMove() {
  movingTile = null;
  const wall = $('#wall');
  wall.classList.remove('moving');
  for (const tile of wall.children) tile.classList.remove('move-source', 'move-target');
}
function startMove(tile) {
  finishMove();
  movingTile = tile;
  tile.classList.add('move-source');
  $('#wall').classList.add('moving');
}
function swapWith(target) {
  if (movingTile && target && !movingTile.hidden && !target.hidden) {
    const a = screenOrder.indexOf(Number(movingTile.dataset.slot));
    const b = screenOrder.indexOf(Number(target.dataset.slot));
    [screenOrder[a], screenOrder[b]] = [screenOrder[b], screenOrder[a]];
    updateWall();
  }
  finishMove();
}
function moveHandle(tile) {
  const handle = element('button', 'move-handle', '⠿ Move');
  handle.title = 'Drag onto another screen, or click Move on two screens to swap';
  handle.draggable = true;
  handle.addEventListener('dragstart', (event) => {
    startMove(tile);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', 'CornPop TV screen');
  });
  handle.addEventListener('dragend', finishMove);
  handle.onclick = () => (movingTile ? swapWith(tile) : startMove(tile));
  return handle;
}
main.tile.querySelector('.now-panel').prepend(moveHandle(main.tile));
function tileAtEvent(event) {
  return event.target.closest('#wall > [data-slot]');
}
$('#wall').addEventListener('dragover', (event) => {
  if (!movingTile) return;
  const target = tileAtEvent(event);
  for (const tile of $('#wall').children)
    tile.classList.toggle('move-target', tile === target && tile !== movingTile);
  if (target) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }
});
$('#wall').addEventListener('drop', (event) => {
  if (!movingTile) return;
  event.preventDefault();
  swapWith(tileAtEvent(event));
});
