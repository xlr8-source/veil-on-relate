// Pure answer judges shared by the browser runtime and e2e gates. No DOM, network, or timers.
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 300);
const RIGHT_TO_APPOINT = 'right to appoint directors';
const MAJORITY_SHARES = ['more than 50 and under 75 percent', '75 percent or more'];
/** Whether a filed link meets the register's majority-control rule. */
export function majorityLink(text) {
  const parts = String(text ?? '').split('; ');
  return parts.includes(RIGHT_TO_APPOINT) || MAJORITY_SHARES.includes(parts[0]);
}
const CONTROL_VERB = /\bcontroll?(?:s|ed|ing)\b/i;
// AI-T2k (re-check MUST-8): also the engine's own band words, "25-50%" (pageEngine.ts BOARD_ROW, contracts/ui_text.json), with a hyphen,
// an en or em dash or "to", and "percent" for "%"
const SIGNIFICANT_BAND = /more than 25 up to 50 percent|more than 25 percent|25 to 50 percent|between 25 and 50 percent|\b25\s*%?\s*(?:-|\u2013|\u2014|to)\s*50\s*(?:%|percent)/i;
/**
 * Why an answer text claims control over a 25 to 50 percent link, or control by an owner it calls connected, or says "majority control",
 * or null when it does none of these. `control` (AI-T2i, AI-T2j) is the engine's control of each company the question names,
 * [{ company, holders, ultimate, chain }] (controlChainsOf: the holders relate/pageEngine.ts controlSentence names, the ultimate controller
 * at the top of that chain of majority links, and every name on it). With it the text is judged by judgeControl below, which FAILS CLOSED,
 * then each accepted control phrase is cut out before the strict checks. With none, the checks stay strict.
 */
export function controlClaim(text, control = null) {
  const s = String(text ?? '');
  // AI-T2i (Orbit (c) and (1)): beside 25 to 50 percent of shares "majority control" reads as a share majority; never said
  // (AI-T2j, review N3: "majority-control" too)
  const majority = /\bmajority[\s-]+control\b/i.exec(s);
  if (majority) return `the answer says "${majority[0]}" (the register's conditions are said in words, never "majority control")`;
  if (/\bcontrols each link\b/i.test(s)) return 'the answer says "controls each link"';
  let rest = s;
  if (control && control.length > 0) {
    if (control.some((c) => c.holders.length > 0)) {
      const none = falseNoControl(s, true);
      if (none) return none;
    }
    const judged = judgeControl(s, control);
    if (judged.wrong) return judged.wrong;
    rest = judged.rest;
  }
  // AI-T2d: an owner the register's test calls connected is never "controlled by" or "ultimately controls" in the same answer
  const said = /\bconnected\b/i.test(rest) ? /\b(?:controlled by|ultimately controls?)\b/i.exec(rest) : null;
  if (said) return `the answer calls the owner connected and also says "${said[0]}"`;
  for (const part of rest.split(/\n+|(?<=[.!?])\s+/)) {
    if (CONTROL_VERB.test(part) && SIGNIFICANT_BAND.test(part)) return `the answer says control next to a 25 to 50 percent band: "${oneLine(part).slice(0, 120)}"`;
  }
  return null;
}

// ---- AI-T2j (review AI-T2hi MUST-1 to MUST-4, Orbit (b) and (c)): the engine-aware judge, FAIL CLOSED. ----
// A sentence holds a control word (control, controls, controlled, controlling, controller) or it is not judged here. In one that does:
// 1. Names are exact. The names the sentence may hold are the companies the question names, the engine's holders of a majority link into one
//    of them and the engine's ultimate controller at the top of that chain (Orbit (b)), each whole or without its form ("Thistle Labs"
//    for "Thistle Labs Ltd"). Each is masked where it stands; any capitalised word left over names someone else, and fails ("Thistle Labs
//    LLP" leaves "LLP", "Big Thistle Labs" leaves "Big"). Only the first words of a sentence may be one of START_WORDS ("The", "It", "Control").
// 2. Denials. "<C> is not / isn't controlled by <X>", "not under the control of <X>", "<X> does not / doesn't control", "<X> has no control"
//    fail when X is on the engine's control chain of a named company. X off the chain is a true denial and may be any name, but only when
//    the chain is at hand. Any other denial near a control word ("nobody has control", "none of the owners controls", "rather than in
//    control") fails when the company it is about has an engine controller, and so does a sentence that opens with a negation ("Nor does
//    X control", "Not even X controls"; AI-T2k MUST-7) unless an exception follows at once ("Nobody but X controls").
// 3. Ties. Each control phrase (CONTROL_PHRASES) names its controller in its slot: right after "controlled by", "under the control of",
//    "<its> controller is"; right before "controls", "holds control", "is the controller" (a bracket, an appositive between commas, "which"
//    and a few adverbs may stand between). No name in the slot fails. The company it is about is the named company on the other side of the
//    phrase, else any other named company in the sentence, else ("It is controlled by X", Orbit (c)) the one company the answer is
//    about, which needs the question to name exactly one company and the answer to name no other company. The controller must be a holder
//    or the ultimate controller of each such company. Every other holder or ultimate controller the sentence names must be one of every
//    company the sentence is about, and a sentence that names one with a control word but no phrase the table reads fails. Only listed
//    words may fill the gap or qualify a phrase (FILLER, QUAL; AI-T2k MUST-5). When the name on the other side of a phrase is no company
//    the question names, only "the ultimate controller controls the holder" passes (AI-T2k MUST-6).
// 4. A sentence with an accepted phrase and a 25 to 50 percent band must state the right to appoint (MUST-4). The band
//    words include the engine's own "25-50%" (AI-T2k MUST-8).
const CONTROL_WORD = /\bcontrol(?:s|led|ling|lers?)?\b/i;
const NAME_WORD = "[A-Z][\\w'’&.-]*";
const NAME_RUNS = new RegExp(`${NAME_WORD}(?:[ \\t]+${NAME_WORD})*`, 'g');
const NAME_AFTER = new RegExp(`^${NAME_WORD}(?:[ \\t]+${NAME_WORD})*`);
const NAME_BEFORE = new RegExp(`(?:${NAME_WORD}[ \\t]+)*${NAME_WORD}$`);
/** Capitalised words that may open a sentence and name no one. Anywhere else a capital starts a name. */
export const START_WORDS = new Set([
  'It', 'Its', 'The', 'A', 'An', 'This', 'That', 'These', 'Those', 'Which', 'Who', 'Whom', 'Whose', 'What', 'No', 'Nobody', 'None', 'Neither',
  'He', 'She', 'They', 'His', 'Her', 'Their', 'By', 'So', 'And', 'But', 'Or', 'Nor', 'Not', 'Control', 'Effective', 'In', 'On', 'Through',
  'Via', 'With', 'As', 'At', 'For', 'From', 'Both', 'Each', 'Every', 'Here', 'There', 'Then', 'However', 'Also', 'Only', 'Overall', 'Since',
  'Because', 'While', 'When', 'If', 'Under', 'After', 'Yes', 'Ultimately', 'Directly', 'Indirectly', 'Together',
]);
// A company name without its form ("Thistle Labs" for "Thistle Labs Ltd"): a paraphrase may drop it. Only the exact name or this.
const FORM = /\s+(?:Ltd|Limited|PLC|Plc|plc|LLP|LP)\.?$/;
const core = (name) => name.replace(FORM, '');
/** A word that ends a company name, for "the answer names no other company" (Orbit (c)). */
// AI-T2k (re-check SHOULD-A): every last word of a non-person name in the demo world and the hand fixture (a test runs them all), and
// "S.a" of "S.a r.l." (a lowercase "r.l." is in no name run)
const COMPANY_FORM = /^(?:Ltd|Limited|LIMITED|LTD|PLC|Plc|plc|LLP|LP|LLC|Inc|Corp|GmbH|S\.A|SA|S\.a|SAS|AS|B\.V|N\.V|S\.L|S\.r\.l|r\.l|S\.p\.A|AG|SE|DAC|FZE|SARL|Sarl|Trust|Fund|Foundation|Holdings|Partners)\.?$/;
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Sentences: a stop after a capital initial ("Amara H. is connected", "Cedarpoint Capital S.A. controls") does not end one.
const SENTENCES = /\n+|(?<=[.!?])(?<!\b[A-Z]\.)\s+/;
const OPEN = `\\s"'“‘(\\[`;
const CLOSE = `\\s"'”’)\\]`;
/** A run as a name: a closing full stop (not an initial's) and a possessive dropped. */
const cleanName = (run) => run.replace(/['’]s$/, '').replace(/(?<!\b[A-Z])\.$/, '').trim();

const ADVERBS = '(?:directly|indirectly|ultimately|solely|jointly|also|now|still|effectively|in\\s+turn|therefore|thus)';
// AI-T2j MUST-2: the denials that name someone in a slot. "after": the name follows; "before": it comes just before.
const DENY_SLOTS = [
  { dir: 'after', re: new RegExp(`(?:\\bnot|\\bnever|n['’]t)\\s+(?:been\\s+|be\\s+)?(?:${ADVERBS}\\s+)?(?:controlled\\s+by|under\\s+(?:the\\s+)?(?:[a-z]+\\s+)?control\\s+of)\\s*`, 'gi') },
  { dir: 'before', re: new RegExp(`\\s*\\b(?:(?:does|do|did|could|can|would|will)\\s+not|(?:does|do|did|could|would|wo|ca)n['’]t|never|cannot)\\s+(?:${ADVERBS}\\s+)?(?:control|controls|controlled)\\b`, 'gi') },
  { dir: 'before', re: /\s*\b(?:has|have|had|holds?|held|exercises?)\s+no\s+(?:[a-z]+\s+)?control\b/gi },
  { dir: 'before', re: /\s*\b(?:(?:is|was|are|were)\s+not|(?:is|was|are|were)n['’]t)\s+(?:in\s+control\b|the\s+(?:[a-z]+\s+)?controll(?:er|ing\s+[a-z]+)\b|its\s+(?:[a-z]+\s+)?controller\b)/gi },
];
// Any other denial near a control word (no name in a slot): "No single person or company holds control", "nobody has control of",
// "none of the owners controls", "rather than in control of it". A masked name (#) between the two words breaks it.
// AI-T2k (re-check MUST-7): a negation that opens a sentence, and the exception that may follow it at once.
const NEG_OPENER = /^[\s"'\u201c\u2018(]*(?:Nor|Neither|Not(?!\s+only\b)|Never|No\s+longer|Nobody|No\s+one|None)\b/;
const EXCEPTION = /^\s*,?\s*(?:but|except|save|other\s+than|apart\s+from|besides)\b/i;
const DENY_NEAR = /(?:\b(?:not|never|no|none|nobody|neither|nor|without)\b|n['’]t\b|\brather\s+than\b)[^.;:!?#\n]{0,40}?\bcontrol\w*/gi;

const ROLE = '(?:owner|shareholder|party|company|person|interest|holder|member)';
// AI-T2k (re-check MUST-5): the only words that may qualify a control phrase ("has sole control", "under the effective control of").
// Any other ("lost", "little", "former", "joint") leaves no phrase, so the sentence fails as one the gate cannot read.
const QUAL = '(?:sole|full|overall|effective|ultimate|direct|indirect)';
// The word before "controller is" / "controlling owner is" ("Eddy Park Health Ltd's former controller is" fails); a possessive is fine.
const PRE = `(?<!(?<![\\w'\u2019])(?!(?:the|its|their|a|an|whose|${QUAL.slice(3, -1)})\\b)[a-z]+\\s+)`;
/** AI-T2j: the control phrases that name a controller (the slot is right after the phrase, or right before it). Exported for the report. */
export const CONTROL_PHRASES = [
  { dir: 'after', re: /\bcontrolled\s+by\b/gi },
  { dir: 'after', re: new RegExp(`\\bunder\\s+(?:the\\s+)?(?:${QUAL}\\s+)?control\\s+of\\b`, 'gi') },
  { dir: 'after', re: new RegExp(`${PRE}\\bcontroll(?:er|ing\\s+${ROLE})s?\\s+(?:is|are|was|were)\\b`, 'gi') },
  { dir: 'before', re: /\bcontrols\b/gi },
  { dir: 'before', re: new RegExp(`\\bcontrolling\\b(?!\\s+${ROLE}s?\\s+(?:is|are|was|were)\\b)`, 'gi') },
  { dir: 'before', re: new RegExp(`\\b(?:holds?|has|have|had|held|exercises?|exercised|retains?|keeps?|kept|gains?|gained|acquires?|acquired)\\s+(?:${QUAL}\\s+)?control\\b`, 'gi') },
  { dir: 'before', re: new RegExp(`\\b(?:is|are|was|were)\\s+(?:in\\s+control\\b|the\\s+(?:${QUAL}\\s+)?controll(?:er|ing\\s+${ROLE})\\b|its\\s+(?:${QUAL}\\s+)?controller\\b)`, 'gi') },
  { dir: 'before', re: /\bcontrol\b(?=\s+(?:#|it\b|them\b|both\b))/gi }, // the plural verb: "X and Y control <company>"
];
// What may stand between a phrase and its slot. After: at most 3 FILLER words ("controlled by its parent X"), quotes, a bracket. Before: a
// bracket, an appositive of 1 to 4 FILLER words between commas ("X, its parent, controls"), a comma and "which"/"who"/"that", and a few
// adverbs. AI-T2k (re-check MUST-5): FILLER is a list, never "any lowercase word", so "controlled by someone other than X", "by the parent
// of X", "by neither X nor" and "X, or rather someone else, controls" leave no slot and fail. Never of, than, but, other, neither.
const FILLER = '(?:its|the|a|an|their|parent|holding|company|immediate|direct|corporate|sole|single|ultimate)';
const GAP_AFTER = new RegExp(`^[${OPEN}]*(?:${FILLER}\\s+){0,3}[${OPEN}]*$`);
const GAP_BEFORE = new RegExp(`^[${CLOSE}]*(?:\\([^()#]*\\)|,(?:\\s*${FILLER}){1,4}\\s*,)?[${CLOSE},]*(?:(?:which|who|that|${ADVERBS})\\s+)*$`);

/** Every exact form of every name the engine's control allows, longest first, with its whole name. */
function allowedForms(control) {
  const names = new Set(control.flatMap((c) => [c.company, ...c.holders, ...(c.ultimate ?? [])]));
  const forms = new Map();
  for (const n of names) for (const f of [n, core(n)]) if (f && !forms.has(f)) forms.set(f, n);
  return [...forms].sort((a, b) => b[0].length - a[0].length);
}
/** The sentence with each allowed name masked (#, same length) where it stands, and the marks: [{ start, end, name }]. */
function maskNames(sentence, forms) {
  let masked = sentence;
  const marks = [];
  for (const [form, name] of forms) {
    const re = new RegExp(`(?<![\\w'’&.-])${escapeRe(form)}(?![\\w&-])`, 'g');
    for (const m of [...masked.matchAll(re)]) {
      marks.push({ start: m.index, end: m.index + form.length, name });
      masked = masked.slice(0, m.index) + '#'.repeat(form.length) + masked.slice(m.index + form.length);
    }
  }
  return { masked, marks: marks.sort((a, b) => a.start - b.start) };
}
const blank = (t, a, b) => t.slice(0, a) + ' '.repeat(b - a) + t.slice(b);

/**
 * AI-T2j: judge each sentence of the answer that holds a control word against the engine's control (the rules above). { wrong } on the
 * first fault, else { rest }: the text with each accepted control phrase cut out, for the strict checks.
 */
function judgeControl(text, control) {
  const companies = new Map(control.map((c) => [c.company, c]));
  const controllersOf = (company) => new Set([...(companies.get(company)?.holders ?? []), ...(companies.get(company)?.ultimate ?? [])]);
  const chainKnown = control.every((c) => Array.isArray(c.chain));
  const onChain = (name) => control.some((c) => [...c.holders, ...(c.ultimate ?? []), ...(c.chain ?? [])].some((n) => n === name || core(n) === name));
  const engine = (company) => {
    const c = [...controllersOf(company)];
    return c.length > 0 ? c.join(', ') : 'no one (no link into it is a majority link)';
  };
  const asked = control.map((c) => `${c.company} (${engine(c.company)})`).join('; ');
  const forms = allowedForms(control);
  // Orbit (c): the one company the answer is about, or null (the question names more than one, or the answer names another company)
  const otherCompany = text.split(SENTENCES).some((t) => [...maskNames(t, forms).masked.matchAll(NAME_RUNS)].some((m) => m[0].split(/\s+/).some((w) => COMPANY_FORM.test(w))));
  const aboutOne = control.length === 1 && !otherCompany ? control[0].company : null;
  const out = [];
  for (const sentence of text.split(SENTENCES)) {
    let { masked, marks } = maskNames(sentence, forms);
    if (!CONTROL_WORD.test(masked)) { out.push(sentence); continue; }
    const markAt = (i) => marks.find((m) => m.start <= i && i < m.end);
    const named = marks.map((m) => m.name);
    const inSentence = [...new Set(named.filter((n) => companies.has(n)))];
    const about = () => (inSentence.length > 0 ? inSentence : aboutOne ? [aboutOne] : []);
    // 2. denials that name someone in a slot
    for (const { dir, re } of DENY_SLOTS) {
      for (const m of [...masked.matchAll(re)]) {
        const a = m.index, b = m.index + m[0].length;
        let who = null, from = a, to = b;
        if (dir === 'after') {
          const lead = /^[\s"'“‘(]*/.exec(masked.slice(b))[0].length;
          const mark = markAt(b + lead);
          if (mark) { who = mark.name; to = mark.end; } else {
            const run = NAME_AFTER.exec(masked.slice(b + lead))?.[0];
            if (run) { who = cleanName(run); to = b + lead + run.length; }
          }
        } else {
          const before = masked.slice(0, a).replace(/[\s"'”’)]*$/, '');
          const mark = before.endsWith('#') ? markAt(before.length - 1) : null;
          if (mark) { who = mark.name; from = mark.start; } else {
            const run = NAME_BEFORE.exec(before)?.[0];
            if (run) { who = cleanName(run); from = before.length - run.length; }
          }
        }
        if (who === null) continue; // names no one: DENY_NEAR reads it
        if (onChain(who)) return { wrong: `the answer denies control by ${who} ("${oneLine(m[0])}"), but the engine's control chain names ${who}: ${asked}` };
        if (!chainKnown) continue; // no chain at hand: the name is left to rule 1, which fails it (closed)
        masked = blank(masked, from, to); // a true denial about someone off the chain
        marks = marks.filter((k) => k.end <= from || k.start >= to);
      }
    }
    // 2. AI-T2k (re-check MUST-7): a sentence that opens with a negation ("Nor does X control", "Not even X controls", "Nobody, not even X,
    // controls") puts the name between the negation and the control word, where no rule above sees it: it is a denial, unless an
    // exception follows the opener at once ("Nobody but X controls", "No one other than X controls"). "Not only" adds to the claim.
    const opener = NEG_OPENER.exec(masked);
    if (opener && !EXCEPTION.test(masked.slice(opener[0].length))) {
      const held = about().length > 0 ? about() : control.map((c) => c.company);
      const c = held.find((x) => (companies.get(x)?.holders.length ?? 0) > 0);
      if (c) return { wrong: `the answer denies control of ${c} (a sentence that opens with a negation), but the engine's controller of ${c} is ${engine(c)}` };
    }
    // 2. any other denial near a control word
    for (const m of [...masked.matchAll(DENY_NEAR)]) {
      const held = about().length > 0 ? about() : control.map((c) => c.company);
      const c = held.find((x) => (companies.get(x)?.holders.length ?? 0) > 0);
      if (c) return { wrong: `the answer denies control of ${c} ("${oneLine(m[0])}"), but the engine's controller of ${c} is ${engine(c)}` };
      masked = blank(masked, m.index, m.index + m[0].length);
    }
    // 1. every capitalised word left is a name the engine does not give
    for (const m of masked.matchAll(NAME_RUNS)) {
      const words = m[0].split(/\s+/);
      if (/^[\s"'“‘(\[]*$/.test(masked.slice(0, m.index))) while (words.length && START_WORDS.has(cleanName(words[0]))) words.shift();
      if (words.length === 0) continue;
      const name = cleanName(words.join(' '));
      return { wrong: `the answer names ${name} beside a control word, but ${name} is neither the engine's controller nor a company the question names: ${asked}` };
    }
    // 3. each control phrase names a controller of the company it is about
    const cut = [];
    for (const { dir, re } of CONTROL_PHRASES) {
      for (const m of masked.matchAll(re)) {
        const a = m.index, b = m.index + m[0].length;
        // the first name after (or the last before) with only filler between; "X's parent" names X's parent, not X, so it is no slot
        const slot = dir === 'after'
          ? marks.find((k) => k.start >= b && GAP_AFTER.test(masked.slice(b, k.start)) && !/^['\u2019]s\b/.test(masked.slice(k.end)))
          : [...marks].reverse().find((k) => k.end <= a && GAP_BEFORE.test(masked.slice(k.end, a)));
        if (!slot) return { wrong: `the answer says "${oneLine(m[0])}" with no named controller the gate can check: ${asked}` };
        const side = marks.filter((k) => (dir === 'after' ? k.end <= a : k.start >= b) && companies.has(k.name) && k.name !== slot.name).map((k) => k.name);
        const others = inSentence.filter((n) => n !== slot.name);
        const of = side.length > 0 ? side : others.length > 0 ? others : aboutOne ? [aboutOne] : [];
        // AI-T2k (re-check MUST-6): the name on the other side of the phrase (its object, its subject, or the name before "which" ahead of
        // a "controls" slot). When that is no company the question names, only "the ultimate controller controls the holder" can be
        // checked (exact for one-holder chains; no company in either world has two majority holders); any other direction fails.
        const rel = dir === 'before' ? [...marks].reverse().find((k) => k.end <= slot.start) : null;
        const other = dir === 'after' ? [...marks].reverse().find((k) => k.end <= a)
          : rel && /^[\s,]*(?:which|that|whom)\s+$/.test(masked.slice(rel.end, slot.start)) ? rel : marks.find((k) => k.start >= b);
        if (other && other.name !== slot.name && !companies.has(other.name)) {
          const up = (of.length > 0 ? of : control.map((c) => c.company)).every((c) => (companies.get(c)?.ultimate ?? []).includes(slot.name) && (companies.get(c)?.holders ?? []).includes(other.name));
          if (!up) return { wrong: `the answer names ${slot.name} as controller of ${other.name}, which the gate cannot check: ${asked}` };
        }
        if (of.length === 0) return { wrong: `the answer names ${slot.name} as controller in a sentence that does not name the company it controls, and the answer is about more than one company: ${asked}` };
        for (const c of of) {
          if (!controllersOf(c).has(slot.name)) return { wrong: `the answer names ${slot.name} as controller of ${c} ("${oneLine(m[0])}"), but the engine's controller of ${c} is ${engine(c)}` };
        }
        cut.push([a, b]);
      }
    }
    const controllers = [...new Set(named.filter((n) => !companies.has(n)))];
    if (controllers.length > 0 && cut.length === 0) return { wrong: `the answer names ${controllers[0]} beside a control word the gate cannot read ("${oneLine(sentence).slice(0, 120)}")` };
    for (const n of controllers) {
      for (const c of about()) if (!controllersOf(c).has(n)) return { wrong: `the answer names ${n} as controller of ${c}, but the engine's controller of ${c} is ${engine(c)}` };
    }
    // 4. MUST-4: an accepted phrase beside a 25 to 50 percent band needs the right to appoint
    if (cut.length > 0 && SIGNIFICANT_BAND.test(sentence) && !/\bright to appoint\b/i.test(sentence)) {
      return { wrong: `the answer says control next to a 25 to 50 percent band with no right to appoint in the sentence: "${oneLine(sentence).slice(0, 120)}"` };
    }
    let kept = sentence;
    for (const [a, b] of cut) kept = blank(kept, a, b);
    out.push(kept);
  }
  return { rest: out.join('\n') };
}

/** The engine's controllers of every company of a graph ({nodes, edges}): company name -> the holder names of its majority CONTROLS links in. */
export function controllersOf(graph) {
  const names = new Map((graph?.nodes ?? []).map((n) => [n.id, n.text]));
  const out = new Map((graph?.nodes ?? []).filter((n) => n.label === 'Company').map((n) => [n.text, []]));
  for (const e of graph?.edges ?? []) {
    if (e.type !== 'CONTROLS' || !majorityLink(e.text)) continue;
    out.get(names.get(e.dst))?.push(names.get(e.src) ?? e.src);
  }
  return out;
}

/**
 * AI-T2j (Orbit (b)): the engine's control chain of every company of a graph, company name -> { holders, ultimate, chain }. holders:
 * as controllersOf. chain: every name met walking the majority links up from the company (a company holder's own controlSentence holders,
 * and so on). ultimate: the names at the top of that walk (a person, an entity, or a company with no majority link in); a loop of majority
 * links has none.
 */
export function controlChainsOf(graph) {
  const nodes = new Map((graph?.nodes ?? []).map((n) => [n.id, n]));
  const into = new Map();
  for (const e of graph?.edges ?? []) {
    if (e.type !== 'CONTROLS' || !majorityLink(e.text)) continue;
    if (!into.has(e.dst)) into.set(e.dst, []);
    into.get(e.dst).push(e.src);
  }
  const name = (id) => nodes.get(id)?.text ?? id;
  const up = (id) => (nodes.get(id)?.label === 'Company' ? into.get(id) ?? [] : []);
  const out = new Map();
  for (const c of nodes.values()) {
    if (c.label !== 'Company') continue;
    const chain = [];
    const ultimate = [];
    const seen = new Set([c.id]);
    const walk = (id) => {
      for (const src of up(id)) {
        const n = name(src);
        if (!chain.includes(n)) chain.push(n);
        if (seen.has(src)) continue;
        seen.add(src);
        if (up(src).length === 0) { if (!ultimate.includes(n)) ultimate.push(n); } else walk(src);
      }
    };
    walk(c.id);
    out.set(c.text, { holders: up(c.id).map(name), ultimate, chain });
  }
  return out;
}

/**
 * AI-T2j: where a chat answer shows the model's own words: the answer lead, each claim, a notice, and a refusal's first sentence (genui
 * notice.tsx draws it as the refusal line). The gate judges these with the engine's control.
 */
/** The names of the officers of each company of a graph ({nodes, edges}): company name -> the names of the nodes with an OFFICER_OF link into it, by name. */
export function officersOf(graph) {
  const names = new Map((graph?.nodes ?? []).map((n) => [n.id, n.text]));
  const out = new Map((graph?.nodes ?? []).filter((n) => n.label === 'Company').map((n) => [n.text, []]));
  for (const e of graph?.edges ?? []) {
    if (e.type !== 'OFFICER_OF') continue;
    const list = out.get(names.get(e.dst));
    const who = names.get(e.src);
    if (list && who !== undefined && !list.includes(who)) list.push(who);
  }
  return out;
}

// AI-REACH S2 (Orbit #406 b): the truth rule for "everything related". Live, the AI said "the register lists no other companies, entities or
// people linked to it" about a company whose officer, an Entity, is drawn on the graph; the tools it had read control links only. An answer that
// says nothing else is linked, or that answers a question about every node related, must name an officer as an officer (a sentence with the
// officer's name and the word officer), or say that officer links were not read. A company with no officer has nothing to name.
/** "no other ... linked", "nothing else is related", "no further links", "none other connected", "nobody else linked": every link-or-people noun, not owners alone. */
const NOTHING_ELSE = /\b(?:no|nothing|none|nobody)\b[^.!?]{0,40}?\b(?:other|else|further|more)\b[^.!?]{0,60}?\b(?:linked|related|connected|links?|people|persons?|companies|entities|nodes?|officers?)\b|\b(?:no|nothing|none|nobody)\b[^.!?]{0,20}?\b(?:linked|related|connected)\b[^.!?]{0,30}?\b(?:else|other)\b/i;
const ASKS_EVERYTHING = /\b(?:every|all|everything|each|any)\b[^.?!]{0,40}?\b(?:related|linked|connected|nodes?|links?|neighbours?)\b|\b(?:related|linked|connected) (?:nodes?|companies|people|entities)\b/i;
const OFFICER_LINKS_NOT_READ = /\bofficer links?\b[^.!?]{0,40}?\b(?:were|was|are|is|have|has) not\b[^.!?]{0,20}?\b(?:read|checked|included|searched|looked)|\bnot\b[^.!?]{0,20}?\b(?:read|check|checked|include|included|search|searched|look)\b[^.!?]{0,30}?\bofficer links?\b|\bcontrol links only\b/i;
// The name rule of the find tools (web/src/agent/find.ts coreOf and web/src/relate/search.ts fold), pinned here because this file imports nothing;
// freshCloneCheck.test.ts holds a parity test against the source.
const FORM_WORDS = ['public limited company', 'limited', 'ltd', 'plc', 'llp', 'lp', 'llc', 'inc'];
const NOISE = /[.,'\u2019"()?!]/g;
const foldText = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** A name with the noise off: folded, no . , ' ’ " ( ) ? !, no leading "the", no trailing form word (a name that is only a form word keeps it). */
export function coreOf(name) {
  let s = foldText(String(name).replace(NOISE, ''));
  if (s.startsWith('the ')) s = s.slice(4).trim();
  for (const w of FORM_WORDS) {
    if (s.endsWith(` ${w}`)) { s = s.slice(0, s.length - w.length - 1).trim(); break; }
  }
  return s;
}
const plainText = (sentence) => foldText(String(sentence).replace(NOISE, ''));
/** Whether the plain sentence holds the core name as whole words; an empty core holds nothing. */
const holdsCore = (plain, core) => core !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(core)}(?![\\p{L}\\p{N}])`, 'u').test(plain);
const OFFICER_WORD = /\bofficers?\b/;
const OFFICER_OF_IT = /\bofficers?\s+(?:of|for|at|in|to)\s+it\b|\bits\s+(?:(?:own|current|only)\s+)?officers?\b/;
/** Why an answer to a question about everything related is false or unfinished, or null. officers: the names of the officers of the company asked about; company: that company's name, from the caller. */
export function judgeRelated({ question, text, officers, company }) {
  const names = (officers ?? []).filter(Boolean);
  const body = String(text ?? '');
  if (names.length === 0) return null;
  if (!NOTHING_ELSE.test(body) && !ASKS_EVERYTHING.test(String(question ?? ''))) return null;
  if (OFFICER_LINKS_NOT_READ.test(body)) return null;
  const sentences = body.split(SENTENCES).map(plainText);
  const companyCore = coreOf(company ?? '');
  // one sentence per officer: the officer word, that officer's core name, and the company (its core name, or "officer of it", "its officer")
  const missing = names.filter((name) => {
    const core = coreOf(name);
    return !sentences.some((sentence) => OFFICER_WORD.test(sentence) && holdsCore(sentence, core)
      && (holdsCore(sentence, companyCore) || OFFICER_OF_IT.test(sentence)));
  });
  if (missing.length === 0) return null;
  return `the answer says nothing else is linked, or answers every node related, without naming ${missing.join(', ')} as an officer in a same-sentence company link or saying officer links were not read`;
}

const foldName = (value) => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(?:ltd|limited)\b/g, '').replace(/\s+/g, ' ').trim();
const eachNode = (rows) => {
  const out = [];
  const visit = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) visit(x); return; }
    if ((typeof v.name === 'string' || typeof v.text === 'string') && (v.label || v.id)) out.push(v);
    for (const x of Object.values(v)) if (x && typeof x === 'object') visit(x);
  };
  visit(rows);
  return out;
};
const notRead = (text) => /\b(?:these|those|sister|group|other company|ownership)?\s*links?\b[^.!?]{0,35}\b(?:not read|not checked|not included|not searched)|\b(?:not read|not checked|not included|not searched)\b[^.!?]{0,35}\b(?:these|those|sister|group|other company|ownership)?\s*links?\b/i.test(text);

/** Catch a negative group/sister claim when any majority-control holder has another company in the graph. */
export function judgeSiblings({ question, text, rows = [], prior = [], graph }) {
  const body = String(text ?? '');
  if (!/\b(?:no|not|none|nothing|without)\b[^.!?]{0,55}\b(?:group|sisters?|other companies|ownership group|same owner)\b/i.test(body) || notRead(body)) return null;
  const world = graph ?? rows?.graph ?? rows?.world;
  const nodes = world?.nodes ?? [];
  const edges = world?.edges ?? [];
  const asked = nodes.filter((n) => n.label === 'Company' && foldName(question).includes(foldName(n.text ?? n.name)));
  const askedIds = new Set(asked.map((n) => n.id));
  const holders = new Set(edges.filter((e) => e.type === 'CONTROLS' && askedIds.has(e.dst)).map((e) => e.src));
  const siblings = edges.filter((e) => e.type === 'CONTROLS' && holders.has(e.src) && !askedIds.has(e.dst)).map((e) => nodes.find((n) => n.id === e.dst)).filter(Boolean);
  if (!siblings.length) return null;
  const readNames = [...eachNode(rows), ...eachNode(prior)].map((n) => foldName(n.name));
  const textFolded = foldName(body);
  const omitted = siblings.find((n) => !readNames.includes(foldName(n.text ?? n.name)) && !textFolded.includes(foldName(n.text ?? n.name)));
  return omitted ? `the answer denies a group or sister company while ${omitted.text ?? omitted.name} shares a CONTROLS holder` : null;
}

/** Catch a nonexistence claim for a node already present in current/prior rows or graph search results. */
export function judgeExistence({ text, rows = [], prior = [], graph }) {
  const body = String(text ?? '');
  if (!/\b(?:does not exist|doesn't exist|not in the graph|could not find|can't find|cannot find|no (?:company|person|entity|node) called)\b/i.test(body)) return null;
  const candidates = [...eachNode(rows), ...eachNode(prior), ...eachNode(graph)].map((n) => String(n.name ?? n.text ?? '')).filter(Boolean);
  const denied = candidates.find((name) => foldName(body).includes(foldName(name)));
  return denied ? `the answer says ${denied} does not exist, but that name is present in the rows or graph` : null;
}

/** A scope/refusal answer is only valid for genuinely off-topic questions. */
export function judgeFollowUp({ question, text, rows: _rows, prior }) {
  const hasPrior = Array.isArray(prior) ? prior.length > 0 : Boolean(prior && typeof prior === 'object' && Object.keys(prior).length);
  if (!hasPrior) return null;
  const q = String(question ?? '');
  const onTopic = /\b(?:company|companies|holder|holders|officer|people|entity|entities|register|graph|ownership|owns|linked|related|group|what about|be more general|why|it|they|them|this|that|those|these)\b/i.test(q)
    || eachNode(prior).some((n) => foldName(q).includes(foldName(n.name ?? n.text)));
  if (!onTopic || !/\b(?:i can only|outside (?:the )?scope|off[- ]topic|can't help with|cannot help with|not able to answer)\b/i.test(String(text ?? ''))) return null;
  return 'the answer refuses or gives a scope line despite a prior answer and an in-scope follow-up';
}

/** The relationship claim is prohibited in every shown prose answer. */
export function judgeKnows({ text, rows: _rows, prior: _prior }) {
  const hit = /\b(?:knows?|friends?|associates?|acquaints?|relationship with|close to)\b/i.exec(String(text ?? ''));
  return hit ? `the answer uses prohibited relationship wording: "${hit[0]}"` : null;
}

// a figure as written: a whole digit run, with grouping commas and a decimal part ("17" is 17, never 7)
const figuresIn = (s) => (String(s).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
// every figure a cell holds: a number, the whole digit runs of a text cell, and the same in each list item (FIX-INT-AIB F3)
function addFigures(v, into) {
  if (typeof v === 'number') into.add(v);
  else if (typeof v === 'string') for (const n of figuresIn(v)) into.add(n);
  else if (Array.isArray(v)) for (const x of v) addFigures(x, into);
}

// The gate prints SKIP and LIMIT at the end of a WITH or RETURN body. Mask quoted strings first.
const hasSlice = (query) => /(?:^|\s)(?:LIMIT|SKIP)\s+\d+(?=\s+(?:LIMIT|WHERE|OPTIONAL MATCH|MATCH|WITH|RETURN)\b|\s*$)/i
  .test(query.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/gs, "''"));

/**
 * R4 (REVIEW-14B-A1C): LIMIT or SKIP can give a count a figure chosen by the model. Hold a figure found in a cell of such a
 * read_cypher result unless a separate result without a slice also has it as a number cell (the digits of an id or a band text are no proof).
 */
export function judgeQueryFigure({ text, rows = [] }) {
  const sliced = new Set();
  const supported = new Set();
  for (const r of Array.isArray(rows) ? rows : []) {
    const parts = r?.ui?.components ?? [];
    const restricted = r?.template === 'read_cypher'
      && parts.some((c) => c.kind === 'cypher_block' && c.queries.some((q) => hasSlice(q.text)));
    for (const c of parts) if (c.kind === 'table') for (const row of c.rows) {
      for (const v of Object.values(row.cells)) { if (restricted) addFigures(v, sliced); else if (typeof v === 'number') supported.add(v); }
    }
  }
  const hit = figuresIn(text ?? '').find((n) => sliced.has(n) && !supported.has(n));
  return hit === undefined ? null : `the answer states ${hit}, a figure of its own query with LIMIT or SKIP`;
}

/** The names of the companies of a graph ({nodes, edges}) with a majority CONTROLS link into them. */
export function controlledCompanies(graph) {
  const held = new Set((graph?.edges ?? []).filter((e) => e.type === 'CONTROLS' && majorityLink(e.text)).map((e) => e.dst));
  return new Set((graph?.nodes ?? []).filter((n) => n.label === 'Company' && held.has(n.id)).map((n) => n.text));
}
// The ways an answer says no one controls the company. "not controlled by <Name>" is a true denial about one owner, so it is left alone.
const NO_CONTROL = [
  /\bno (?:single |one |sole )?(?:person or company |person |company |owner |shareholder |entity |one )?(?:holds|has|exercises) (?:majority |sole |overall )?control\b/i,
  /\bno (?:single |identified |clear )?(?:controller|controlling (?:owner|person|company|shareholder|party|interest))\b/i,
  /(?:\b[Nn]ot|n['\u2019]t) controlled\b(?!\s+by\s+[A-Z])/, // case-sensitive: a name after \"by\" starts with a capital (AI-T2j: "isn't" too)
  /\b(?:no one|nobody|no single (?:person|owner|company|entity|shareholder)) (?:ultimately )?controls\b/i,
  // AI-T2j (review MUST-2): "Nobody has control of", "No one holds control", "None of the owners controls"
  /\b(?:no one|nobody) (?:holds|has|exercises) (?:any |sole |overall )?control\b/i,
  /\bnone of (?:the |its )?(?:owners|holders|shareholders|members) (?:controls?|holds control|has control)\b/i,
];
/** Why an answer falsely says no one controls a company that `controlled` says has a majority link in, or null. */
export function falseNoControl(text, controlled) {
  if (!controlled) return null;
  const s = String(text ?? '');
  for (const re of NO_CONTROL) {
    const m = re.exec(s);
    if (m) return `the answer says no one holds control ("${m[0]}"), but a link into the company is a majority link`;
  }
  return null;
}

