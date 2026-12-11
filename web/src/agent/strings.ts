// The words of the live With AI path (STEP3 S4, design STEP3-BUILD sec 3 answer.ts and sec 4). Plain English, short sentences, no em dash.
// The notice lines are design sec 4 word for word, but for one later Orbit ruling: FX0 MUST-2 (19 Nov) says the With AI tab plays "worked
// examples", never "recorded examples" (chat/workedExamples.test.ts reads every strings module, this one too), so "The recorded examples and
// Without AI still work." reads "The worked examples and Without AI still work." The design cut the unreachable line short ("..."); it ends
// as the other switched-off lines do. The Cypher line keeps the design's first sentence; its second is the chat's own (chat/strings.ts
// cypherNotice), because Without AI shows each question's fixed query and runs no typed Cypher, so "Run it in Without AI" would not be true.
import uiText from '../../../contracts/ui_text.json';
import { ALLOWANCE } from './contract';

const STILL_WORK = 'The worked examples and Trace still work.';

/** One line per way a live question can end without an answer (answer.ts picks the line for each code). */
export const NOTICE = {
  verification: 'Verification failed. Ask again to retry.',
  switchedOff: `The AI is switched off right now. ${STILL_WORK}`,
  busy: 'The AI is busy. Ask again when the countdown ends, or use Trace.',
  budget: `The AI has used its budget for now. ${STILL_WORK}`,
  // the cap is the allowance's own number (contracts/allowance.json), so the line can never say a limit the door does not apply
  dailyCap: `You have asked ${ALLOWANCE.questions_per_day} questions today, the daily limit. Trace has no limit.`,
  timeout: 'That took too long. Try again, or use Trace.',
  unreachable: `The AI cannot be reached right now. ${STILL_WORK}`,
  // the door ANSWERED, but with something this page cannot read (an error page, a body that is not a turn): not "cannot be reached" (OWNER-1065 A), and the AI stays offered (soft, REVIEW-1205-G O1)
  unreadable: 'The AI sent a reply this page could not read. Try again, or use Trace.',
  problem: 'The AI had a problem. Try again, or use Trace.',
  stale: 'This page is out of date. Reload it.',
  relateDown: `Relate stopped in this tab, so live questions are off. ${STILL_WORK}`,
  tabNotReady: 'Relate is still loading in this tab. Ask again in a few seconds.',
  unfinished: 'The AI did not finish this one. Try a shorter question, or use Trace.',
  relateRequired: 'I can only answer data questions after checking the ownership graph on this page with Relate. Try asking about a company or owner, or use Trace.',
  cypher: 'Typed Cypher is not sent to the AI. Trace shows the fixed Cypher query for each question.',
  command: 'That is not sent to the AI. Ask it in plain words, or use Trace.',
} as const;

export const GREETING = 'Hello! Ask me about a company, owner or ownership link in this graph.';

/**
 * The one line that says who runs the queries (owner #1046): the Ask header (chat/strings.ts AI_HEAD) and the answer card's footer and measure line (viewParts.ts footerOf,
 * answer.ts) all read it from contracts/ui_text.json, so they cannot drift apart. It names no model and no product code: Trace, Insights and the Explore graph work without AI,
 * so the credit is Relate's.
 */
export const RELATE_LINE: string = uiText.agent.relate_line;

/** The quiet line under the page's own view when the model's summary failed a judge (AI-BRAIN-DESIGN sec 2.5, B7 part 2). */
export const HELD_BACK = 'The written summary was held back because it could not be checked against the rows.';

export const NO_ANSWER_CARD = 'No answer card was made.';
