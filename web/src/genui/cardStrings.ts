// The few words the new answer parts print themselves (OWNER-1041). They live apart from strings.ts on purpose: tests/test_voice.py insists that every
// value in strings.ts is also in contracts/ui_text.json, and that file belongs to the agent lane. When the contract holds these three, they move into
// strings.ts and this file goes. Plain English, short sentences. Names, reasons and questions come from the page, never from here.
export const CARD_TEXT = {
  /** Closes the flags part, always. A flag is a reason to look, never a finding of wrongdoing, and this data has no sanctions or PEP lists. */
  flagCaveat: 'Flags are signals to check, not proof of wrongdoing. This data holds no sanctions or PEP lists.',
  /** The word tag on a flag that is a weak signal (WEAK_FLAGS). Said in words and in the dashed edge, never in a colour. */
  weakSignal: 'Weak signal',
  /** The accessible name of a next-question chip. */
  askChip: 'Ask: {question}',
} as const;
