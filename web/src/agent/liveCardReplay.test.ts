import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { createPageEngine } from '../relate/pageEngine';
import type { TurnReply } from './contract';
import { runQuestion } from './loop';
import { scriptedClient, turn } from './testkit';

const graph: GraphData = JSON.parse(readFileSync(new URL('../../public/data/demo/graph.json', import.meta.url), 'utf8'));
const engine = createPageEngine(graph);

type Call = [name: string, input: Record<string, unknown>];
const replay = (calls: Call[][]): TurnReply[] => calls.map((batch, i) => ({
  ok: true,
  turn: turn(batch.map(([name, input], j) => ({ type: 'tool_use', id: `t${i}_${j}`, name, input })), 'tool_use', i + 1, `s${i}`),
}));

// Tool calls and specs from RERECORD-1075. Assistant narration, IDs and billing are immaterial to the replay.
const recordings: { question: string; subject: string; calls: Call[][] }[] = [
  {
    question: "Map everything Ostrel B. controls, directly and through other companies.",
    subject: "Ostrel B.",
    calls: [
      [["find_anyone", {"q": "Ostrel B."}]],
      [["owner_view", {"id": "p:W0001"}]],
      [["read_cypher", {"query": "MATCH p = (x:Entity {id: 'p:W0001'})-[:CONTROLS*1..8]->(c:Company) RETURN p"}]],
      [["owner_view", {"id": "c:ZZ030008"}], ["owner_view", {"id": "c:ZZ030011"}], ["owner_view", {"id": "c:ZZ031480"}], ["owner_view", {"id": "c:ZZ030006"}], ["owner_view", {"id": "c:ZZ031481"}], ["owner_view", {"id": "c:ZZ031479"}]],
      [["present", {"spec": "{\"v\":1,\"lead\":{\"t\":\"Ostrel B. is a person who directly holds six companies, and through them reaches about ten more.\",\"s\":[]},\"more\":{\"t\":\"By the holding bands shown, Ostrel B. holds 75 percent or more of Brindle Group Plc, Halden Partners Holdings Ltd and Thistle Dene Digital Ltd; more than 50 and under 75 percent of Anchor Ltd; and more than 25 up to 50 percent of Pine Hollow Capital Ltd and Vesper Mill Logistics Ltd.\",\"s\":[]}}"}]],
      [["present", {"spec": "{\"v\":1,\"lead\":{\"t\":\"Ostrel B. is a person who directly holds six companies, and through them reaches about ten more.\",\"s\":[]},\"more\":{\"t\":\"Direct holdings range from 75 percent or more down to more than 25 up to 50 percent.\",\"s\":[]}}"}]],
    ],
  },
  {
    question: "Which companies share Pelvorn Nominees Limited as a nominee director, who else is appointed, and who is behind those companies?",
    subject: "Pelvorn Nominees Limited",
    calls: [
      [["find_anyone", {"q": "Pelvorn Nominees Limited"}]],
      [["owner_view", {"id": "e:W0603"}]],
      [["owners_of", {"id": "c:ZZ035001", "max_depth": 8}], ["owners_of", {"id": "c:ZZ035002", "max_depth": 8}], ["owners_of", {"id": "c:ZZ035003", "max_depth": 8}], ["company_view", {"id": "c:ZZ035001"}], ["company_view", {"id": "c:ZZ035002"}], ["company_view", {"id": "c:ZZ035003"}]],
      [["present", {"spec": "{\"v\":1,\"lead\":{\"t\":\"{0} is a corporate nominee director of three Ostrevan companies, all in one group traced up to Velnor Trust Company Ltd.\",\"s\":[\"r2.name\"]},\"more\":{\"t\":\"The data shows the nominee appointments and ownership bands only; it holds no sanctions, PEP or adverse-media lists, so the individual directors Marek D., Felix P. and Ingrid D. still need their own checks.\",\"s\":[]},\"saved\":\"r3\"}"}]],
      [["present", {"spec": "{\"v\":1,\"lead\":{\"t\":\"Pelvorn Nominees Limited is a corporate nominee director of three Ostrevan companies, all in one group traced up to Velnor Trust Company Ltd.\",\"s\":[]},\"more\":{\"t\":\"The data shows the nominee appointments and ownership bands only; it holds no sanctions, PEP or adverse-media lists, so the individual directors Marek D., Felix P. and Ingrid D. still need their own checks.\",\"s\":[]},\"saved\":\"r2\"}"}]],
    ],
  },
];

it('binds a saved-result retry and keeps refused cards on the recorded subject', async () => {
  for (const { question, subject, calls } of recordings) {
    const out = await runQuestion(question, { engine, client: scriptedClient(replay(calls)) });
    expect.soft(out, subject).toMatchObject({
      kind: 'answered', text: expect.stringContaining(subject),
      view: { blocks: expect.arrayContaining([expect.objectContaining({ k: expect.stringMatching(/^(table|ranked)$/) })]) },
    });

    // Replay the first refusal, then take the page's offered retry that needs no model-written prose.
    const retry = scriptedClient(replay([...calls.slice(0, -1), [['present', { spec: '{"v":1,"saved":"r2"}' }]]]));
    const retried = await runQuestion(question, { engine, client: retry });
    expect.soft(JSON.stringify(retry.requests.at(-1)?.messages.at(-1)), subject).toContain('saved');
    expect.soft(retried, subject).toMatchObject({
      kind: 'answered', turns: calls.length, text: expect.stringContaining(subject),
      view: { blocks: expect.arrayContaining([expect.objectContaining({ k: expect.stringMatching(/^(table|ranked)$/) })]) },
    });
    if (retried.kind === 'answered') expect.soft(retried.view?.more, subject).toBeUndefined();
  }
});
