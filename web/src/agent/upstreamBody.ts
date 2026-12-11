// The Anthropic Messages body for one turn, shared by the door Worker (worker/src/upstream.ts) and the tab's own-key client (browserClient.ts,
// AI-KEY-954), so both send the same request: the prompt and tools from chat.json, cache_control on the system block and the last tool,
// thinking disabled, no sampling settings, no metadata, no user id. Each message is rebuilt from its known keys only.
import { CHAT, type Message, type ToolDef } from './contract';

const EPHEMERAL = { type: 'ephemeral' } as const;
type Cached<T> = T & { cache_control?: typeof EPHEMERAL };
export interface UpstreamBody {
  model: string;
  max_tokens: number;
  system: Cached<{ type: 'text'; text: string }>[];
  tools: Cached<ToolDef>[];
  messages: Message[];
  thinking: { type: 'disabled' };
}

/** Each block rebuilt from its known keys only (the validator already refused any other key; this keeps it so). */
function cleanMessage(m: Message): Message {
  if (m.role === 'assistant') {
    return { role: 'assistant', content: m.content.map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'tool_use', id: b.id, name: b.name, input: b.input })) };
  }
  return { role: 'user', content: m.content.map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content })) };
}

export function buildUpstream(messages: Message[], cfg: { model: string; maxTokens: number }): UpstreamBody {
  const last = CHAT.tools.length - 1;
  return {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    system: [{ type: 'text', text: CHAT.prompt, cache_control: EPHEMERAL }],
    tools: CHAT.tools.map((t, i) => (i === last ? { ...t, cache_control: EPHEMERAL } : t)),
    messages: messages.map(cleanMessage),
    thinking: { type: 'disabled' },
  };
}
