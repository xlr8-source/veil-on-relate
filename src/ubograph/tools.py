"""Typed tool registry (design 7.1): ToolSpec, argument models, stub functions. S2a fills in the functions.

One registry, three surfaces planned (agent, MCP, CLI); only the CLI stubs exist. The order below is the order of the table in the design and the order of the
tool lists in `contracts/tools.schema.json`. Every function is a stub that raises NotImplementedError until S2a.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Annotated, Any, Callable, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from .store import Store
from .stubs import stub

# ID_PATTERN is exported to the JSON schema of every tool (ECMA-262 has no \Z, and Rust regex has no \Z either), so it keeps "$". Pydantic
# checks it with the Rust engine, where "$" is the end of the text only, but a later regex_engine="python-re" would let "c:abc\n" through.
# So the Python rule is also a fullmatch (_id_fullmatch), which does not depend on the engine.
ID_PATTERN = r"^[cepmro]:[A-Za-z0-9]{1,32}$"
_ID_RE = re.compile(ID_PATTERN)


def _id_fullmatch(value: str) -> str:
    if not _ID_RE.fullmatch(value):  # fullmatch must consume the whole text, so a final newline is not left over for "$"
        raise ValueError("not a node or rel id")
    return value


# A node id or a rel id. Tools that need a node id still answer bad_args for a rel id (S2a).
Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(_id_fullmatch)]
Depth = Annotated[int, Field(ge=1, le=8)]

# Size caps on model-written text and lists, so canonical() and the replay file never meet an unbounded value.
MAX_ANSWER_CHARS = 4000
MAX_CLAIM_CHARS = 1000
MAX_STATEMENT_CHARS = 4000
MAX_LIST_ITEMS = 100
MAX_CLAIMS = 100
MAX_LAYERS = 64


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class NoArgs(_Args):
    pass


class FindCompanyArgs(_Args):
    q: Annotated[str, Field(min_length=1, max_length=120)]
    k: Annotated[int, Field(ge=1, le=25)] = 10


class IdArgs(_Args):
    id: Id


class NextHopArgs(_Args):
    id: Id
    direction: Literal["up", "down"]
    limit: Annotated[int, Field(ge=1, le=100)] = 25


class OfficersOfArgs(_Args):
    id: Id
    limit: Annotated[int, Field(ge=1, le=200)] = 50


class OwnersOfArgs(_Args):
    id: Id
    max_depth: Depth = 8


class PathBetweenArgs(_Args):
    a: Id
    b: Id
    max_depth: Depth = 8


class SiblingsArgs(_Args):
    id: Id
    limit: Annotated[int, Field(ge=1, le=200)] = 50


class GroupOfArgs(_Args):
    id: Id
    limit: Annotated[int, Field(ge=1, le=500)] = 200


class OfficerRolesArgs(_Args):
    id: Id
    limit: Annotated[int, Field(ge=1, le=200)] = 50


class ReadCypherArgs(_Args):
    statement: Annotated[str, Field(min_length=1, max_length=MAX_STATEMENT_CHARS)]
    parameters: dict[str, Any] = Field(default_factory=dict)


class Claim(_Args):
    text: Annotated[str, Field(max_length=MAX_CLAIM_CHARS)]
    edges: Annotated[list[Id], Field(max_length=MAX_LIST_ITEMS)]
    nodes: Annotated[list[Id], Field(max_length=MAX_LIST_ITEMS)]


class SubmitAnswerArgs(_Args):
    answer: Annotated[str, Field(max_length=MAX_ANSWER_CHARS)]
    controllers: Annotated[list[Id], Field(max_length=MAX_LIST_ITEMS)]
    layers: Annotated[int, Field(ge=0, le=MAX_LAYERS)]
    claims: Annotated[list[Claim], Field(max_length=MAX_CLAIMS)]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str  # written for the model: what it returns, its caps
    args_model: type[BaseModel]  # JSON Schema exported to contracts/tools.schema.json
    arms: frozenset[str]  # which eval arms may use it
    fn: Callable[[Store, BaseModel], dict]  # returns the envelope "data" + "evidence"


def _stub(name: str) -> Callable[[Store, BaseModel], dict]:
    @stub
    def fn(store: Store, args: BaseModel) -> dict:
        raise NotImplementedError("tool %s" % name)

    fn.__name__ = "tool_" + name
    return fn


_G, _O, _C, _ALL = frozenset({"graph"}), frozenset({"graph", "onehop"}), frozenset({"cypher"}), frozenset({"graph", "onehop", "cypher"})

_DESC = "TODO(S2a): written for the model."  # S2a replaces every description

TOOLS: dict[str, ToolSpec] = {
    spec.name: spec
    for spec in [
        ToolSpec("find_company", _DESC, FindCompanyArgs, _O, _stub("find_company")),
        ToolSpec("describe", _DESC, IdArgs, _O, _stub("describe")),
        ToolSpec("next_hop", _DESC, NextHopArgs, _O, _stub("next_hop")),
        ToolSpec("officers_of", _DESC, OfficersOfArgs, _O, _stub("officers_of")),
        ToolSpec("owners_of", _DESC, OwnersOfArgs, _G, _stub("owners_of")),
        ToolSpec("path_between", _DESC, PathBetweenArgs, _G, _stub("path_between")),
        ToolSpec("cycles_of", _DESC, IdArgs, _G, _stub("cycles_of")),
        ToolSpec("outside_uk", _DESC, IdArgs, _G, _stub("outside_uk")),
        ToolSpec("siblings", _DESC, SiblingsArgs, _G, _stub("siblings")),
        ToolSpec("group_of", _DESC, GroupOfArgs, _G, _stub("group_of")),
        ToolSpec("signals", _DESC, IdArgs, _G, _stub("signals")),
        ToolSpec("possible_matches", _DESC, IdArgs, _G, _stub("possible_matches")),
        ToolSpec("officer_roles", _DESC, OfficerRolesArgs, _G, _stub("officer_roles")),
        ToolSpec("graph_stats", _DESC, NoArgs, _G, _stub("graph_stats")),
        ToolSpec("get_schema", _DESC, NoArgs, _C, _stub("get_schema")),
        ToolSpec("read_cypher", _DESC, ReadCypherArgs, _C, _stub("read_cypher")),
        ToolSpec("submit_answer", _DESC, SubmitAnswerArgs, _ALL, _stub("submit_answer")),
    ]
}


@stub
def call_tool(store: Store, name: str, args: dict) -> dict:
    """Validate args, run the tool, return an envelope. The final version never raises (errors become envelopes)."""
    raise NotImplementedError("call_tool")
