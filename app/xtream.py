"""Xtream provider requests and validation. Credentials stay on the server."""
import json
import re
import urllib.parse as url
import urllib.request as net

ACTIONS = {'get_live_categories', 'get_live_streams', 'get_vod_categories',
           'get_vod_streams', 'get_series_categories', 'get_series',
           'get_series_info', 'get_short_epg'}


def normalize(value):
    value = value.strip()
    if '://' not in value:
        value = 'http://' + value
    parsed = url.urlsplit(value)
    if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Enter an HTTP or HTTPS provider URL, such as http://provider:8080.')
    if parsed.query or parsed.fragment:
        raise ValueError('Enter the server URL only, without a playlist or login query.')
    path = parsed.path.rstrip('/')
    if path.endswith(('/player_api.php', '/get.php')):
        path = path.rsplit('/', 1)[0]
    return url.urlunsplit((parsed.scheme, parsed.netloc, path, '', ''))


def upstream(address, headers=None):
    if url.urlsplit(address).scheme not in ('http', 'https'):
        raise ValueError('Unsupported stream URL.')
    return net.urlopen(net.Request(address, headers={
        'User-Agent': 'Mozilla/5.0 CornPopTV/1.0', 'Accept-Encoding': 'identity', **(headers or {})
    }), timeout=30)


def provider(session, action='', **params):
    query = dict(username=session['user'], password=session['password'], **params)
    if action:
        query['action'] = action
    with upstream(session['base'] + '/player_api.php?' + url.urlencode(query)) as response:
        raw = response.read(24 * 1024 * 1024 + 1)
    if len(raw) > 24 * 1024 * 1024:
        raise ValueError('Provider response is too large. Try another category.')
    try:
        return json.loads(raw)
    except (ValueError, UnicodeError):
        raise ValueError('The provider returned an invalid API response. Check the server URL.')



def authenticate(data, request):
    session = dict(base=normalize(data.get('server', '')), user=data.get('username', '').strip(),
                   password=data.get('password', ''), media={}, reverse={})
    if not session['user'] or not session['password']:
        raise ValueError('Enter your username and password.')
    result = request(session)
    info = result.get('user_info', {}) if isinstance(result, dict) else {}
    if str(info.get('auth')) != '1' or info.get('status', '').lower() not in ('', 'active'):
        raise ValueError('Login rejected or account inactive. Check your provider details.')
    return session, info.get('status', 'Active')


def catalog(session, data, request):
    action = data.get('action')
    if action not in ACTIONS:
        raise ValueError('Unknown catalog request.')
    params = {k: str(data[k]) for k in ('category_id', 'series_id', 'stream_id', 'limit') if k in data}
    result = request(session, action, **params)
    if isinstance(result, list) and action in ('get_live_streams', 'get_vod_streams', 'get_series'):
        fields = ('stream_id', 'series_id', 'name', 'category_id', 'container_extension',
                  'epg_channel_id', 'tvg_id')
        result = [{key: row[key] for key in fields if key in row}
                  for row in result if isinstance(row, dict)]
        if action == 'get_live_streams':
            session['epg_keys'] = {
                str(value).strip().lower() for row in result
                for value in (row.get('epg_channel_id'), row.get('tvg_id'), row.get('name'), row.get('stream_id'))
                if value
            }
    return result


def stream_address(session, data):
    kind = data.get('kind')
    stream_id = str(data.get('id', ''))
    ext = str(data.get('ext', 'm3u8'))
    if kind not in ('live', 'movie', 'series') or not stream_id.isdigit() or not re.fullmatch(r'[a-zA-Z0-9]{1,8}', ext):
        raise ValueError('Invalid stream selection.')
    return '/'.join([session['base'], kind, url.quote(session['user'], safe=''),
                        url.quote(session['password'], safe=''), stream_id + '.' + ext])
