import type { GraphEdgeChip } from '../backend/types';
import type { NodeChip } from '../contracts/ui';
import type { JsonObject } from '../contracts/common';

export function graphNode(label: NodeChip['label'], row: JsonObject): NodeChip;
export function graphEdge(type: GraphEdgeChip['type'], row: JsonObject, words: Record<string, string>): GraphEdgeChip;
