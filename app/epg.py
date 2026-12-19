"""Read an Xtream XMLTV feed incrementally, keeping one day of searchable titles."""
from datetime import datetime
from functools import lru_cache
import gzip
import io
import re
import time
from urllib.parse import urlencode
from xml.parsers import expat


@lru_cache(maxsize=8192)
def timestamp(raw):
    match = re.fullmatch(r'(\d{12}(?:\d{2})?)\s*(Z|[+-]\d{2}:?\d{2})?', raw.strip())
    if not match:
        return 0
    value, zone = match.groups()
    try:
        dt = datetime.fromisoformat(value[:4] + '-' + value[4:6] + '-' + value[6:8] +
                                    'T' + value[8:10] + ':' + value[10:12] + ':' +
                                    (value[12:] or '00') +
                                    ('+00:00' if not zone or zone == 'Z' else zone[:3] + ':' + zone[-2:]))
        return int(dt.timestamp())
    except ValueError:
        return 0


def parse_feed(stream, keys, now):
    channels, aliases, schedules = {}, {}, {}
    deadline = time.monotonic() + 150
    count = size = 0
    channel = program = capture = None
    value = ''
    parser = expat.ParserCreate()
    parser.buffer_text = True

    def reject(*_):
        raise ValueError('Unsupported XML entity')

    def start(tag, attrs):
        nonlocal channel, program, capture, value
        if tag == 'channel':
            channel = attrs.get('id', '').strip().lower()
        elif tag == 'display-name' and channel:
            capture, value = tag, ''
        elif tag == 'programme':
            key = attrs.get('channel', '').strip().lower()
            if key and (key in keys or key in channels):
                end = timestamp(attrs.get('stop', ''))
                if end > now:
                    begin = timestamp(attrs.get('start', ''))
                    if 0 < begin < end and begin < now + 26 * 3600:
                        program = (key, begin, end)
        elif tag == 'title' and program:
            capture, value = tag, ''

    def content(text):
        nonlocal value
        if capture and len(value) < 512:
            value += text[:512 - len(value)]

    def finish(tag):
        nonlocal channel, program, capture, count
        if tag == 'channel':
            channel = None
        elif tag == 'programme':
            program = None
        if tag != capture:
            return
        capture = None
        text = value.strip()
        if tag == 'display-name' and text.lower() in keys:
            channels[channel] = True
            aliases.setdefault(text.lower(), channel)
        elif tag == 'title' and program and text:
            key, begin, end = program
            program = None
            count += 1
            if count > 500000:
                raise ValueError('Guide too large')
            schedules.setdefault(key, []).append((begin, end, text))

    parser.EntityDeclHandler = parser.ExternalEntityRefHandler = reject
    parser.StartElementHandler, parser.EndElementHandler = start, finish
    parser.CharacterDataHandler = content
    while True:
        block = stream.read(65536)
        size += len(block)
        if size > 768 * 1024 * 1024 or time.monotonic() > deadline:
            raise ValueError('Guide download limit exceeded')
        parser.Parse(block, not block)
        if not block:
            break
    if not schedules:
        raise ValueError('No matching listings')
    for entries in schedules.values():
        entries.sort()
    return {'schedules': schedules, 'aliases': aliases}


def guide_feed(session, upstream):
    keys = session.get('epg_keys', set())
    if not keys:
        raise ValueError('No channels')
    query = urlencode({'username': session['user'], 'password': session['password']})
    with upstream(session['base'] + '/xmltv.php?' + query, {'Accept-Encoding': 'gzip'}) as response:
        with io.BufferedReader(response) as source:
            if source.peek(2).startswith(b'\x1f\x8b'):
                with gzip.GzipFile(fileobj=source) as decoded:
                    return parse_feed(decoded, keys, int(time.time()))
            return parse_feed(source, keys, int(time.time()))
