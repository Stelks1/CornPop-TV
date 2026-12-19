import { api } from './shared.js';
import { attachPopout, closePopout, audioOutput } from './popout.js';
import { createClips } from './clips.js';

function bufferedSeconds(video) {
  for (let i = 0; i < video.buffered.length; i++) {
    const start = video.buffered.start(i),
      end = video.buffered.end(i);
    if (video.currentTime <= end && video.currentTime >= start - 0.5)
      return Math.max(0, end - Math.max(start, video.currentTime));
  }
  return 0;
}

export function createPlayer({ video, popout, message, description, onStarted }) {
  const clips = createClips(video, popout);
  let hls = null,
    tsPlayer = null,
    current = null,
    playVersion = 0;
  let bufferTimer = null,
    waitingTimer = null,
    transportWatchdog = null,
    fillingBuffer = false,
    hasPlayed = false;
  function status(text, error = false) {
    message.textContent = text;
    message.classList.toggle('error', error);
  }
  attachPopout(video, popout, status, (floating) => {
    if (hls) hls.capLevelToPlayerSize = !floating;
  });
  function cancelBufferWait() {
    clearInterval(bufferTimer);
    clearTimeout(waitingTimer);
    bufferTimer = waitingTimer = null;
    fillingBuffer = false;
  }

  function bufferBeforePlay(version, target, recovery = false) {
    if (version !== playVersion) return;
    cancelBufferWait();
    fillingBuffer = true;
    const began = performance.now();
    if (recovery) video.pause();
    const tick = () => {
      if (version !== playVersion || !current) {
        cancelBufferWait();
        return;
      }
      const seconds = bufferedSeconds(video);
      // Short provider playlists cannot hold the full target; use most of the
      // available window instead of waiting for an impossible buffer size.
      const details = hls?.levels[hls.currentLevel]?.details;
      const windowTarget =
        details?.live && details.totalduration > 0
          ? Math.min(target, Math.max(2, details.totalduration * 0.6))
          : target;
      const shortMovieReady =
        current.kind !== 'live' &&
        Number.isFinite(video.duration) &&
        video.duration > 0 &&
        video.duration - video.currentTime <= seconds + 0.2;
      const timedFallback = performance.now() - began >= 25000 && seconds >= 1;
      if (seconds >= windowTarget || shortMovieReady || timedFallback) {
        cancelBufferWait();
        video.play().catch(() => {
          if (version === playVersion) status('Press play in the video controls to start.');
        });
        return;
      }
      status(
        (recovery ? 'Refilling playback buffer' : 'Preparing smooth playback') +
          ' · ' +
          Math.floor(seconds) +
          ' seconds ready',
      );
    };
    bufferTimer = setInterval(tick, 250);
    tick();
  }
  function teardown() {
    closePopout(video);
    clips.begin(false);
    cancelBufferWait();
    clearTimeout(transportWatchdog);
    transportWatchdog = null;
    hasPlayed = false;
    if (tsPlayer) {
      tsPlayer.destroy();
      tsPlayer = null;
    }
    if (hls) {
      hls.destroy();
      hls = null;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function stop() {
    playVersion++;
    current = null;
    teardown();
    status('Ready when you are');
  }
  async function play(item, transport) {
    const version = ++playVersion;
    teardown();
    current = item;
    clips.begin(item.kind === 'live');
    status('Connecting to stream…');
    try {
      const useTs = item.kind === 'live' && transport === 'ts' && window.mpegts?.isSupported();
      if (description)
        description.textContent =
          item.kind !== 'live' ? 'On demand from your provider' : useTs ? 'Continuous MPEG-TS' : 'HLS';
      const result = await api('play', {
        kind: item.kind,
        id: item.id,
        ext: item.kind === 'live' ? (useTs ? 'ts' : 'm3u8') : item.ext,
      });
      if (version !== playVersion) return;

      const start = () =>
        video.play().catch(() => {
          if (version === playVersion) status('Press play in the video controls to start.');
        });
      if (useTs) {
        mpegts.LoggingControl.enableAll = false;
        tsPlayer = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: result.url },
          {
            enableWorker: false,
            enableStashBuffer: true,
            stashInitialSize: 1024 * 1024,
            liveBufferLatencyChasing: false,
            liveSync: false,
            lazyLoad: false,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 60,
            autoCleanupMinBackwardDuration: 30,
          },
        );
        const fallback = () => {
          if (version === playVersion) {
            status('Trying the HLS stream…');
            play(item, 'hls');
          }
        };
        tsPlayer.on(mpegts.Events.ERROR, () => queueMicrotask(fallback));
        tsPlayer.attachMediaElement(video);
        clips.watchTs(tsPlayer);
        tsPlayer.load();
        bufferBeforePlay(version, 15);
        transportWatchdog = setTimeout(() => {
          if (version === playVersion && !hasPlayed && bufferedSeconds(video) < 1) fallback();
        }, 35000);
      } else if ((item.kind === 'live' || /m3u8/i.test(item.ext)) && window.Hls && Hls.isSupported()) {
        hls = new Hls({
          lowLatencyMode: false,
          liveSyncDurationCount: 6,
          liveMaxLatencyDurationCount: 15,
          maxLiveSyncPlaybackRate: 1,
          maxBufferLength: 90,
          maxMaxBufferLength: 120,
          maxBufferSize: 96 * 1024 * 1024,
          backBufferLength: 30,
          startFragPrefetch: true,
          capLevelToPlayerSize: true,
          fragLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 20000,
              maxLoadTimeMs: 60000,
              timeoutRetry: { maxNumRetry: 4, retryDelayMs: 1000, maxRetryDelayMs: 4000 },
              errorRetry: { maxNumRetry: 6, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
            },
          },
        });
        if (item.kind === 'live') clips.watchHls(hls);
        hls.loadSource(result.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () =>
          bufferBeforePlay(version, item.kind === 'live' ? 15 : 8),
        );
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal && version === playVersion) {
            cancelBufferWait();
            status(
              data.type === Hls.ErrorTypes.MEDIA_ERROR
                ? 'The player cannot decode this stream. Try another channel.'
                : 'The provider stream stopped responding. Retry or try another channel.',
              true,
            );
            if (hls) {
              hls.destroy();
              hls = null;
            }
          }
        });
      } else if (item.kind === 'live' && !video.canPlayType('application/vnd.apple.mpegurl')) {
        status('HLS playback is unavailable on this device.', true);
      } else {
        video.src = result.url;
        start();
      }
    } catch (error) {
      if (version === playVersion) status(error.message, true);
    }
  }

  video.onplaying = () => {
    if (!current) return;
    if (!hasPlayed) onStarted(current);
    hasPlayed = true;
    clearTimeout(transportWatchdog);
    cancelBufferWait();
    status(current.kind === 'live' ? 'Playing live' : 'Playing');
  };
  video.onwaiting = () => {
    if (!current || fillingBuffer) return;
    status('Buffering…');
    clearTimeout(waitingTimer);
    const version = playVersion;
    waitingTimer = setTimeout(() => {
      if (
        version === playVersion &&
        current &&
        hasPlayed &&
        !fillingBuffer &&
        (hls || tsPlayer) &&
        video.readyState < 3
      )
        bufferBeforePlay(version, 10, true);
    }, 1500);
  };
  video.onpause = () => {
    if (current && !fillingBuffer) {
      cancelBufferWait();
      status('Paused');
    }
  };
  video.onplay = () => {
    if (fillingBuffer) cancelBufferWait();
  };
  video.onerror = () => {
    if (current) status('This stream is unavailable or uses an unsupported format.', true);
  };
  video.onended = () => status('Playback ended');

  return {
    video,
    get output() {
      return audioOutput(video);
    },
    play,
    stop,
    get current() {
      return current;
    },
  };
}
