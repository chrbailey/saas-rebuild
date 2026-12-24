// The few things kept in this browser. Page scripts and content scripts cannot read them.
export const read = async (key, fallback = null) => (await chrome.storage.local.get(key))[key] ?? fallback;
export const write = (key, value) => chrome.storage.local.set({ [key]: value });
/** Change a saved value, starting from its latest copy. Two windows take turns, so neither undoes the other. */
export const update = (key, fallback, work) => navigator.locks.request(key, async () => write(key, work(await read(key, fallback))));
export const remove = (...keys) => chrome.storage.local.remove(keys);

export const scanKey = (host) => `scan:${host}`;
export const answersKey = (host) => `answers:${host}`;
export const filesKey = (host) => `staff-files:${host}`;
export const planKey = (host) => `plan:${host}`;
export const LOG = "log";
const linksKey = (host) => `links:${host}`;
const namesKey = (host) => `names:${host}`;

// An address or a menu name can hold a customer's or a person's name. Both stay in
// this browser's memory until it closes; the saved scan holds neither.
// `moves` lists pages whose key changed, so that an answer given earlier stays with its page.
export async function saveScan(scan, names = {}, moves = []) {
  const { host } = scan.scope;
  if (moves.length) await update(answersKey(host), {}, (answers) => {
    for (const [from, to] of moves) if (from in answers) { answers[to] ??= answers[from]; delete answers[from]; }
    return answers;
  });
  await chrome.storage.session.set({ [linksKey(host)]: Object.fromEntries(scan.queue.map((item) => [item.key || "", item.href])), [namesKey(host)]: names });
  await write(scanKey(host), { ...scan, queue: scan.queue.map((item) => ({ ...item, href: null })) });
}
export async function loadScan(host) {
  const scan = await read(scanKey(host));
  if (!scan) return { scan: null, names: {} };
  const held = await chrome.storage.session.get([linksKey(host), namesKey(host)]);
  const links = held[linksKey(host)] || {};
  return { scan: { ...scan, queue: scan.queue.map((item) => ({ ...item, href: links[item.key || ""] || null })) }, names: held[namesKey(host)] || {} };
}
export async function forgetScan(host) {
  await chrome.storage.session.remove([linksKey(host), namesKey(host)]);
  await remove(scanKey(host), answersKey(host), filesKey(host), planKey(host));
}

/** "app.hubspot.com" -> "hubspot.com"; null for an address with no public suffix. */
export async function registrable(host) {
  try { return (await chrome.publicSuffix.getDomain(host.split(":")[0])) || null; } catch { return null; }
}

export async function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function pickFiles({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json", multiple });
    input.addEventListener("change", async () => resolve(await Promise.all([...input.files].map((f) => f.text()))));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}
