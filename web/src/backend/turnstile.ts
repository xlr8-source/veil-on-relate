// The public widget loads only when someone submits a site-funded question.
interface Turnstile {
  render(target: HTMLElement, options: {
    sitekey: string; action: string; callback: (token: string) => void;
    'error-callback': () => void; 'expired-callback': () => void; 'timeout-callback': () => void;
  }): string;
  remove(id: string): void;
}

declare global { interface Window { turnstile?: Turnstile } }

let loading: Promise<Turnstile> | undefined;
function provider(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('Verification unavailable'));
    };
    const timer = setTimeout(failed, 12_000);
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.referrerPolicy = 'no-referrer';
    script.onerror = failed;
    script.onload = () => {
      clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else failed();
    };
    document.head.append(script);
  }).catch((error: unknown) => { loading = undefined; throw error; });
}

export async function firstQuestionProof(sitekey: string | undefined): Promise<string | null> {
  if (!sitekey?.trim()) return null;
  const api = await provider();
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Verify your question');
  const title = document.createElement('p');
  title.textContent = 'Verify your question';
  const widget = document.createElement('div');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  dialog.append(title, widget, cancel);
  document.body.append(dialog);
  let id: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    dialog.showModal();
    return await new Promise<string | null>((resolve) => {
      const failed = () => resolve(null);
      dialog.oncancel = failed;
      cancel.onclick = failed;
      timer = setTimeout(failed, 120_000);
      id = api.render(widget, { sitekey, action: 'first_question', callback: resolve,
        'error-callback': failed, 'expired-callback': failed, 'timeout-callback': failed });
    });
  } finally {
    clearTimeout(timer);
    try { if (id !== undefined) api.remove(id); }
    finally { dialog.close(); dialog.remove(); }
  }
}
