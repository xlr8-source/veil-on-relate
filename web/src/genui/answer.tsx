import { VERDICTS, type Answer, type Claim, type EdgeId, type NodeId } from '../contracts/ui';
import { Btn, Card, Part, SourceLine, sourceWords } from './card';
import { useGenUi, type Lookup } from './context';
import { T } from './strings';

export type EffectiveVerdict = Claim['verdict'];

/** An id list as the view may use it: anything that is not a list of strings counts as empty, never as a throw. */
const idList = (x: unknown): string[] => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : []);

/**
 * Only the three contract verdicts count. An unknown or missing verdict, and a "supported" with no node or edge behind it,
 * are shown as unsupported (Q6: a fact whose check cannot be read is never shown as backed).
 */
export function effectiveVerdict(c: Claim): { verdict: EffectiveVerdict; downgraded: boolean } {
  if (!(VERDICTS as readonly unknown[]).includes(c.verdict)) return { verdict: 'unsupported', downgraded: true };
  const noProof = idList(c.nodes).length === 0 && idList(c.edges).length === 0;
  if (c.verdict === 'supported' && noProof) return { verdict: 'unsupported', downgraded: true };
  return { verdict: c.verdict, downgraded: false };
}

function edgeWords(id: EdgeId, lookup: Lookup): string {
  const e = lookup.edges.get(id);
  if (!e) return id;
  const a = lookup.nodes.get(e.src)?.text, b = lookup.nodes.get(e.dst)?.text;
  return a && b ? `${id} (${a} to ${b})` : id;
}
const nodeWords = (id: NodeId, lookup: Lookup) => {
  const n = lookup.nodes.get(id);
  return n ? `${id} (${n.text})` : id;
};

/** Where this fact came from: the queries of the turn and the record ids it rests on. */
function ClaimSource({ claim, ok }: { claim: Claim; ok: boolean }) {
  const { tools, lookup, recorded } = useGenUi();
  const edges = idList(claim.edges), nodes = idList(claim.nodes);
  const records = edges.length ? edges.map((e) => edgeWords(e, lookup)) : nodes.map((n) => nodeWords(n, lookup));
  const traced = tools.length > 0 && records.length > 0;
  const supported = ok && traced;
  // A fact that is not backed never reads as support: it says what it was checked against, or that nothing is recorded.
  const head = supported ? T.source : T.checkedAgainst;
  return (
    <p class={`gu-claim-source${supported ? '' : ' is-unsupported'}`} data-source="" data-supported={supported ? 'true' : 'false'}>
      {traced ? `${head}: ${sourceWords(tools, recorded)}. Record: ${records.join('; ')}` : T.noSource}
    </p>
  );
}

export function AnswerView({ c, index }: { c: Answer; index: number }) {
  const { hub, recorded } = useGenUi();
  return (
    <Card kind="answer" id={c.key} title={c.title} index={index} truncated={c.truncated} parts={2 + (c.measure_text ? 1 : 0)} source={c.claims.length === 0}>
      <Part n={2} tag="p" class="gu-answer-lead type-body-strong" dir="auto">{c.text}</Part>
      {c.measure_text ? <Part n={3} tag="p" class="range-note">{c.measure_text}</Part> : null}
      {c.claims.length > 0 ? (
        <Part n={c.measure_text ? 4 : 3} tag="ul" class="gu-claims">
          {c.claims.map((claim, i) => {
            const { verdict, downgraded } = effectiveVerdict(claim);
            const refs = { nodes: idList(claim.nodes), edges: idList(claim.edges) };
            const proof = refs.nodes.length > 0 || refs.edges.length > 0;
            return (
              <li
                key={i} class={`gu-claim is-${verdict}`} data-claim={String(i)} data-verdict={verdict} data-downgraded={downgraded ? 'true' : 'false'}
                style={{ '--row': String(Math.min(i, 7)) }}
                onMouseEnter={() => proof && hub.hover({ do: 'highlight', ...refs })} onMouseLeave={() => proof && hub.hover(null)}
              >
                <span class={`gu-chip gu-verdict is-${verdict}`}>{recorded ? T.claimsRecorded[verdict] : T.claims[verdict]}</span>
                <p class={`gu-claim-text${verdict === 'unsupported' ? ' is-unsupported' : ''}`}>{claim.text}</p>
                <ClaimSource claim={claim} ok={verdict === 'supported'} />
                {proof ? (
                  <Btn data-control="proof" class="gu-btn-quiet gu-proof" onClick={() => hub.show(refs)}>
                    {T.showProof}
                  </Btn>
                ) : null}
              </li>
            );
          })}
        </Part>
      ) : null}
    </Card>
  );
}
