// Test-only (never imported by the app): the doors a page-side runtime file may not open. Moved here from protocol.test.ts (R1 W3, carry from
// the S2-W0 re-check) so index.test.ts can scan with it without importing a test file (which would run every test of that file again).
// A door is a wasm import, a worker, any network call, any storage, any dynamic code load.
export const BANNED = /relate-wasm|new Worker|\bfetch\s*\(|getDirectory|localStorage|sessionStorage|executeScript|importScripts|indexedDB|navigator\s*\.\s*storage|\bcaches\b|\bimport\s*\(|SharedWorker|XMLHttpRequest|WebSocket|sendBeacon|EventSource/;
/** The same doors, each on its own, so a scan can count them one by one (a global regex per door). */
export const DOORS: readonly { name: string; re: RegExp }[] = BANNED.source.split('|').map((s) => ({ name: s, re: new RegExp(s, 'g') }));
