// Small helpers for every part of the page.
export const $ = id => document.getElementById(id);
export const isAdmin = location.hostname === 'localhost'; // only serverpc itself may change travel mode and delete, Caddy refuses the rest

export async function call(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `${path}: ${res.status}`);
  return res.json();
}

let hide;
/** A short message at the bottom. content: text or an element. Errors stay longer. */
export function toast(content, { bad = false } = {}) {
  const el = $('toast');
  (document.querySelector('dialog[open]') ?? $('app')).append(el); // an open dialog covers everything outside it
  el.replaceChildren(content);
  el.classList.toggle('bad', bad);
  el.classList.add('on');
  clearTimeout(hide);
  hide = setTimeout(() => el.classList.remove('on'), bad ? 8000 : 3000);
}

export function toastError(err) {
  console.error(err);
  toast(err.message, { bad: true });
}

/** Opens a dialog; a tap next to it closes it. */
export function openSheet(dialog) {
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  dialog.showModal();
}
