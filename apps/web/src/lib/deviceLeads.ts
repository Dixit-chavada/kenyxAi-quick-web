// The leads this device saved through the Quick lead link. Only the keys the server gave for them are
// kept (src/services/device-leads.ts of the API), never a name or number: the server shows what they open,
// and nothing once the link is replaced or disabled.

const STORE = 'kenyx.device-leads';
/** As many as the page shows */
export const SAVED_SHOWN = 50;
export const DEVICE_LEADS = ['device-leads'];

/** For a browser that refuses storage: as long as the page is open */
let memory: string[] = [];

function read(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return memory;
  }
}
function write(keys: string[]) {
  memory = keys.slice(0, SAVED_SHOWN);
  try {
    if (memory.length) localStorage.setItem(STORE, JSON.stringify(memory));
    else localStorage.removeItem(STORE);
  } catch {
    // Private windows may refuse storage.
  }
}

export const deviceKeys = {
  /** Newest first */
  all: read,
  add: (key: string | undefined) => {
    if (key) write([key, ...read()]);
  },
  /** The key of a lead changes when the lead does */
  replace: (old: string, key: string) => write(read().map((k) => (k === old ? key : k))),
  remove: (key: string) => write(read().filter((k) => k !== key)),
  /** What the server answered for `asked`; leads saved meanwhile stay in front */
  refresh: (asked: string[], keys: string[]) => write([...read().filter((k) => !asked.includes(k)), ...keys]),
  clear: () => write([]),
};
