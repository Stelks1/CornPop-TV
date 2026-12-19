export const $ = (selector) => document.querySelector(selector);
export function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
export async function api(path, data) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CornPop-TV': '1' },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed. Please try again.');
  return result;
}

export function itemKey(item) {
  return item.kind + ':' + item.id;
}

// Older builds used different prefixes on this private WebView origin.
// Keep the account suffix intact and never replace an existing preference.
export function viewingKey(suffix) {
  const key = 'cornpop-' + suffix;
  try {
    if (localStorage.getItem(key) === null) {
      const old = Object.keys(localStorage).find(name =>
        name.slice(name.indexOf('-')) === '-' + suffix && /^[a-z]+-/.test(name));
      if (old) {
        localStorage.setItem(key, localStorage.getItem(old));
        localStorage.removeItem(old);
      }
    }
  } catch {}
  return key;
}

export function readSetting(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveSetting(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
