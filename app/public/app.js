import { $, api } from './shared.js';
import { setProfile } from './catalog.js';
import { switchMode } from './library.js';
import { resetViewing } from './wall.js';
import { resetGuide } from './guide.js';

function openLogin() {
  if (!$('#loginDialog').open) $('#loginDialog').showModal();
}
for (const id of ['account', 'connectHero', 'connectEmpty']) $('#' + id).onclick = openLogin;
$('#closeLogin').onclick = () => $('#loginDialog').close();
$('#showPassword').onchange = (e) => {
  $('#password').type = e.target.checked ? 'text' : 'password';
};
$('#playlist').addEventListener('input', () => {
  try {
    const link = new URL($('#playlist').value.trim().replaceAll('\\&', '&'));
    if (!['http:', 'https:'].includes(link.protocol)) return;
    const username = link.searchParams.get('username'),
      password = link.searchParams.get('password');
    if (username && password) {
      $('#server').value = link.origin + link.pathname.replace(/\/(get|player_api)\.php\/?$/, '');
      $('#username').value = username;
      $('#password').value = password;
      $('#playlist').value = '';
      $('#loginError').textContent = 'Playlist details filled in. Click Connect provider.';
    }
  } catch {}
});

async function account(name, profile) {
  setProfile(name, profile);
  resetGuide();
  resetViewing(name);
  const connected = !!name;
  $('#accountText').textContent = name || 'Connect provider';
  $('#account').classList.toggle('connected', connected);
  $('#disconnect').hidden = !connected;
  $('#connectHero').hidden = connected;
  $('#connectEmpty').hidden = connected;
  $('#placeholder p').textContent = connected
    ? 'Pick something from your library and settle in.'
    : 'Connect your provider, pick a channel, and settle in.';

  await switchMode('live');
}
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('#loginSubmit').disabled = true;
  $('#loginSubmit').textContent = 'Connecting…';
  $('#loginError').textContent = '';
  try {
    const result = await api('login', {
      server: $('#server').value,
      username: $('#username').value,
      password: $('#password').value,
    });
    $('#password').value = '';
    $('#playlist').value = '';
    $('#loginDialog').close();
    await account(result.username, result.profile);
  } catch (error) {
    $('#loginError').textContent = error.message;
  } finally {
    $('#loginSubmit').disabled = false;
    $('#loginSubmit').textContent = 'Connect provider';
  }
};

$('#disconnect').onclick = async () => {
  try {
    await api('logout', {});
    $('#loginForm').reset();
    $('#password').type = 'password';
    $('#loginDialog').close();
    await account('');
  } catch (error) {
    $('#loginError').textContent = error.message;
  }
};

async function restore() {
  const submit = $('#loginSubmit');
  submit.disabled = true;
  try {
    const response = await fetch('/api/session');
    let session = await response.json();
    if (!session.connected) session = await api('restore', {});

    if (session.connected) await account(session.username, session.profile);
  } catch (error) {
    $('#catalogStatus').textContent = 'Could not reconnect. ' + error.message;
    $('#disconnect').hidden = false;
  } finally {
    submit.disabled = false;
  }
}

restore();
