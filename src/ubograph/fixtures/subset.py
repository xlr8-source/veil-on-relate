"""Cut a generated world down to a subset of itself (OWNER-998, owner yes #998).

Explore draws every node of the loaded file live when it has at most LIVE_MAX (1,200) nodes, so the two sample worlds are cut to
about 800 (demo) and at most 1,000 (second sample). The cut only DROPS rows of the full world: no company, person or link is
invented and no row is changed, so every id that survives keeps its meaning.

How it chooses, in this order and with no clock and no randomness:
1. connected pieces ("components") of the link graph, over every link type, so no link is left pointing at a dropped node;
2. every piece that holds a must-keep id (the worked example, the stories, the formation agent, every id a test names) is kept whole;
3. the other pieces are taken greedily for coverage: each round takes the piece that adds the most feature tags not yet in the
   cut (a tag is one value of a row field, for example a person kind, a link band, a nominee flag or an entity's spelled country, or
   "has a control loop", "a ring of 4 companies", "chain of depth 6"), the smaller piece first on a tie. So every kind of thing the full world plants (loops, beneficial owners,
   nominees, look-alike names, foreign owners, group shapes) is still in the cut, without naming any of them here. That is one pass;
   a second pass then adds each protected person as a tag of its own (a protected person has no field but its kind), so the cut
   holds as many of them as it has room for, after every planted kind and shape;
4. what budget is left is filled from the other pieces in the order of sha256(salt + smallest id of the piece), taking a piece when it
   still fits under the target. That is a fixed cross-section of the world's small pieces, not its largest ones. The salt is "" unless
   the caller names one (the demo does, see world.py SUBSET_SALT: which cross-section of equally good filler Explore feels right on).
"""
from __future__ import annotations

import hashlib

# Row fields that say what kind of thing a row is. Free text and ids (name, number, display, notified_on...) are left out on purpose.
_NODE_TAGS = ("kind", "status", "category", "country_class", "country", "source", "accounts", "not_ranked", "nationality", "exempt", "officers_status",
              "statements")
_REL_TAGS = ("held_via", "bands", "role", "role_class", "nominee", "basis", "strength")


def _components(nodes: dict, rels: dict) -> tuple[dict[str, str], dict[str, list[str]]]:
    parent: dict[str, str] = {}
    for rows in nodes.values():
        for r in rows:
            parent[r["id"]] = r["id"]

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for rows in rels.values():
        for r in rows:
            a, b = find(r["src"]), find(r["dst"])
            if a != b:
                # the smaller id is the root, so a piece is named by its smallest id whatever the link order
                parent[max(a, b)] = min(a, b)
    members: dict[str, list[str]] = {}
    for n in parent:
        members.setdefault(find(n), []).append(n)
    return {n: find(n) for n in parent}, members


def _depth_and_cycle(edges: list[tuple[str, str]]) -> tuple[int, bool, dict[str, int]]:
    """Longest control chain (links), whether the piece has a control loop, and the longest chain below each node, by iterative DFS."""
    out: dict[str, list[str]] = {}
    for a, b in edges:
        out.setdefault(a, []).append(b)
    state: dict[str, int] = {}
    best: dict[str, int] = {}
    cyclic = False
    for start in sorted(out):
        if start in state:
            continue
        stack = [(start, iter(sorted(out.get(start, ()))))]
        state[start] = 1
        while stack:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None:
                best[node] = max((1 + best.get(c, 0) for c in out.get(node, ()) if state.get(c) == 2), default=0)
                state[node] = 2
                stack.pop()
            elif state.get(nxt) == 1:
                cyclic = True
            elif nxt not in state:
                state[nxt] = 1
                stack.append((nxt, iter(sorted(out.get(nxt, ())))))
    return max(best.values(), default=0), cyclic, best


def _loop_sizes(edges: list[tuple[str, str]]) -> set[int]:
    """The sizes of the control rings: each group of 2 or more nodes that all control one another round and back (strongly connected).

    Iterative Tarjan, so a deep chain cannot hit the recursion limit. A node that holds itself is not a ring."""
    out: dict[str, list[str]] = {}
    for a, b in edges:
        out.setdefault(a, []).append(b)
    nodes = sorted(set(out) | {b for _, b in edges})
    index: dict[str, int] = {}
    low: dict[str, int] = {}
    on_stack: set[str] = set()
    stack: list[str] = []
    sizes: set[int] = set()
    counter = 0
    for root in nodes:
        if root in index:
            continue
        work = [(root, iter(sorted(out.get(root, ()))))]
        index[root] = low[root] = counter
        counter += 1
        stack.append(root)
        on_stack.add(root)
        while work:
            node, it = work[-1]
            nxt = next(it, None)
            if nxt is not None:
                if nxt not in index:
                    index[nxt] = low[nxt] = counter
                    counter += 1
                    stack.append(nxt)
                    on_stack.add(nxt)
                    work.append((nxt, iter(sorted(out.get(nxt, ())))))
                elif nxt in on_stack:
                    low[node] = min(low[node], index[nxt])
                continue
            work.pop()
            if work:
                parent = work[-1][0]
                low[parent] = min(low[parent], low[node])
            if low[node] == index[node]:
                size = 0
                while True:
                    member = stack.pop()
                    on_stack.discard(member)
                    size += 1
                    if member == node:
                        break
                if size > 1:
                    sizes.add(size)
    return sizes


def _influence_mid_chain(holds: list[dict], persons: set[str]) -> bool:
    """True when a person sits at the top of a control chain that has a link of influence alone (no share) which is not its last link.

    The register test (Insights, Trace) reads such a chain as connected, with its own reason; a cut that drops them leaves that rule untested.
    A chain does not turn back on itself: the walk up from the influence link's holder never passes the company the link points at, and the
    company holds on to a company other than that holder."""
    held_by: dict[str, list[str]] = {}
    held: dict[str, set[str]] = {}
    for r in holds:
        held_by.setdefault(r["dst"], []).append(r["src"])
        held.setdefault(r["src"], set()).add(r["dst"])
    for r in holds:
        if r.get("bands") != ["significant_influence"] or not (held.get(r["dst"], set()) - {r["src"], r["dst"]}):
            continue
        seen, todo = {r["src"], r["dst"]}, [r["src"]]
        while todo:
            node = todo.pop()
            if node in persons:
                return True
            for up in held_by.get(node, ()):
                if up not in seen:
                    seen.add(up)
                    todo.append(up)
    return False


def _tags(piece_nodes: list[tuple[str, dict]], piece_rels: list[tuple[str, dict]]) -> set[tuple]:
    tags: set[tuple] = set()
    for label, r in piece_nodes:
        tags.add(("node", label))
        for f in _NODE_TAGS:
            v = r.get(f)
            for x in (v if isinstance(v, list) else [v]):
                if x is not None:
                    tags.add(("node", label, f, str(x)))
        if "reach" in r and label == "Person" and r.get("not_ranked"):
            tags.add(("node", label, "not_ranked"))
        if label == "Person" and r.get("kind") == "protected":
            # a protected person carries no field but its kind (the privacy rule), so it is its own tag: the cut keeps as many of them
            # as it has room for (owner call, OWNER-998B: the deliberate size of about 45, not 3)
            tags.add(("protected", r["id"]))
    for typ, r in piece_rels:
        tags.add(("rel", typ))
        for f in _REL_TAGS:
            v = r.get(f)
            for x in (v if isinstance(v, list) else [v]):
                if x is not None:
                    tags.add(("rel", typ, f, str(x)))
    holds = [r for t, r in piece_rels if t == "CONTROLS"]
    if _influence_mid_chain(holds, {r["id"] for label, r in piece_nodes if label == "Person"}):
        tags.add(("shape", "person_chain_with_influence_link_not_last"))
    depth, cyclic, below = _depth_and_cycle([(r["src"], r["dst"]) for r in holds])
    person_depth = max((below.get(r["id"], 0) for label, r in piece_nodes if label == "Person"), default=0)
    if person_depth:
        tags.add(("shape", "person_depth", person_depth))  # Insights counts chains from a person down: that depth is its own coverage
    if cyclic:
        tags.add(("shape", "loop"))
    for size in _loop_sizes([(r["src"], r["dst"]) for r in holds]):
        tags.add(("shape", "loop_size", size))
    if depth:
        tags.add(("shape", "depth", depth))
    return tags


def cut_rows(nodes: dict, rels: dict, *, must_keep: tuple[str, ...] | list[str], target: int, salt: str = "") -> tuple[dict, dict]:
    """Return (nodes, rels) holding the pieces that hold `must_keep` plus a fixed fill, at most `target` nodes in all.

    A must-keep piece is never dropped; if they alone pass `target` the result is that large (the caller's test says so).
    `salt` picks which fixed cross-section the filler and the coverage tie-break take (pieces are ordered by sha256(salt + smallest id));
    the same salt always gives the same cut, and every rule holds for every salt.
    """
    def order(root: str) -> str:
        return hashlib.sha256((salt + root).encode("utf-8")).hexdigest()

    root_of, members = _components(nodes, rels)
    keep_roots = {root_of[i] for i in must_keep if i in root_of}
    total = sum(len(members[r]) for r in keep_roots)
    p_nodes: dict[str, list] = {}
    p_rels: dict[str, list] = {}
    for label, rows in nodes.items():
        for r in rows:
            p_nodes.setdefault(root_of[r["id"]], []).append((label, r))
    for label, rows in rels.items():
        for r in rows:
            p_rels.setdefault(root_of[r["src"]], []).append((label, r))
    ptags = {r: _tags(p_nodes.get(r, []), p_rels.get(r, [])) for r in members}
    seen: set = set().union(*(ptags[r] for r in keep_roots)) if keep_roots else set()
    # two passes of the same greedy rule: first every tag but the protected persons (the planted kinds and shapes come first), then the
    # protected persons too, which take what room is left
    for counts in (lambda tag: tag[0] != "protected", lambda tag: True):
        while True:
            best = None
            for r in members:
                if r in keep_roots or total + len(members[r]) > target:
                    continue
                gain = len({t for t in ptags[r] if counts(t)} - seen)
                if gain:
                    key = (-gain, len(members[r]), order(r))
                    if best is None or key < best[0]:
                        best = (key, r)
            if best is None:
                break
            keep_roots.add(best[1])
            total += len(members[best[1]])
            seen |= ptags[best[1]]
    rest = sorted((r for r in members if r not in keep_roots), key=order)
    for r in rest:
        if total + len(members[r]) <= target:
            keep_roots.add(r)
            total += len(members[r])
    kept = {n for r in keep_roots for n in members[r]}
    return (
        {label: [r for r in rows if r["id"] in kept] for label, rows in nodes.items()},
        {label: [r for r in rows if r["src"] in kept and r["dst"] in kept] for label, rows in rels.items()},
    )
