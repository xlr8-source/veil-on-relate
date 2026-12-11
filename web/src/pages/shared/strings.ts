// Words of the shared shell and of the Landing and Explore pages. Plain English, short sentences, no em dash (docs/VOICE.md).
// The contract's own words are read from contracts/ui_text.json (the data notice, the corrections line and its link, the quota). Every
// string typed here is a CONTRACT REQUEST for ui_text.json (listed in the S3f-1 report): a later task moves it there without touching a
// component. `pages.test.tsx` holds every visible line to tests/test_voice.py's rules, ported to TypeScript.
import uiText from '../../../../contracts/ui_text.json';
import { PRODUCT_NAME } from '../../contracts/product';

export const P = {
  footer: {
    /** The text of the private report link; the sentence before it is the contract's corrections_line. */
    reportLink: 'Report privately',
    corrections: uiText.corrections_line,
  },
  data_label: uiText.data_label,
  switches: {
    theme: 'Dark theme',
    github: 'GitHub repository',
  },
  landing: {
    // Copy per door (rulings T6, T7). `*Demo` is the fixture door (a recorded demo, the site build today; unknown Health counts as it).
    // The plain key is the local runtime door (local, site), where the app's store serves the page.
    // The headline is settled (Orbit default, 3 Dec, no owner line by the deadline): the same length as the main headline, so the hero keeps its line count and the phone chain its place.
    // TODO-COPY: sub is the copy report's interim line (G1b-copy, demo sub b). The owner picks at G1b.
    headline: 'Ask who controls a company. Follow the chain.',
    sub: 'Ask in plain words. Look for the Cypher query on answers about the data.',
    subDemo: 'Try worked examples about fictional companies. The ownership example includes its Cypher query.',
    askLabel: 'Ask a question. The answer opens in Explore.',
    /** The empty ask field on the fixture door names a company the demo holds (S7). The real door keeps the input's own words. FX0c: a
     *  demo-world company whose Owners answer has rows (no AI needed), the one Explore opens on (backend/demoWorld.test.tsx keeps both). */
    askPlaceholderDemo: 'Try: Who controls Eddy Park Health Ltd?',
    how: {
      /** The plain credit (owner H3/H4 wording, 15 Nov): an entry built on Relate, for the hackathon. No other relation is claimed. */
      kicker: 'Built on Relate for the Relate by Neo4j Hackathon',
      title: 'Follow an ownership answer',
      /** G18: the diagram is a hand-made example; its label on every door. FX0d: it plays a hand-written worked example made on the earlier
       *  small example set (the hand fixture), not on the demo world the site draws, so the label says so. */
      example: 'Illustrated example, written by hand on an earlier small example set',
      replay: 'Replay',
      replayHint: 'Play the five steps again',
      waiting: 'Loading the example.',
      failed: 'The example could not be loaded. Open Explore to ask.',
      steps: {
        ask: { title: 'The question', body: 'Asked in plain words.' },
        // G15, G18: the diagram is a hand-made example. No string says an agent chose, picked or wrote the query, or that Relate ran it,
        // and none carries a time. Every step is named for what it shows: the question, the query, the engine, the chain, the card.
        cypher: {
          title: 'The query',
          body: 'A fixed query for this kind of question.',
          window: 'Cypher',
          /** The chip over the box, as the chat card words a query: always "fixed query", never an author tag (G15). */
          chip: 'fixed query',
        },
        relate: {
          title: 'The graph engine',
          body: 'Relate is the embedded graph engine in the local build.',
          // OWNER-1018 P2-3: says where Relate runs on Explore (the tab). It is not a claim that Relate ran this illustrated example (G18); the label above the card says what ran.
          bodyDemo: 'Relate is the embedded graph engine. On Explore it runs in your browser tab once it has started.',
          counts: 'In the store: {companies} companies, {links} control links',
          countsDemo: 'Sample data: {companies} companies, {links} control links',
          fingerprint: 'Store fingerprint',
          name: 'Relate',
        },
        graph: { title: 'The chain', body: 'The chain is a path. It lights from the top owner down.', alt: 'The chain, top owner first: {chain}.' },
        card: { title: 'The card', body: 'The path becomes a card you can read.' },
      },
    },
    pair: {
      title: 'Your turn',
      body: 'Open Explore and ask about any company in the store.',
      bodyDemo: 'Open Explore and ask about the fictional companies.',
      cta: `Talk to ${PRODUCT_NAME}`, // the name has one source (titleSource.test.ts)
    },
    credits: {
      title: 'Credits and stack',
      relate: 'Relate by Neo4j',
      relateBody: `The graph engine ${PRODUCT_NAME} is built on. In the repo, Python builds the ownership graph into a Relate store.`,
      // Orbit FX0 MUST-2: the demo's AI answers are hand-written worked examples, not recordings
      // OWNER-1018 P2-3: Trace runs on Relate in the tab on Explore (the contract's own words, once the tab store has started); the worked examples stay named as such
      relateBodyDemo: `The graph engine ${PRODUCT_NAME} is built on. On Explore, Trace runs on Relate in your browser tab once it has started. This demo shows worked examples.`,
      neo4j: 'Neo4j',
      neo4jBody: 'The company behind Relate and the Cypher language.',
      stackTitle: 'Open-source stack',
      stackLead: 'These packages ship in the page today. Each keeps its own licence.',
      stackTools: 'Built and tested with:',
      logosLine: `Logos are trademarks of their owners. Used to credit the tools ${PRODUCT_NAME} is built with.`,
      fonts: 'Fonts: Figtree, Bricolage Grotesque and JetBrains Mono, all under the SIL Open Font Licence 1.1.',
      repo: 'Source code',
    },
  },
  explore: {
    title: 'Explore the ownership graph',
    chatRegion: 'Questions and answers',
    graph: 'Ownership graph',
    chatToggleHide: 'Hide chat',
    chatToggleShow: 'Show chat',
    selected: 'Selected',
    nothingSelected: 'Select a company or a person in the graph to read its line here.',
  },
} as const;

export const fmtN = (n: number): string => n.toLocaleString('en-GB');
export const fill = (tpl: string, vars: Record<string, string | number>): string => tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
