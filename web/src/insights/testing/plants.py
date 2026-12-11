"""Run under the task's heavy lock. Each change must fail an assertion and be restored byte for byte."""
from pathlib import Path
import re
import subprocess
import tempfile

WEB = Path(__file__).resolve().parents[3]
VITEST = WEB / 'node_modules/.bin/vitest'
MODEL_TEST = 'src/insights/model.test.ts'
RUN_TEST = 'src/insights/run.test.ts'
OTHER_TEST = 'src/insights/otherStore.test.ts'
ORACLE_TEST = 'src/insights/oracle.equality.test.ts'


def red(name, test, match):
    pattern = '.*'.join(map(re.escape, match.split(' | ')))
    child = subprocess.run(
        [VITEST, 'run', test, '--maxWorkers=1', '--reporter=dot', '-t', pattern],
        cwd=WEB, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120,
    )
    if child.returncode != 1 or 'AssertionError' not in child.stdout or '1 failed' not in child.stdout:
        raise RuntimeError(f'{name}: expected one failed assertion\n{child.stdout}')
    return next(line.strip() for line in child.stdout.splitlines() if 'AssertionError' in line)


def plant(name, relative, old, new, test, match):
    source = WEB / 'src/insights' / relative
    original = source.read_bytes()
    needle = old.encode()
    if original.count(needle) != 1:
        raise ValueError(f'{name}: need one occurrence of {old!r}')
    with tempfile.NamedTemporaryFile() as backup:
        backup.write(original)
        backup.flush()
        try:
            source.write_bytes(original.replace(needle, new.encode()))
            result = red(name, test, match)
        finally:
            source.write_bytes(original)
            subprocess.run(['cmp', '-s', source, backup.name], check=True)
    print(f'{name}: RED, cmp identical ({result})', flush=True)


def main():
    plant('P1 address cohort', 'findings.ts', 'row.address === CROWD_BUCKET', "row.address === '5-19'",
          MODEL_TEST, 'ranks complete flag cohorts')
    plant('P2 T7 allows a revisited node', '../core/relate/exec.ts',
          ' WHERE ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x)) WITH c, max(length(p)) AS depth',
          ' WITH c, max(length(p)) AS depth', OTHER_TEST, 'T7 excludes both')
    plant('P3 T7 allows two links', '../core/relate/exec.ts', 'depth >= 3', 'depth >= 2',
          OTHER_TEST, 'T7 excludes both')
    plant('P4 mixed groups exclude liquidation', 'findings.ts', '!(dissolved || liquidation)', '!dissolved',
          MODEL_TEST, 'ranks complete flag cohorts')
    plant('P5 recorded rows reach a live load', 'run.ts', "if (live && live.by !== 'recorded') return live;",
          "if (live && !fallback && live.by !== 'recorded') return live;", RUN_TEST, 'a live run cannot see a planted recording')
    plant('P6 writable store answer draws', 'run.ts', '    if (!liveStore(r)) throw refuse();',
          '    if (!r) throw refuse();', RUN_TEST, 'loading: the run ends error read_only')
    plant('P7 demo fallback reaches an unknown store', 'run.ts', 'if (!fallback || manifestSha !== demo.store.sha) return null;',
          'if (!fallback) return null;', RUN_TEST, 'refuses demo rows when the active snapshot')

    plant('loops collapse rotations', 'findings.ts', 'const key = JSON.stringify(ordered);', 'const key = JSON.stringify(nodes);',
          MODEL_TEST, 'counts a circular path once')
    plant('offshore bar series', 'findings.ts', '[row.direct, row.indirectOnly, row.controllers]',
          '[row.indirectOnly, row.direct, row.controllers]', MODEL_TEST, 'shapes independent strip and KPI')
    plant('address KPI bucket', 'findings.ts', 'count: counts.get(CROWD_BUCKET)', "count: counts.get('5-19')",
          MODEL_TEST, 'shapes independent strip and KPI')
    plant('non-demo country aliases', 'findings.ts', 'US_ALIASES.has(name)', 'false && US_ALIASES.has(name)',
          MODEL_TEST, 'distinct counts of direct and only indirect')
    plant('holding includes threshold', 'findings.ts', 'below >= MIN_HOLDING_REACH', 'below > MIN_HOLDING_REACH',
          MODEL_TEST, 'ranks complete flag cohorts')
    plant('count companies without links', 'findings.ts', 'rows.filter(({ linked }) => !linked)',
          'rows.filter(({ linked }) => linked)', MODEL_TEST, 'shapes independent strip and KPI')
    plant('sector division 47', 'sectors.ts', "['G', 45, 47]", "['G', 45, 46]",
          MODEL_TEST, 'ranks complete flag cohorts')
    plant('graph downstream row cap', 'companyGraph.ts', '.slice(0, DOWN_LIMIT - 1)', '.slice(0, DOWN_LIMIT)',
          MODEL_TEST, 'draws 40 of the 41 downstream rows')
    plant('oracle caps component membership', 'testing/oracle.ts',
          'reachable(id, companyNeighbors, Infinity)', 'reachable(id, companyNeighbors, CAP)',
          ORACLE_TEST, 'keeps one phoenix group across more than eight company links')
    upward_test = 'keeps the same first 200 upward paths'
    upward_order = 'ORDER BY length(p), ids, edges LIMIT 200'
    plant('upward cap omits the node ID tie-break', '../core/relate/exec.ts',
          upward_order, 'ORDER BY length(p), edges LIMIT 200', OTHER_TEST, upward_test)
    plant('upward cap omits the relationship ID tie-break', '../core/relate/exec.ts',
          upward_order, 'ORDER BY length(p), ids LIMIT 200', OTHER_TEST, upward_test)
    loop_test = 'a loop answer at the Cypher limit cannot stand in for the whole loop cohort'
    plant('loop limit admitted by a read', 'run.ts', 'r.rows.length >= LOOP_LIMIT', 'r.rows.length > LOOP_LIMIT',
          MODEL_TEST, loop_test)
    plant('loop limit admitted by the model', 'shape.ts', 'answer.length >= LOOP_LIMIT', 'answer.length > LOOP_LIMIT',
          MODEL_TEST, loop_test)

    queries = ['counts_nodes', 'counts_rels', 'insight_status', 'insight_address', 'insight_bands', 'insight_years',
               'insight_gaps', 'insight_matches', 'insight_officers', 'insight_offshore', 'insight_jurisdictions',
               'insight_holdings', 'insight_loops', 'insight_companies', 'insight_chains', 'insight_groups',
               'insight_company_up', 'insight_company_down']
    for query in queries:
        plant(f'{query} validation', 'shape.ts', 'return decoders[id](row) as ShapedRow<K>;',
              f"return (id === '{query}' ? row : decoders[id](row)) as ShapedRow<K>;",
              MODEL_TEST, f'{query} row contract | rejects a wrongly typed column')


if __name__ == '__main__':
    main()
