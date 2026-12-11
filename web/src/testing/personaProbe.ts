// Test helper (never imported by the app): an extra build entry that touches the persona registry, so a built bundle holds the
// Archie entry whenever the brand switch is on. The shell has no chat page yet, so nothing else reaches it.
import { chatPersona } from '../mascot/registry';

(globalThis as { __personaProbe?: unknown }).__personaProbe = chatPersona();
