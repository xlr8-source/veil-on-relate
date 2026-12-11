// The question as the door sees it, the tab's port of src/ubograph/names.py normalize_question (contracts/question_vectors.json).
// NFKC; runs of U+0009-U+000D, U+0020, U+0085, U+2028, U+2029 become one space; trim spaces; lowercase; 1..300 code points.

export const MAX_QUESTION_CODEPOINTS = 300;
export class QuestionError extends Error {}

const WS_RUN = /[\t\n\v\f\r \u0085\u2028\u2029]+/g;

export function normalizeQuestion(q: string): string {
  if (typeof q !== 'string') throw new QuestionError('question must be a string');
  const s = q.normalize('NFKC').replace(WS_RUN, ' ').replace(/^ +| +$/g, '').toLowerCase();
  if (s === '') throw new QuestionError('question is empty');
  if ([...s].length > MAX_QUESTION_CODEPOINTS) throw new QuestionError(`question longer than ${MAX_QUESTION_CODEPOINTS} characters`);
  return s;
}

/** Only a standalone greeting can get an answer with no data. Match the entire normalized input. */
export function isGreeting(question: string): boolean {
  return /^(?:hi|hello|hey|good morning|good afternoon|good evening)[.!?]*$/.test(question);
}

/** Padded words for matching a whole name across the question, a result and a sentence. */
export const nameWords = (s: string): string => ` ${s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;

// OWNER-1036 B: a broad question asks for the whole picture of one thing ("tell me everything about X", "overview of X", "what should I know about X"),
// in English or French. The phrase is found anywhere in the question and never reads a name; what stands after it is the subject (broadSubject), which the
// page compares with the company the model found, so a near-miss ("who owns X", "list everything X holds") stays narrow and a phrase about something else draws nothing.
const ABOUT = '(?:sur|[àa] propos de|au sujet de)';
const BROAD_PHRASES = [
  // English
  'everything (?:(?:(?:i|we) (?:need|want|should) to know|you know|there is to know) )?(?:about|on)(?![\\p{L}\\p{M}])', 'tell me all about(?![\\p{L}\\p{M}])',
  'what (?:(?:should|must|do) (?:i|we) (?:need to )?know|do you know|can you tell me) about(?![\\p{L}\\p{M}])', '(?:overview|profile|rundown|full picture|full story|dossier) (?:of|on|for)(?![\\p{L}\\p{M}])',
  'brief me on(?![\\p{L}\\p{M}])',
  // French
  `tout ${ABOUT}`, `tout ce que (?:(?:je|nous) (?:dois|devons|veux|voulons|voudrais|voudrions) (?:savoir|conna[iî]tre)|tu sais|vous savez) ${ABOUT}`,
  `(?:que (?:dois|devons)[- ](?:je|nous)|qu['’]est-ce que (?:je|nous) (?:dois|devons)) savoir ${ABOUT}`,
  '(?:aper[cç]u|vue d[\'’]ensemble|profil|panorama) (?:(?:de|du|des|sur)(?![\\p{L}\\p{M}])|d[\'’])',
  'que (?:sais-tu|savez-vous) (?:(?:de|du|des|sur)(?![\\p{L}\\p{M}])|d[\'’])',
];
const BROAD = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${BROAD_PHRASES.join('|')})`, 'iu');
const TRAILING = /(?:[\s.,;:!?…'"’”»)]|\bplease)+$/iu;

/** The words after the broad phrase, minus closing punctuation and "please" (what the question says the whole picture is of), or null when the question is not broad. */
export function broadSubject(question: string): string | null {
  const q = question.normalize('NFKC');
  const m = BROAD.exec(q);
  return m ? q.slice(m.index + m[0].length).replace(TRAILING, '').trim() : null;
}

/** Whether the question asks for the whole picture of something (the page then runs the company profile set, profile.ts). Takes the question as typed or normalised. */
export const isBroad = (question: string): boolean => broadSubject(question) !== null;
