// The words of "Upload your .rl file" (17c, renamed #953). Plain English, short sentences, no em dash. The schema sentences are not here: they live in
// schemaCheck.mjs, shared with `make pack`, so the page and the terminal say the same thing.
import uiText from '../../../contracts/ui_text.json';
import { RL_HIDDEN_MARKS } from './rlBundle';
import { PACK_LIMITS, RL_LIMITS } from './schemaCheck.mjs';

const mb = (n: number): string => `${n / (1024 * 1024)} MB`;

/** A file name without text-direction marks, which could reorder the line it is shown in. */
export const plain = (name: string): string => name.replace(/[\u202A-\u202E\u2066-\u2069]/g, '');

/** A long file name is cut to 32 characters with an ellipsis; the full name goes in a title attribute where it is shown. */
export function cutName(raw: string): string {
  const name = plain(raw);
  const chars = Array.from(name);
  return chars.length > 32 ? `${chars.slice(0, 31).join('')}\u2026` : name;
}

/** The one line that turns a Relate file saved in the default (Parquet) format into one the tab can read. Shown in the refusal, to copy. */
export const CLONE_LINE = 'relate clone --to-snapshot-format json in.rl out.rl';

export const BYOD = {
  /** The button's name, in the owner's words, and its tooltip (the only name it has where the bar folds to icons). */
  open: 'Upload your .rl file',
  working: 'Opening your file in Relate...',
  /**
   * The "?" button next to Save case and the small box it opens (OWNER-963, owner #963): the facts of the data that is loaded. These words replaced the strip of counts, privacy
   * words, Cypher and times that used to sit over the graph. "Fictional data" is said only for the demo.
   */
  facts: {
    open: 'About this data',
    demoFile: 'relate-demo.rl',
    fictional: 'Fictional data',
    companies: 'Companies',
    people: 'People',
    entities: 'Entities',
    links: 'Control links',
    countedIn: uiText.explore.data_facts.counted_in,
    countTime: uiText.explore.data_facts.count_time,
    unknown: 'Not counted yet',
    privacy: 'Read in this tab. Nothing leaves this machine.',
  },
  /** The page footer and the phone sheet say this, in place of the fictional-data line, while a file is open. */
  dataLine: (name: string): string => `Your file: ${cutName(name)}. Read in this tab; nothing leaves this machine.`,
  replace: 'Replace file',
  /** The fix line in a refusal can be copied: the button says what it copies, then that it did. */
  copy: 'Copy command',
  copied: 'Copied',
  back: 'Back to the demo',
  /** Beside Upload while the demo is shown and a file is kept (OWNER-985): the way back to that file, named, with no new upload. The name is cut like the file button's; the tooltip has it whole. */
  backToFile: (name: string, whole = false): string => `Back to ${whole ? plain(name) : cutName(name)}`,
  /** Said once while a file is open: what runs on the file (Trace), then where Ask's worked examples and its recorded answers come from (the demo). Two plain facts, the file first
   *  (OWNER-1013, owner #1013; OWNER-1034 B adds the recorded answers: they are about the demo's companies and must not read as answers about the file). */
  aiNote: 'Trace runs on your file. The worked examples and recorded answers in Ask are from the demo.',
  /** Said while a file is open on a door that takes the visitor's own key, beside aiNote and before the first question (OWNER-1039: Ask runs on the file with that key, so what a question sends is said first).
   *  It names no vendor: the Ask panel never does, and the vendor is named only at the key button and key help (owner rule #1046, REVIEW-1205-F P2-1). */
  aiSend: 'Questions about your file send query results to the AI provider you chose, with your key.',
  /** The "Try asking" chips while a file is open: questions that fit any file, so none names a demo company. */
  chips: [
    { id: 'file-01', text: 'Find companies in a loop of ownership', chip: 'Ownership loops', category: 'structure' },
    { id: 'file-02', text: 'Which owners hold the most companies?', chip: 'Top owners', category: 'ownership' },
    { id: 'file-03', text: 'Show the companies held outside the UK', chip: 'Held outside the UK', category: 'ownership' },
    { id: 'file-04', text: 'How many companies are in this file?', chip: 'Size of the file', category: 'structure' },
  ],
  /** Said when the file was read but Relate could not open it. The demo is still shown. */
  /** Said when the file opened in Relate but its graph could not be read: nothing was swapped, so whatever was shown before is still shown. */
  graphFailed: 'That file opened in Relate, but its graph could not be read, so it was not opened. What was shown before is still shown.',
  startFailed: 'Relate could not open that file. The demo is still loaded. Save the file again and try once more.',
  file: {
    tooBig: `That file is over ${mb(PACK_LIMITS.gzBytes)}. Make a smaller pack with make pack.`,
    notPack: 'That is not a pack file or a Relate file. Open a .rl file saved as JSON, or the .jsonl.gz file that make pack writes.',
    /** A Relate file (.rl) refusals. The Parquet one is the common one: the command line saves Parquet unless told otherwise. */
    parquet: `That file is in the Parquet format the Relate command line saves by default. The tab reads only JSON. Run ${CLONE_LINE}, then open out.rl.`,
    rlOtherCodec: `That file was not saved in the JSON format, and the tab reads only JSON. Run ${CLONE_LINE}, then open out.rl.`,
    notRl: 'That is not a Relate file. Open a .rl file saved as JSON, or the .jsonl.gz file that make pack writes.',
    rlTooBig: `That file is over ${mb(RL_LIMITS.bytes)}, so it was not opened. Open a smaller .rl file.`,
    rlHiddenMarks: RL_HIDDEN_MARKS,
    rlDamaged: 'That Relate file looks damaged, so it was not opened. Save it again and try once more.',
    bomb: `That file unpacks to more than ${mb(PACK_LIMITS.rawBytes)}, so it was not opened. Make a smaller pack with make pack.`,
    notText: 'That file does not unpack to readable text, so it was not opened. Make the pack again with make pack.',
    tooManyRows: 'That file has too many rows to open here, so it was not opened. Make a smaller pack with make pack.',
    lineTooLong: (n: number): string => `Line ${n} of that file is far too long for a pack row, so it was not opened. Make the pack again with make pack.`,
    hiddenMarks: (n: number): string => `Line ${n} of that file has hidden text-direction marks. Remove them, then open the file again.`,
    parts: 'That file is made of several compressed parts. Make the pack again with make pack, which writes one.',
    notLines: (n: number): string => `That is not a pack file: line ${n} is not a pack line. Make the pack again with make pack.`,
    invalid: (detail: string): string => `That is not a valid pack file. ${detail.replace(/\.$/, '')}. Make the pack again with make pack.`,
    unsupported: 'This browser cannot unpack the file, so it was not opened. Try a current version of Chrome, Edge, Firefox or Safari.',
  },
} as const;
