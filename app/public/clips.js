import { ClipBuffer } from './mp4.js';

const controls = new WeakMap();
function notify(doc, text, error = false) {
  let toast = doc.querySelector('.clip-notice');
  if (!toast) {
    toast = doc.createElement('div');
    toast.className = 'clip-notice';
    toast.setAttribute('role', 'status');
    doc.body.append(toast);
  }
  toast.textContent = text;
  toast.classList.toggle('error', error);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toast.remove(), 4500);
}
export function attachClipButton(video, button, signal) {
  const control = controls.get(video);
  control.buttons.add(button);
  signal?.addEventListener('abort', () => control.buttons.delete(button), { once: true });
  button.onclick = () => control.save(button.ownerDocument);
  control.refresh();
}

export function createClips(video, popout) {
  let buffer = null,
    started = null,
    saving = false;
  const button = document.createElement('button');
  const buttons = new Set();
  const ready = () => started !== null && video.currentTime - started >= 1;
  function refresh() {
    for (const button of buttons) {
      button.hidden = !buffer;
      button.disabled = !ready() || saving;
      button.textContent = saving ? 'Saving…' : 'Clip 30s';
      button.title = ready() ? 'Save the last 30 seconds to Downloads' : 'Waiting for live playback';
    }
  }
  function begin(live) {
    buffer = live ? new ClipBuffer() : null;
    started = null;
    refresh();
  }
  video.addEventListener('playing', () => {
    if (buffer && started === null) started = video.currentTime;
  });
  video.addEventListener('timeupdate', () => {
    if (buffer && !saving && button.disabled === ready()) refresh();
  });
  video.addEventListener('seeked', () => {
    if (buffer && started !== null && video.currentTime < started) started = video.currentTime;
  });
  async function save(doc) {
    if (!buffer || saving || started === null) return;
    const end = video.currentTime;
    saving = true;
    refresh();
    const destination = () => (doc.defaultView && !doc.defaultView.closed ? doc : document);
    try {
      const { blob, seconds } = buffer.clip(Math.max(started, end - 30), end);
      const response = await fetch('/api/clip', {
        method: 'POST',
        headers: { 'X-CornPop-TV': '1' },
        body: blob,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      notify(destination(), seconds + 's saved to Downloads · ' + result.name);
    } catch (error) {
      notify(destination(), error.message || 'Could not save clip.', true);
    } finally {
      saving = false;
      refresh();
    }
  }
  controls.set(video, { buttons, save, refresh });
  button.className = 'clip';
  popout.before(button);
  attachClipButton(video, button);
  function receiver() {
    const target = buffer;
    return (type, data) => {
      if (!target || buffer !== target || !data) return;
      // Unsupported formats should never interrupt live playback.
      try {
        target.append(type, data, video.currentTime);
      } catch {}
    };
  }
  return {
    begin,
    watchHls(hls) {
      const append = receiver();
      hls.on(Hls.Events.BUFFER_APPENDING, (_, event) => append(event.type, event.data));
    },
    watchTs(player) {
      // mpegts.js 1.8.2 has no public fragment event. Observe only this
      // player's main-thread MSE controller; leave the browser APIs untouched.
      const mse = player._player_engine?._mse_controller;
      if (!mse) return;
      const append = receiver();
      for (const method of ['appendInitSegment', 'appendMediaSegment']) {
        const original = mse[method];
        if (typeof original !== 'function') continue;
        mse[method] = function (segment) {
          append(segment.type, segment.data);
          return original.call(this, segment);
        };
      }
    },
  };
}
