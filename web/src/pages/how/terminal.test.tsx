// The terminal block of "Run it yourself" (owner #695): commands shown as code in a terminal frame, one Copy button per command with a
// "Copied" state, reachable by keyboard (a real button), and honest when the copy fails.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installDom, mount, tick } from '../../genui/testdom';
import { H } from './strings';
import { Terminal, tintCommand } from './Terminal';

let cleanup: (() => void) | null = null;
afterEach(() => { cleanup?.(); cleanup = null; });

const rows = [
  { command: 'make verify', detail: 'Check it.' },
  { command: 'relate info --database demo.rl --json', detail: 'Print it.', output: 'done: PASS', outputLabel: 'Last line' },
];

describe('Terminal', () => {
  it('copies exactly the command of its row, says Copied on the button and to a screen reader, and keeps its name', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    cleanup = installDom({ clipboard: { writeText } });
    const root = await mount(<Terminal title="Here" rows={rows} />);
    const buttons = root.byAttr('data-control', 'copy-command');
    expect(buttons).toHaveLength(2);
    expect(buttons.map((b) => b.localName)).toEqual(['button', 'button']);
    expect(buttons[1]!.text).toBe(H.runs.copy);
    buttons[1]!.click();
    await tick(5);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('relate info --database demo.rl --json');
    const after = root.byAttr('data-control', 'copy-command');
    expect(after[1]!.attrs.get('data-copy-state')).toBe('copied');
    expect(after[1]!.text).toBe(H.runs.copied);
    expect(after[1]!.attrs.get('aria-label')).toBe(`${H.runs.copy} relate info --database demo.rl --json`);
    expect(after[0]!.attrs.get('data-copy-state')).toBe('idle'); // only the pressed row changes
    const status = root.byAttr('role', 'status')[0]!;
    expect(status.attrs.get('aria-live')).toBe('polite');
    expect(status.text).toBe(H.runs.copied);
  });

  it('a refused copy says so and never claims success; no clipboard at all is a failure too', async () => {
    cleanup = installDom({ clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    let root = await mount(<Terminal title="Here" rows={rows} />);
    root.byAttr('data-control', 'copy-command')[0]!.click();
    await tick(5);
    expect(root.byAttr('data-control', 'copy-command')[0]!.attrs.get('data-copy-state')).toBe('failed');
    expect(root.byAttr('data-control', 'copy-command')[0]!.text).toBe(H.runs.copyFailed);
    expect(root.byAttr('role', 'status')[0]!.text).toBe(H.runs.copyFailed);
    cleanup();
    cleanup = installDom({ clipboard: null });
    root = await mount(<Terminal title="Here" rows={rows} />);
    root.byAttr('data-control', 'copy-command')[0]!.click();
    await tick(5);
    expect(root.byAttr('data-control', 'copy-command')[0]!.attrs.get('data-copy-state')).toBe('failed');
  });

  it('draws a row as a shell reads it: the detail as a comment, the prompt, the command, then the expected last line as output', async () => {
    cleanup = installDom();
    const root = await mount(<Terminal title="Here" rows={rows} />);
    const row = root.byClass('term-row')[1]!;
    expect(row.byClass('term-comment')[0]!.text).toBe('# Print it.');
    expect(row.byClass('term-prompt')[0]!.text).toBe('$');
    expect(row.byClass('term-prompt')[0]!.attrs.get('aria-hidden')).toBe('true');
    expect(row.byAttr('data-command')[0]!.textContent).toBe('relate info --database demo.rl --json');
    expect(row.byClass('term-out')[0]!.text).toBe('Last line done: PASS');
    expect(root.byClass('term-row')[0]!.byClass('term-out')).toHaveLength(0);
    expect(root.byClass('term-title')[0]!.text).toBe('Here');
  });

  it('tints a command by its parts and loses no character: variables, the program, flags and the rest', () => {
    const command = 'RELATE_TELEMETRY=off relate info --database web/public/data/demo/relate-demo.rl --json';
    const parts = tintCommand(command);
    expect(parts.map((part) => part.text).join('')).toBe(command);
    const kinds = (kind: string) => parts.filter((part) => part.kind === kind).map((part) => part.text);
    expect(kinds('env')).toEqual(['RELATE_TELEMETRY=off']);
    expect(kinds('program')).toEqual(['relate']);
    expect(kinds('flag')).toEqual(['--database', '--json']);
    expect(tintCommand('make verify').map((part) => part.kind)).toEqual(['program', 'text', 'arg']);
  });
});

describe('terminal.css', () => {
  const css = readFileSync(new URL('./terminal.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const block = (selector: string) => css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]"=]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'))?.[1] ?? '';

  it('is a dark terminal frame in both themes: the terminal tokens of the theme, the code face, never the page surface', () => {
    expect(block('.term')).toMatch(/background:\s*var\(--relate-term\)/);
    expect(block('.term')).toMatch(/color:\s*var\(--relate-term-ink\)/);
    expect(block('.term-line')).toMatch(/font-family:\s*var\(--font-code\)/);
  });

  it('the Copy button is 44 px high, with hover, press and focus states', () => {
    expect(block('.term-copy')).toMatch(/min-height:\s*44px/);
    const touch = css.slice(css.indexOf('@media (pointer: coarse)'));
    expect(touch).toMatch(/\.term-copy\s*\{[^}]*min-height:\s*44px/);
    expect(touch).toMatch(/\.term-copy\s*\{[^}]*min-width:\s*44px/);
    for (const state of [':hover', ':active', ':focus-visible']) expect(css).toContain(`.term-copy${state}`);
  });

  it('a long command wraps inside the frame instead of pushing the page sideways', () => {
    expect(block('.term-line')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(block('.term-line')).toMatch(/min-width:\s*0/);
    expect(css).not.toMatch(/white-space:\s*nowrap[^}]*\}\s*$/m);
  });
});
