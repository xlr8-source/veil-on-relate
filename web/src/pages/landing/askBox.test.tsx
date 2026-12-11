// The hero's ask box: the neumorphic field with a round send inside it (the look is landing.css, pinned in landingCss.test.ts), an up arrow of
// 18 px, and its placeholder twice, on purpose: as the input's own placeholder (the Landing hint, pinned elsewhere) and
// as data-ph on the field, which landing.css draws with an ellipsis. A focused input never shows the browser's own ellipsis, so on a phone
// the long question would be cut mid-word the moment the field is focused.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { AskBox } from './AskBox';

const noop = () => {};
describe('AskBox markup', () => {
  const html = renderToString(<AskBox value="" onInput={noop} onSubmit={noop} />);
  it('is a field, then a send button inside the same field box, in that order', () => {
    const field = html.indexOf('data-ask="field"');
    const input = html.indexOf('<input');
    const send = html.indexOf('data-ask="send"');
    expect(field).toBeGreaterThanOrEqual(0);
    expect(input).toBeGreaterThan(field);
    expect(send).toBeGreaterThan(input);
    expect(html.indexOf('</div>')).toBeGreaterThan(send);
  });
  it('the send icon is an up arrow, 18 px, hidden from a screen reader; the button is named Send and starts quiet', () => {
    expect(html).toMatch(/<svg[^>]*width="18"[^>]*height="18"[^>]*aria-hidden="true"/);
    expect(html).toContain('M12 19V5M6 11l6-6 6 6');
    expect(html).toContain('aria-label="Send"');
    expect(html).toContain('aria-disabled="true"');
  });
  it('arms the button and the state once there is text, and a spaces-only value arms nothing', () => {
    const typed = renderToString(<AskBox value="Who controls it?" onInput={noop} onSubmit={noop} />);
    expect(typed).toContain('data-state="typing"');
    expect(typed).not.toContain('aria-disabled');
    const spaces = renderToString(<AskBox value="   " onInput={noop} onSubmit={noop} />);
    expect(spaces).toContain('data-state="rest"');
    expect(spaces).toContain('aria-disabled="true"');
  });
  it('is named Ask a question, has no plate around it and no chat dock classes', () => {
    expect(html).toContain('aria-label="Ask a question"');
    expect(html).not.toMatch(/ask-dock|ask-box|chat-field/);
  });
});

describe('AskBox placeholder (RV-R2 fix1)', () => {
  it('data-ph on the field equals the input placeholder, word for word', () => {
    const html = renderToString(<AskBox value="" onInput={noop} onSubmit={noop} placeholder="Try: Who controls Brindle Mill Foods Ltd?" />);
    expect(html).toContain('placeholder="Try: Who controls Brindle Mill Foods Ltd?"');
    expect(html).toMatch(/class="landing-ask-field"[^>]*data-ph="Try: Who controls Brindle Mill Foods Ltd\?"/);
  });
  it('falls back to the chat placeholder in both places when none is given', () => {
    const html = renderToString(<AskBox value="" onInput={noop} onSubmit={noop} />);
    const ph = /placeholder="([^"]*)"/.exec(html)![1];
    expect(html).toContain(`data-ph="${ph}"`);
  });
});
