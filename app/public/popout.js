import { attachClipButton } from './clips.js';

let active = null;

export function audioOutput(source) {
  return active?.source === source && active.output ? active.output : source;
}

function release(session, closeWindow = true) {
  if (session !== active) return;
  active = null;
  session.listeners.abort();
  clearTimeout(session.hideTimer);
  clearInterval(session.closeTimer);
  for (const track of session.stream.getTracks()) track.stop();
  if (session.output) {
    session.source.volume = session.output.volume;
    session.source.muted = session.output.muted;
    session.source.classList.remove('floating');
    session.placeholder.remove();
  }
  if (closeWindow && !session.popup.closed) session.popup.close();
  session.refresh();
}

export function closePopout(source) {
  if (active?.source === source) release(active);
}

function movePlayback(session, output) {
  const { source, stream } = session;
  const placeholder = document.createElement('div');
  placeholder.className = 'floating-placeholder';
  const back = document.createElement('button');
  back.textContent = 'Return';
  back.onclick = () => release(session);
  placeholder.append('Playing in pop-out', back);
  session.placeholder = placeholder;
  session.output = output;
  // Keep one provider connection. The main video only feeds the decoder.
  output.volume = source.volume;
  output.muted = source.muted;
  source.muted = true;
  source.classList.add('floating');
  source.after(placeholder);
  output.srcObject = stream;
}

function windowHandle(event, popup) {
  if (event.target.closest?.('button, input') || popup.document.body.classList.contains('fullscreen'))
    return '';
  const { clientX: x, clientY: y } = event;
  const right = popup.innerWidth - x;
  const bottom = popup.innerHeight - y;
  const horizontal = Math.min(y, bottom) < 16 ? 16 : 7;
  const vertical = Math.min(x, right) < 16 ? 16 : 7;
  const row = y < vertical ? 'n' : bottom < vertical ? 's' : '';
  const column = x < horizontal ? 'w' : right < horizontal ? 'e' : '';
  return row + column || 'move';
}

async function showVideo(session) {
  const { popup, source, listeners } = session;
  // WebView2 creates the native controller after window.open returns.
  const deadline = performance.now() + 5000;
  while (session === active && !popup.closed && !popup.chrome?.webview) {
    if (performance.now() > deadline) throw new Error('Player initialization timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  if (session !== active || popup.closed) return;
  const doc = popup.document;
  const bridge = popup.chrome.webview;
  const options = { signal: listeners.signal };
  doc.title = 'CornPop TV — Pop out';
  if (!doc.querySelector('link')) {
    const style = doc.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('/popout.css', location.href).href;
    doc.head.append(style);
  }
  doc.body.replaceChildren(doc.importNode(document.querySelector('#popoutTemplate').content, true));
  attachClipButton(source, doc.querySelector('.clip'), listeners.signal);
  const output = doc.querySelector('video');
  movePlayback(session, output);
  const play = doc.querySelector('#togglePlay');
  const mute = doc.querySelector('#toggleMute');
  const volume = doc.querySelector('#volume');
  const percent = doc.querySelector('output');
  const fullscreen = doc.querySelector('#fullscreen');
  let lastVolume = output.volume || 0.5;
  function reveal() {
    doc.body.classList.remove('idle');
    clearTimeout(session.hideTimer);
    if (!source.paused) {
      session.hideTimer = setTimeout(() => {
        if (!doc.querySelector('input:active,button:hover,input:hover')) {
          doc.body.classList.add('idle');
          doc.body.style.cursor = '';
        }
      }, 2000);
    }
  }
  function label(button, text, icon) {
    button.title = text;
    button.setAttribute('aria-label', text);
    button.textContent = icon;
  }
  function updateControls() {
    const silent = output.muted || !output.volume;
    if (output.volume) lastVolume = output.volume;
    label(play, source.paused ? 'Play' : 'Pause', source.paused ? '\uE768' : '\uE769');
    label(mute, silent ? 'Unmute' : 'Mute', silent ? '\uE74F' : '\uE995');
    volume.value = silent ? 0 : Math.round(output.volume * 100);
    percent.value = volume.value + '%';
    volume.setAttribute('aria-valuetext', percent.value);
    reveal();
  }
  function togglePlayback() {
    if (source.paused) source.play().catch(updateControls);
    else source.pause();
  }
  play.onclick = togglePlayback;
  mute.onclick = () => {
    if (!output.volume) {
      output.volume = lastVolume;
      output.muted = false;
    } else output.muted = !output.muted;
  };
  volume.oninput = () => {
    output.volume = Number(volume.value) / 100;
    output.muted = output.volume === 0;
    updateControls();
  };
  output.onvolumechange = () => {
    if (active !== session) return;
    updateControls();
    source.dispatchEvent(new Event('volumechange'));
  };
  doc.querySelector('#return').onclick = () => {
    window.focus();
    release(session);
  };
  doc.querySelector('#close').onclick = () => release(session);
  fullscreen.onclick = output.ondblclick = () => bridge.postMessage('fullscreen');
  function showWindowMode(event) {
    const full = event.data === 'fullscreen';
    doc.body.classList.toggle('fullscreen', full);
    doc.body.style.cursor = '';
    label(fullscreen, full ? 'Exit fullscreen' : 'Fullscreen', full ? '\uE73F' : '\uE740');
    reveal();
  }
  bridge.addEventListener('message', showWindowMode);
  listeners.signal.addEventListener('abort', () => {
    if (!popup.closed) bridge.removeEventListener('message', showWindowMode);
  });
  bridge.postMessage('state');
  doc.onkeydown = (event) => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Escape') bridge.postMessage('escape');
    if (event.key.toLowerCase() === 'f') bridge.postMessage('fullscreen');
    if (event.code === 'Space' && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      togglePlayback();
    }
    updateControls();
  };
  doc.onpointermove = (event) => {
    reveal();
    const edge = windowHandle(event, popup);
    doc.body.style.cursor = edge && edge !== 'move' ? edge + '-resize' : '';
  };
  doc.onpointerdown = (event) => {
    const handle = windowHandle(event, popup);
    if (event.button === 0 && handle) bridge.postMessage(handle);
  };
  doc.onfocusin = reveal;
  doc.onpointerleave = () => {
    if (!source.paused) doc.body.classList.add('idle');
  };
  for (const event of ['play', 'pause']) {
    source.addEventListener(event, updateControls, options);
  }
  updateControls();
  try {
    await output.play();
  } catch (error) {
    if (active !== session || popup.closed) return;
    if (error.name !== 'NotAllowedError') throw error;
    // A managed runtime may still require interaction inside this window.
    // Keep the picture running and let the user enable audio here.
    output.muted = true;
    await output.play();
    const enableSound = doc.createElement('button');
    enableSound.className = 'enable-sound';
    enableSound.textContent = 'Enable sound';
    enableSound.onclick = () => {
      output.muted = false;
    };
    output.addEventListener('volumechange', () => {
      if (!output.muted) enableSound.remove();
    });
    doc.body.append(enableSound);
  }
}

export function attachPopout(source, button, status, onModeChange) {
  source.disablePictureInPicture = true;
  function refresh() {
    const floating = active?.source === source;
    if (floating !== (button.getAttribute('aria-pressed') === 'true')) onModeChange(floating);
    button.textContent = floating ? 'Return' : 'Pop out';
    button.setAttribute('aria-pressed', String(floating));
    button.disabled = !floating && (!source.videoWidth || source.readyState < 2 || !!source.error);
    button.title = floating ? 'Return video to CornPop TV' : 'Open a resizable, always-on-top player';
  }
  for (const event of ['loadeddata', 'resize', 'emptied', 'error'])
    source.addEventListener(event, refresh);
  button.onclick = async () => {
    if (active?.source === source) return release(active);
    let stream, session;
    try {
      stream = source.captureStream();
      const [track] = stream.getVideoTracks();
      if (!track) throw new Error('No video track');
      // Switching multiview panes keeps the same monitor, size and fullscreen state.
      const popup =
        active && !active.popup.closed ? active.popup : window.open('about:blank', 'CornPopTVPlayer');
      if (!popup || popup.closed) throw new Error('Unable to open player');
      if (active) release(active, false);
      session = { source, stream, popup, refresh, listeners: new AbortController() };
      active = session;
      track.onended = () => release(session);
      session.closeTimer = setInterval(() => {
        if (popup.closed) release(session);
      }, 350);
      refresh();
      await showVideo(session);
    } catch {
      if (session && session !== active) return;
      if (session) release(session);
      else for (const track of stream?.getTracks() ?? []) track.stop();
      status('Could not open the floating player. Try again while the video is playing.', true);
    }
  };
  refresh();
}

window.addEventListener('pagehide', () => {
  if (active) release(active);
});
