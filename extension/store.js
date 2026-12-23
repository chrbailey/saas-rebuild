// The few things kept in this browser. Page scripts and content scripts cannot read them.
export const read = async (key, fallback = null) => (await chrome.storage.local.get(key))[key] ?? fallback;
export const write = (key, value) => chrome.storage.local.set({ [key]: value });
export const remove = (...keys) => chrome.storage.local.remove(keys);

export const scanKey = (host) => `scan:${host}`;
export const answersKey = (host) => `answers:${host}`;
export const filesKey = (host) => `staff-files:${host}`;
export const planKey = (host) => `plan:${host}`;
export const LOG = "log";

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
