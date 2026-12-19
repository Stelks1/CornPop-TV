// Both live players already generate fragmented MP4 for WebView2. Keep the
// compressed samples and rebuild the MP4 index only when the viewer saves.
const ascii = (s) => new TextEncoder().encode(s);
const tag = (a, p) => String.fromCharCode(...a.subarray(p, p + 4));
const view = (a) => new DataView(a.buffer, a.byteOffset, a.length);
const read = (a, p) => view(a).getUint32(p);
function boxes(a, type) {
  const list = [];
  for (let p = 0; p + 8 <= a.length; ) {
    let n = read(a, p) || a.length - p;
    if (n < 8 || n > a.length - p) throw new Error('Unsupported MP4 box');
    if (tag(a, p + 4) === type) list.push(a.subarray(p, p + n));
    p += n;
  }
  return list;
}
const child = (a, type) => boxes(a.subarray(8), type)[0];
function initTracks(moov) {
  const defaults = new Map();
  for (const trex of boxes(child(moov, 'mvex')?.subarray(8) || new Uint8Array(), 'trex'))
    defaults.set(read(trex, 12), trex);
  const tracks = [];
  for (const trak of boxes(moov.subarray(8), 'trak')) {
    const mdia = child(trak, 'mdia'),
      mdhd = child(mdia, 'mdhd');
    const type = tag(child(mdia, 'hdlr'), 16);
    if (type !== 'vide' && type !== 'soun') continue;
    const tkhd = child(trak, 'tkhd');
    const id = read(tkhd, tkhd[8] ? 28 : 20);
    const stsd = child(child(child(mdia, 'minf'), 'stbl'), 'stsd').slice();
    const scale = read(mdhd, mdhd[8] ? 28 : 20);
    if (
      !scale ||
      !['avc1', 'avc3', 'hvc1', 'hev1', 'mp4a', 'ac-3', 'ec-3', 'Opus', 'av01', 'vp09'].includes(
        tag(stsd, 20),
      )
    )
      continue;
    const trex = defaults.get(id);
    tracks.push({
      id,
      type,
      scale,
      stsd,
      dimensions: tkhd.slice(-8),
      duration: trex && read(trex, 20),
      size: trex && read(trex, 24),
      flags: trex && read(trex, 28),
    });
  }
  return tracks;
}

function samples(fragment, base, traf, track) {
  const header = child(traf, 'tfhd'),
    flags = read(header, 8);
  const clock = child(traf, 'tfdt');
  let dts = clock[8] ? Number(view(clock).getBigUint64(12)) : read(clock, 12);
  let p = 16;
  if (flags & 1) throw new Error('Absolute fragment offset');
  if (flags & 2) p += 4;
  const take = () => {
    p += 4;
    return read(header, p - 4);
  };
  const duration = flags & 8 ? take() : track.duration;
  const size = flags & 16 ? take() : track.size;
  const defaults = flags & 32 ? take() : track.flags;
  const frames = [];
  let pos;
  for (const run of boxes(traf.subarray(8), 'trun')) {
    const v = view(run),
      options = read(run, 8),
      count = read(run, 12);
    let i = 16;
    const next = () => {
      i += 4;
      return v.getUint32(i - 4);
    };
    if (options & 1) pos = base + (next() | 0);
    const first = options & 4 ? next() : defaults;
    if (count > 65536 || !(pos >= 0)) throw new Error('Invalid sample table');
    for (let j = 0; j < count; j++) {
      const ticks = options & 256 ? next() : duration;
      const bytes = options & 512 ? next() : size;
      const flag = options & 1024 ? next() : j === 0 ? first : defaults;
      const offset = options & 2048 ? next() : 0;
      const cts = run[8] ? offset | 0 : offset;
      if (!ticks || !bytes || pos + bytes > fragment.length) throw new Error('Incomplete fragment');
      frames.push({
        dts,
        cts,
        ticks,
        sync: !(flag & 65536),
        data: fragment.subarray(pos, pos + bytes),
      });
      pos += bytes;
      dts += ticks;
    }
  }
  return frames;
}

// Separate audio/video source buffers may use the same track ID.
export class ClipBuffer {
  sources = new Map();
  tracks = new Map();
  queue = [];
  bytes = 0;
  append(source, data, now) {
    const a = data instanceof Uint8Array ? data : new Uint8Array(data);
    for (const moov of boxes(a, 'moov')) {
      const map = new Map();
      for (const info of initTracks(moov)) {
        let t = this.tracks.get(info.type);
        if (
          !t ||
          t.scale !== info.scale ||
          t.stsd.length !== info.stsd.length ||
          t.stsd.some((b, i) => b !== info.stsd[i])
        ) {
          t = { ...info };
          this.tracks.set(info.type, t);
        }
        map.set(info.id, { ...info, track: t });
      }
      this.sources.set(source, map);
    }
    const parts = [];
    let end = 0;
    for (const moof of boxes(a, 'moof')) {
      for (const traf of boxes(moof.subarray(8), 'traf')) {
        const info = this.sources.get(source)?.get(read(child(traf, 'tfhd'), 12));
        if (!info) continue;
        const frames = samples(a, moof.byteOffset - a.byteOffset, traf, info);
        if (!frames.length) continue;
        const last = frames.at(-1);
        end = Math.max(end, (last.dts + last.ticks) / info.scale);
        parts.push({ track: info.track, frames });
      }
    }
    if (!parts.length) return;
    const bytes = a.buffer.byteLength;
    this.queue.push({ parts, end, bytes });
    this.bytes += bytes;
    // Keep keyframe preroll as well as data buffered ahead of playback.
    while (
      this.queue.length &&
      (this.queue[0].end < now - 45 || this.bytes > 160 * 1024 * 1024 || this.queue.length > 8192)
    )
      this.bytes -= this.queue.shift().bytes;
  }
  clip(start, end) {
    const groups = new Map();
    for (const { parts } of this.queue)
      for (const { track, frames } of parts) {
        if (!groups.has(track)) groups.set(track, new Map());
        const group = groups.get(track);
        for (const f of frames) if (f.dts / track.scale < end) group.set(f.dts, f);
      }
    const tracks = [];
    for (const type of ['vide', 'soun']) {
      // Never join incompatible codecs or bridge a discontinuity.
      let selected;
      for (const [t, group] of groups) {
        if (t.type !== type || !group.size) continue;
        const frames = Array.from(group.values()).sort((a, b) => a.dts - b.dts);
        const last = frames.at(-1);
        const tail = (last.dts + last.ticks) / t.scale;
        if (tail < end - 0.5 || (selected && tail < selected.tail)) continue;
        let i = frames.length - 1;
        for (; i > 0; i--) {
          const prev = frames[i - 1];
          if (Math.abs(frames[i].dts - prev.dts - prev.ticks) > t.scale * 0.25) break;
          if (frames[i].sync && (frames[i].dts + frames[i].cts) / t.scale <= start) break;
        }
        while (i < frames.length && !frames[i].sync) i++;
        if (i < frames.length) selected = { ...t, tail, frames: frames.slice(i) };
      }
      if (!selected) {
        if (type === 'vide' || this.tracks.has(type))
          throw new Error('Clip unavailable. Try again after more live playback.');
        continue;
      }
      const f = selected.frames[0];
      start = Math.max(start, (f.dts + f.cts) / selected.scale);
      tracks.push(selected);
    }
    if (end - start < 0.5) throw new Error('Wait for a few seconds of live video.');
    return { blob: movie(tracks, start, end), seconds: Math.round(end - start) };
  }
}

// Write a conventional, seekable MP4. An edit list hides the video frames
// decoded from the preceding keyframe up to the requested start time.
function words(...values) {
  const data = new Uint8Array(values.length * 4),
    v = view(data);
  values.forEach((x, i) => v.setUint32(i * 4, x));
  return data;
}
function box(name, ...parts) {
  const n = 8 + parts.reduce((sum, a) => sum + a.length, 0);
  const data = new Uint8Array(n);
  data.set(words(n));
  data.set(ascii(name), 4);
  let p = 8;
  for (const part of parts) {
    data.set(part, p);
    p += part.length;
  }
  return data;
}
const matrix = words(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);
function runs(values) {
  const entries = [];
  for (const value of values) {
    if (entries.at(-1) === value) entries[entries.length - 2]++;
    else entries.push(1, value);
  }
  return words(entries.length / 2, ...entries);
}
// mpegts.js uses a browser compatibility setting for stereo AAC. It signals
// HE-AAC even when the extension and core rates are identical. A file decoder
// can interpret that as 2x upsampling. Only rewrite that specific descriptor
// on export, keeping real HE-AAC and the player's source buffers intact.
function fileAudio(t) {
  const { stsd, scale, frames } = t;
  if (tag(stsd, 20) !== 'mp4a' || scale !== 1000 || stsd.length < 64) return t;
  const rate = view(stsd).getUint16(48);
  const channels = view(stsd).getUint16(40);
  const esds = stsd.subarray(52);
  if (
    tag(esds, 4) !== 'esds' ||
    esds.length !== 41 ||
    esds[12] !== 3 ||
    esds[13] !== 27 ||
    esds[16] !== 0 ||
    esds[17] !== 4 ||
    esds[18] !== 19 ||
    esds[19] !== 0x40 ||
    esds[32] !== 5 ||
    esds[33] !== 4
  )
    return t;
  const config = read(esds, 34);
  const index = (config >>> 23) & 15;
  const extension = (config >>> 15) & 15;
  if (
    config >>> 27 !== 5 ||
    index !== extension ||
    ((config >>> 19) & 15) !== channels ||
    (config & 0x7fff) !== 2 << 10 ||
    [96000, 88200, 64000, 48000, 44100, 32000][index] !== rate
  )
    return t;

  // Replace the four-byte AudioSpecificConfig with two-byte AAC-LC and
  // update the containing descriptor and MP4 box sizes.
  const desc = esds.slice(0, -2);
  view(desc).setUint32(0, desc.length);
  desc[13] -= 2;
  desc[18] -= 2;
  desc[33] = 2;
  view(desc).setUint16(34, (2 << 11) | (index << 7) | (channels << 3));
  desc.set(esds.subarray(38), 36);
  const entry = box('mp4a', stsd.subarray(24, 52), desc);
  const normalized = { ...t, stsd: box('stsd', stsd.subarray(8, 16), entry) };

  // Restore the sample clock instead of alternating 21/22 ms frame lengths.
  // Preserve actual gaps if this isn't a continuous run of 1024-sample frames.
  const base = frames[0].dts;
  const contiguous = frames.every((f, i) => Math.abs(f.dts - base - (i * 1024 * scale) / rate) < 2);
  if (!contiguous) return normalized;
  const first = Math.round((base * rate) / scale);
  normalized.scale = rate;
  normalized.frames = frames.map((f, i) => ({ ...f, dts: first + i * 1024, ticks: 1024 }));
  return normalized;
}
function trackBox(t, id, start, duration) {
  const { frames, scale, type } = t,
    video = type === 'vide';
  const ticks = frames.map((f, i) => (frames[i + 1] ? frames[i + 1].dts - f.dts : f.ticks));
  const mediaTime = Math.max(0, Math.round(start * scale) - frames[0].dts);
  const tkhd = box(
    'tkhd',
    words(7, 0, 0, id, 0, duration, 0, 0, 0, video ? 0 : 0x01000000),
    matrix,
    t.dimensions,
  );
  const edts = box('edts', box('elst', words(0, 1, duration, mediaTime, 65536)));
  const mdhd = box(
    'mdhd',
    words(
      0,
      0,
      0,
      scale,
      ticks.reduce((a, b) => a + b, 0),
      0x55c40000,
    ),
  );
  const hdlr = box('hdlr', words(0, 0), ascii(type), new Uint8Array(13));
  const header = video ? box('vmhd', words(1, 0, 0)) : box('smhd', words(0, 0));
  const dinf = box('dinf', box('dref', words(0, 1), box('url ', words(1))));
  const tables = [t.stsd, box('stts', words(0), runs(ticks))];
  if (video) {
    const keys = frames.flatMap((f, i) => (f.sync ? [i + 1] : []));
    tables.push(box('stss', words(0, keys.length, ...keys)));
    const offsets = frames.map((f) => f.cts);
    if (offsets.some((x) => x))
      tables.push(box('ctts', words(offsets.some((x) => x < 0) ? 0x1000000 : 0), runs(offsets)));
  }
  tables.push(
    box('stsc', words(0, 1, 1, 1, 1)),
    box('stsz', words(0, 0, frames.length, ...frames.map((f) => f.data.length))),
    box('stco', words(0, frames.length, ...frames.map((f) => f.position))),
  );
  return box(
    'trak',
    tkhd,
    edts,
    box('mdia', mdhd, hdlr, box('minf', header, dinf, box('stbl', ...tables))),
  );
}
function movie(tracks, start, end) {
  tracks = tracks.map((t) => (t.type === 'soun' ? fileAudio(t) : t));
  const duration = Math.round((end - start) * 1000);
  const ftyp = box('ftyp', ascii('isom'), words(512), ascii('isomiso2mp41'));
  const mvhd = box(
    'mvhd',
    words(0, 0, 0, 1000, duration, 65536, 0x01000000, 0, 0),
    matrix,
    new Uint8Array(24),
    words(tracks.length + 1),
  );
  const ordered = tracks
    .flatMap((t) => t.frames.map((frame) => ({ frame, time: frame.dts / t.scale })))
    .sort((a, b) => a.time - b.time);
  let pos = ftyp.length + 8;
  for (const { frame } of ordered) {
    frame.position = pos;
    pos += frame.data.length;
  }
  const moov = box('moov', mvhd, ...tracks.map((t, i) => trackBox(t, i + 1, start, duration)));
  return new Blob(
    [ftyp, words(pos - ftyp.length), ascii('mdat'), ...ordered.map((x) => x.frame.data), moov],
    { type: 'video/mp4' },
  );
}
