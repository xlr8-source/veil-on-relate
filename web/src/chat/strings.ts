// Words of the chat panel. Plain English, short sentences, no em dash. The allowance line is a slot: S3w owns its wording and
// its counter (the cap is read from the contract, the used count is a prop, with a fixture value until S3w lands).
// Every string here is a contract request for contracts/ui_text.json (listed in the S3e report); S1r owns that file for now.
import uiText from '../../../contracts/ui_text.json';
import { RELATE_LINE } from '../agent/strings';
import { PRODUCT_NAME } from '../contracts/product';

export const CAP: number = uiText.quota.cap;
/** A placeholder for the allowance prop. It is never shown: Explore passes showAllowance={false} (no real question count exists), so Ask draws no meter and no "N of 50 today". */
export const ALLOWANCE_FIXTURE = { used: 12, cap: CAP } as const;

const noKeyOptions = 'Pick a worked example below, switch to Trace, or open Insights.';

export const S = {
  panel: 'Chat',
  welcome: 'Ask about a company or its owners. Type your question, or press the mic and say it.',
  // Used when the browser has no speech engine and no mic is drawn (S3e re-check SF1). A contract request for ui_text.json.
  welcomeTyped: 'Ask about a company or its owners. Type your question.',
  thread: 'Conversation',
  tryAsking: 'Try asking',
  fieldLabel: 'Ask a question',
  placeholder: 'Ask about a company or its owners',
  listeningPlaceholder: 'Listening',
  mic: 'Speak your question',
  // Orbit ruling O1: exact wording. Owner REVIEW 1 (RV11): no longer a line under the field. It is the body of the popover that rises from the mic
  // button on the first press, before the mic turns on.
  voiceNote: "Voice uses your browser's speech service, which sends your audio to its provider (Google in Chrome).",
  voiceTitle: 'Turn on voice?',
  voiceOn: 'Turn on',
  voiceCancel: 'Cancel',
  send: 'Send',
  // The skeleton row's word for a screen reader while the answer is on its way. It claims nothing about where the answer comes from.
  thinking: 'Thinking about your question.',
  // After the first answer "Try asking" folds to one row; these open and close the rest.
  moreChips: 'More',
  fewerChips: 'Fewer',
  you: 'You asked',
  // Where no AI is connected (the fixture door, and the unknown door until Health says otherwise): G1b modes design section 1. No word claims an
  // agent, a model or a Relate run (rulings G15, G18, T6).
  // Owner ruling RV31: the With AI tab must not say "No AI". True until S2's live agent lands (it is not here yet), not self-contradicting.
  // The intro line of the With AI panel, and the words in its disabled field. The Without AI panel keeps its own copy (relate/).
  // Orbit FX0 MUST-2 wording (19 Nov): both replay files are hand-written fixtures (model "fixture", 0 tokens), so nothing here may say or
  // imply the AI produced them: they are "worked examples", and "Live questions arrive with Relate in your tab" is dropped (not true today).
  // workedExamples.test.ts fails while a replay file is a fixture and any page string says recorded or AI runs.
  // P10: the ways forward are the key card below this line (KEY_CARD), so the line itself says only what the examples are.
  // OWNER-1013 (owner #1013): one true sentence about what the examples are. The old second sentence, which said the tab makes no AI call, was true and
  // read as fake, so it is gone; what to do next is the gate's (KEY_GATE.line and the command under it).
  noAiWelcome: 'Worked examples show what an AI answer looks like.',
  // The key clause (KEY_GATE.askOwn) is added only where a key can be added: a build with no key store (a hosted build) says no word of a key.
  noAiNotice: `That question is not one of the worked examples. ${noKeyOptions}`,
  // points to the other tab: there each question shows its fixed query (M2 ticket, landed at M4)
  // OWNER-1013: says what Ask takes, not that something is not run. Both notices stay true: with no key Ask answers plain questions, and typed Cypher is shown in Trace.
  cypherNotice: 'Ask takes plain questions, not typed Cypher. Trace shows the fixed Cypher query for each question.',
  // WOA-WORDING reconcile (Orbit, 20 Nov): Orbit's words, true once Relate runs Trace's queries (modeHead.ts traceRuns), and only then
  cypherNoticeRuns: 'Ask takes plain questions, not typed Cypher. Trace shows the Cypher it runs.',
  examplesLabel: 'Worked examples',
  // OWNER-1034 B: the list of recorded answers in the thread (pages/explore/recordedExamples.ts)
  recordedHeading: 'Recorded answers',
  exampleKicker: 'Worked example',
  exampleFallback: 'Worked example · Recorded in Relate (tab unavailable)',
  failed: 'I could not get an answer. Try again in a moment.',
  cypherFailed: 'I read that as Cypher and it did not run. Ask it in plain words, or fix the query.',
  answered: 'Answer ready.',
  tooLong: 'That query is too long. Keep it to 2,000 characters or fewer.',
  limitReached: 'Daily limit reached. It resets tomorrow.',
  // A 429 from the live door (AI-T1): the line said once when the field opens again (busyWait, below, is the field's words while it is locked).
  busyDone: 'You can ask again now.',
  micBlocked: 'The microphone is blocked. Allow it in your browser, or type your question.',
  micUnavailable: 'Voice is not available right now. Type your question instead.',
  heardNothing: 'I did not hear anything. Press the mic to try again, or type.',
} as const;

/**
 * OWNER-1034 part B: the label on the answer turn of a recorded example (pages/explore/recordedExamples.ts). The owner's words, after "Worked example": the answer is
 * a recording, and the way to ask your own question is your own key. Where no key can be added (a hosted build, which says no word of a key, RV31) it says only
 * that the answer is recorded. These are real recordings of the model (model and date in src/fixtures/demo-recorded.json), so workedExamples.test.ts lets exactly
 * these words through its "no recorded AI answers" guard, and only while that file names the model and the date, holds the recorded answers, and ties each of them to a turn of the run (its turn id).
 */
export const RECORDED_LABEL = 'a recorded answer; add your own API key to ask your own question';
export const RECORDED_PLAIN = 'a recorded answer';
export const recordedKicker = (keyCanBeAdded: boolean): string => `${S.exampleKicker} · ${keyCanBeAdded ? RECORDED_LABEL : RECORDED_PLAIN}`;

export const KEY_CARD = {
  label: 'Other ways to explore',
  trace: 'Open Trace',
  insights: 'Open Insights',
} as const;

/**
 * AI-KEY-954 (owner #954, #955): "first explain that the chat needs an AI key, then how to set it up." With no key the field is gone and
 * these take its place: the worked examples, then (OWNER-1015) the shell route first, a line and one command to copy (README Keys, make ai-dev), and last the Add button. The
 * dialog is three lines at most: where to get a key, the paste field, and what happens to the key. The key stays in this tab
 * (agent/keyStore.ts) and goes only to Anthropic (agent/browserClient.ts); Forget key removes it.
 */
export const KEY_GATE = {
  // OWNER-1015 (owner #1014, #1015): the gate leads with the shell route, simple enough to do by hand: this line, then one command to copy, then where the
  // steps are. The command is the one README Keys prints (keyGateReadme.test.ts pins both, and that every command in the steps exists).
  line: 'Run Ask locally with your own AI key.',
  command: 'ANTHROPIC_API_KEY=your-key make ai-dev',
  // the command starts the door only: the page that uses it is a second command (README Keys step 3), so the gate says so and does not stop at the door.
  // The README is named as plain text in code style, never a link (owner #1016: the UI links to no repo file), so the path is its own piece.
  selfBefore: 'Then start the page in a second shell. All steps are in ',
  selfPath: 'README.md',
  selfAfter: ' (section Keys).',
  // the smaller option, after the command: paste a key in this tab (the button beside it is the same words as the dialog's title)
  or: 'Or add your key in this tab.',
  // a build with no key store (a hosted build) has no way to add a key, so its gate says only this (RV31's old words)
  pick: 'Pick a worked example.',
  // the end of the notice for a question no worked example holds, where a key can be added
  askOwn: 'Add your AI key to ask your own questions.',
  // the turn that ended on the visitor's own account having no credit (their bill, not the site's budget)
  noCredit: 'Your Anthropic account has no credit. Add credit in the Anthropic console, then add your AI key again, or Forget key.',
  add: 'Add your AI key',
  on: 'Your AI key is on for this tab.',
  forget: 'Forget key',
  title: 'Add your AI key',
  getBefore: 'Get a key from the ',
  getLink: 'Anthropic console',
  getAfter: ', then paste it here.',
  consoleUrl: 'https://console.anthropic.com/settings/keys',
  field: 'Anthropic API key',
  keep: 'Your tab sends the key only to Anthropic. Calls are billed to your Anthropic account. Your key stays in this tab until you close it or choose Forget key.',
  save: 'Save key',
  cancel: 'Cancel',
  invalid: 'Paste the whole key, with no spaces.',
  refused: 'That key did not work. Check it and paste it again.',
} as const;

/** The typed-Cypher notice on the Ask tab: "the Cypher it runs" only while Relate runs Trace's queries (traceRuns), else the always-true line. */
export const cypherNoticeFor = (traceRuns: boolean): string => (traceRuns ? S.cypherNoticeRuns : S.cypherNotice);

/** What a screen reader hears once when a 429 starts the wait (the live region), so it knows the length; the field's countdown is not read out. */
export const busyStart = (seconds: number): string => `The AI is busy. You can ask again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
/** The field's words while a 429 holds it (AI-T1), counting down. Short on purpose: the field shows 28 characters or so at 1366 wide, and the thread's notice already says the AI is busy. A function, so it lives beside S, which holds plain strings only. */
export const busyWait = (seconds: number): string => `Busy. Ask again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;

/**
 * The words of the With AI panel's header (MODE-PANELS): a label and one line per case. pages/explore/modeHead.ts picks one from the
 * agent and the engine's ranBy; nothing here is drawn as is. Truth rule (Orbit 18 and 19 Nov): a build that only replays never claims a
 * live AI, and Relate is named only where Relate runs the queries.
 *  - replay: no live AI (replay_only, or not known yet). "Worked examples" / "Pick one to see how Ask answers." (OWNER-1013, owner #1013: the old line, which
 *    said the AI is not running on this page, was true and read as fake; the words say what the visitor can do, and name neither a key nor a build, so they stay
 *    true on a door that cannot take a key). Short, so the empty thread's welcome (S.noAiWelcome, the full sentence) is not said twice. Both
 *    example files are hand-made fixtures, so nothing here says the AI recorded or ran them; never "No AI" on this tab (RV31).
 *  - relate: a live AI with Relate behind it (Orbit R2, word for word).
 *  - page: a live AI on the page's own tools: the answer card's wording (plan/STEP3-BUILD-design.md sec 3), in the present tense.
 */
export const AI_HEAD = {
  replay: { label: 'Worked examples', line: 'Pick one to see how Ask answers.' },
  relate: { label: 'AI + Relate', line: RELATE_LINE },
  // owner #1046: the page door keeps the approved line too (the visitor sees one line, and no model or vendor is named). The page door's tools are not Relate's: a truth risk the build report names.
  // the product's own name comes from its one source (contracts/product.json), never typed here
  page: { label: `AI + ${PRODUCT_NAME}`, line: RELATE_LINE },
};

/** The words of the allowance meter, "N of 50 today". Drawn only where the caller holds a real count. */
export const allowanceLine = (used: number, cap: number): string => `${used} of ${cap} today`;
