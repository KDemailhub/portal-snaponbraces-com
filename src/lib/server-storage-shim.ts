// The server runtime exposes a `localStorage` that throws when read. Some
// libraries (email styling) probe it at load time, which crashed every page.
// On the server there is no browser storage, so make it plainly absent.
if (typeof document === "undefined") {
  try {
    Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true });
  } catch { /* leave as is */ }
}
export {};
