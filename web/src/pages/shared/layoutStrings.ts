// The visible words the shell and Explore layout lane adds (menu button, chat icon button, the Explore store line on the demo door).
// They live here, not in strings.ts (the Landing lane owns that file). Each one is a ui_text contract request, listed in the lane report.
export const L = {
  menu: {
    /** Accessible name of the phone menu button; the same word is its tooltip. */
    label: 'Menu',
  },
  explore: {
    /** Accessible names (and tooltips) of the chat icon button, by what a press does. */
    chatHide: 'Hide the chat',
    chatShow: 'Show the chat',
    /** The same button, when Without AI is open: it hides the query panel, not a chat. */
    relateHide: 'Hide the query panel',
    relateShow: 'Show the query panel',
    /** FX0-T3: the same button while a question handed over is still being routed (no mode yet, so it names neither the chat nor the queries). */
    panelHide: 'Hide the panel',
    panelShow: 'Show the panel',
    /** The switch between the two ways to explore: the list's name and the two tab names (code ids ai and relate). */
    tabsLabel: 'How to explore',
    tabs: { ai: 'Ask', relate: 'Trace' },
    /** The side panel's left edge, a separator that resizes it (OWNER-1025): its accessible name. It has no visible text. */
    edge: 'Resize the side panel',
  },
  /** The phone bottom sheet on Explore (P1b). The opener shows the open mode; the sheet is named by the same words, so a reader knows which one opened. */
  sheet: {
    /** The opener's visible label and accessible name, by mode (code ids ai and relate). */
    opener: { ai: 'Ask', relate: 'Trace' },
    openerLabel: { ai: 'Open Ask', relate: 'Open Trace' },
    /** The sheet's name (its dialog title, read on open), by mode. */
    title: { ai: 'Ask', relate: 'Trace' },
    /** FX0-T3: the opener and the title while a question handed over is still being routed (no mode yet): they name the question, not a mode. */
    openerWait: 'Your question',
    openerLabelWait: 'Open your question',
    titleWait: 'Your question',
    /** The X in the sheet head. */
    close: 'Close',
    /** The handle is a button too: a single press does what a drag does (no drag needed). Named by what it does next. */
    taller: 'Make taller',
    shorter: 'Make shorter',
  },
  /** The bar a reload shows when a case was not saved before the page was left (OWNER-1025): it names the three choices, and each button says what it does. */
  unsaved: {
    label: 'Unsaved case',
    had: 'You had an unsaved case.',
    restore: 'Restore',
    save: 'Save as case',
    discard: 'Discard',
  },
  /** Save case (SAVE-CASE, owner ask #376): the button beside the chat toggle, the list of saved cases in this browser, and the one-line notices. */
  saveCase: {
    /** The button's label, and its tooltip. */
    save: 'Save case',
    saveTip: 'Save this view to open it again',
    fresh: 'New case',
    /** The name field that opens when Save case is pressed (Enter saves, Escape cancels), and its two buttons. */
    nameLabel: 'Name this case',
    nameSave: 'Save',
    nameCancel: 'Cancel',
    /** The list button's name and the list's name. */
    list: 'Saved cases',
    listEmpty: 'No saved cases yet. Press Save case to keep this view.',
    current: 'Current',
    /** Each row's remove button: its name says which row, its tooltip says what it does. */
    remove: 'Remove {name} from saved cases',
    removeTip: 'Remove',
    /** The one status line. */
    saved: 'Case saved. Open it from Saved cases to bring it back.',
    partial: 'Case saved with only the most recent part of the chat. Earlier messages are still in this chat.',
    chatTooLarge: 'This chat is too large to save as a case. Your chat is still open.',
    notKept: 'Remove a saved case to make room, then save again. This browser is full, so the case is only in the list until you close this page.',
    subjectNotKept: 'Case saved, but not the subject on the report. It opens Trace at its start, with the company list.',
    bad: 'That saved case could not be read, so Explore opened as usual.',
    stale: 'That saved case no longer matches this data, so Explore opened as usual.',
    cleared: 'Chat cleared.',
    undo: 'Undo',
  },
} as const;
