// The Save case button group in the Explore bar, next to the chat toggle (on a phone, in the sheet's bar beside the tabs): "Save case" keeps the
// view as a case (schema.ts) in a small list in this browser, and a second button opens that list. It also OPENS a case: the
// address's ?case= is read when the button first appears and on every hash change, and handed to the page parts through the bridge (bridge.ts).
// A case that cannot be read, or belongs to other data, leaves the page as usual and says so in one short line; the case key then leaves the address.
// Save case asks for a name first: a small field opens under the buttons, with a default name (the company, the mode and the size step); Enter or
// Save adds the case under that name to the list (the address is NOT touched, so a refresh after Save is clean), Escape or Cancel closes it.
// Ask transcripts are kept in the list row only. Opening a row from the list is what puts the case in the address.
// The name field and the saved list each hang from their own button (OWNER-1001, owner #1001), the way the "?" box does (byod/hang.ts, hang.css: one place, one pointer at the button's middle).
// It renders no graph and no report: Explore.tsx passes only the mode.
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DataFactsButton } from '../byod/DataFacts';
import type { DataFacts } from '../byod/dataFacts';
import { useHang } from '../byod/hang';
import { parseDataset, withDataset } from '../data/datasets';
import { L } from '../pages/shared/layoutStrings';
import type { ExploreMode } from '../pages/explore/modes';
import { caseBridge, useBridge, type NoticeKind } from './bridge';
import { currentChat, takeSnapshot, writeCase } from './keep';
import { loadList, removeEntry, type SavedEntry } from './list';
import { caseAddress, caseStore, decodeCase, dropCaseParam, readCaseParam, type SavedCase } from './schema';
import './saveCase.css';

const W = L.saveCase;
const LIST_ID = 'explore-saved-cases';
/** How long a notice stays. */
const NOTICE_MS = 8000;
const WORDS: Record<NoticeKind, string> = {
  saved: W.saved, partial: W.partial, chatTooLarge: W.chatTooLarge, notKept: W.notKept, subjectNotKept: W.subjectNotKept, bad: W.bad, stale: W.stale, cleared: W.cleared,
};
const rowKey = (row: SavedEntry): string => JSON.stringify([row.name, row.text]);
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The address now ('' where there is no window or no location: the server render, a test's stand-in). */
const readHash = (): string => (typeof window === 'undefined' ? '' : window.location?.hash ?? '');
/** The store a case of this page belongs to now: `source` (Explore's) with the address now (caseStore). */
export const storeNow = (source: string): string => caseStore(source, readHash());
/** True while the address holds a case: the case, not the address's own subject, is what the report opens on. */
export const caseInAddress = (): boolean => readCaseParam(readHash()) !== null;
function writeHash(hash: string, replace: boolean): void {
  if (!replace) { window.location.hash = hash; return; }
  try { window.history?.replaceState(window.history.state, '', hash); } catch { /* the address stays as it was */ }
}

/** The row the visitor chose in the list, until the case it opens has been read from the address (two rows may share one address, so the address alone cannot say which chat; a refresh has no chosen row, so it brings no chat back). */
let chosen: SavedEntry | null = null;

/**
 * Reads the address's case and hands it to the page parts; a case that is not a case of the store on screen (`source`: Explore's, the open file's bytes or 'demo') is
 * turned away here. `force`: even if it was the last one opened.
 */
function openFromAddress(force: boolean, source: string): void {
  const hash = readHash();
  const text = readCaseParam(hash);
  if (text === null || (!force && text === caseBridge.lastOpened())) return;
  const row = chosen?.text === text ? chosen : null;
  chosen = null;
  const got = decodeCase(text);
  if (!got.ok) caseBridge.reject('bad');
  else if (got.value.d !== caseStore(source, hash)) caseBridge.reject('stale');
  else {
    const chat = row?.chat ?? (row?.mode === 'ai' && !got.value.x ? [] : null);
    caseBridge.request(got.value, text, chat, row ? rowKey(row) : null);
  }
}

const SAVE_ICON = <path d="M6 3.5h8a1.5 1.5 0 0 1 1.5 1.5v11.5L10 13l-5.5 3.5V5A1.5 1.5 0 0 1 6 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />;
const NEW_ICON = <path d="M10 4.5v11m-5.5-5.5h11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />;
const LIST_ICON = <path d="M4 5.5h12M4 10h12M4 14.5h12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />;
const X_ICON = <path d="M6 6l8 8M14 6l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />;
const Icon = ({ d }: { d: JSX.Element }) => <svg class="explore-save-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">{d}</svg>;

/** `source` is the store on screen (Explore's: the open file's raw sha256, or 'demo'): a case is saved with it and opens only on it. */
export function SaveCase({ mode, source = 'demo', facts, openPanel, writeAddress = writeHash, children }: {
  mode: ExploreMode | null;
  source?: string;
  /** The facts of the loaded data (OWNER-963): given, a small "?" button right of Save case opens them. Absent: no button. */
  facts?: DataFacts | null;
  openPanel?: (mode: ExploreMode) => void;
  writeAddress?: (hash: string, replace: boolean) => void;
  /** More buttons of the group, drawn after New case and before the list (Explore passes the file button here, owner #953: one bar, one group). */
  children?: ComponentChildren;
}) {
  useBridge();
  // A store change clears pending work and the current row marker for the previous store.
  useEffect(() => caseBridge.keepOnly(storeNow(source)), [source]);
  const [listOpen, setListOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null); // the name field's text while it is open
  const [rows, setRows] = useState<SavedEntry[]>(() => loadList());
  const root = useRef<HTMLDivElement>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const nameBox = useRef<HTMLDivElement>(null);
  const listBox = useRef<HTMLDivElement>(null);
  useHang(naming !== null, saveButton, nameBox);
  useHang(listOpen, listButton, listBox);
  const notice = caseBridge.notice();

  // A case in the address: when the button first appears, and whenever the address has changed by the next render. The shell re-renders Explore on
  // every hash change, so this needs no listener of its own (the page holds exactly one hashchange handler, Explore's). `seen` is the last address
  // read, so one address opens once; the only write this button makes is dropping the case from the address of a case it turned away.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const hash = readHash();
    if (hash === seen.current) return;
    const first = seen.current === null;
    seen.current = hash;
    openFromAddress(!first, source);
  });

  // a notice goes by itself; one that turned a case away also takes the case out of the address, so a reload does not try it again
  useEffect(() => {
    if (!notice) return;
    if ((notice.kind === 'bad' || notice.kind === 'stale') && readCaseParam(readHash()) !== null) {
      writeAddress(dropCaseParam(readHash()), true);
      seen.current = readHash();
    }
    const timer = setTimeout(() => caseBridge.clearNotice(), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice?.seq]);

  useEffect(() => { if (naming !== null) nameField.current?.focus?.(); }, [naming === null]); // the field takes the focus as it opens
  const closeName = (focus: boolean) => {
    setNaming(null);
    if (focus) saveButton.current?.focus?.();
  };
  const close = (focus: boolean) => {
    setListOpen(false);
    if (focus) listButton.current?.focus?.();
  };
  useEffect(() => {
    if ((!listOpen && naming === null) || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) { setListOpen(false); setNaming(null); } };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [listOpen, naming === null]);

  const start = () => {
    if (mode === null) return;
    setListOpen(false);
    if (naming === null) setNaming(takeSnapshot(mode).name);
    else nameField.current?.focus?.();
  };

  const save = (typed: string) => {
    if (mode === null) return;
    // what the button writes is keep.ts's, shared with the unsaved-work bar (OWNER-1025): that one saves the case a reload found, through the same function
    const got = writeCase(takeSnapshot(mode), mode, caseStore(source, readHash()), typed);
    if (got.refused) {
      caseBridge.say('chatTooLarge');
      closeName(true);
      return;
    }
    setRows(got.rows);
    caseBridge.markActive({ row: rowKey(got.rows[0]!), store: got.c.d });
    caseBridge.say(got.notice);
    closeName(true);
  };

  const hrefOf = (e: SavedEntry) => {
    const got = decodeCase(e.text);
    return got.ok ? caseAddress(withDataset('#/explore', parseDataset(got.value.d), parseDataset()), e.mode, got.value) : '#/explore';
  };
  const go = (entry: SavedEntry) => {
    const href = hrefOf(entry);
    close(true);
    if (typeof window === 'undefined') return;
    const sameAddress = readHash() === href;
    chosen = entry;
    openPanel?.(entry.mode);
    writeAddress(href, false);
    if (sameAddress) {
      seen.current = href;
      openFromAddress(true, source); // The same address fires no hashchange.
    }
  };

  const newCase = () => {
    const active = loadList().find((row) => row.mode === 'ai' && rowKey(row) === caseBridge.activeRow());
    const wasSaved = !!active && JSON.stringify(currentChat()) === JSON.stringify(active.chat ?? null);
    close(false);
    closeName(false);
    chosen = null;
    const hash = readHash();
    if (readCaseParam(hash) !== null) {
      writeAddress(dropCaseParam(hash), true);
      seen.current = readHash();
    }
    openPanel?.('ai');
    caseBridge.startNewChat(wasSaved);
  };

  const active = caseBridge.activeRow();
  return (
    <div
      class="explore-save" ref={root} data-explore="save-case"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        if (naming !== null) { e.preventDefault(); e.stopPropagation(); closeName(true); } else if (listOpen) { e.preventDefault(); e.stopPropagation(); close(true); }
      }}
    >
      <span class="hang">
        <button type="button" class="explore-save-btn" data-control="save-case" ref={saveButton} title={W.saveTip} disabled={mode === null} onClick={start}>
          <Icon d={SAVE_ICON} />
          <span class="explore-save-label">{W.save}</span>
        </button>
        {naming !== null ? (
          <>
            <div class="explore-save-namebox hang-box" ref={nameBox} role="group" aria-label={W.nameLabel}>
              <input
                ref={nameField} class="explore-save-name-field" data-control="case-name" type="text" maxLength={80} autoComplete="off" spellcheck={false}
                aria-label={W.nameLabel} value={naming} onInput={(e) => setNaming((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(naming); } }}
              />
              <button type="button" class="explore-save-name-btn" data-control="case-name-save" onClick={() => save(naming)}>{W.nameSave}</button>
              <button type="button" class="explore-save-name-btn" data-control="case-name-cancel" onClick={() => closeName(true)}>{W.nameCancel}</button>
            </div>
            <span class="hang-tip" data-hang="tip" aria-hidden="true" />
          </>
        ) : null}
      </span>
      {facts ? <DataFactsButton facts={facts} yieldTo={listOpen || naming !== null} onOpen={() => { setListOpen(false); setNaming(null); }} /> : null}
      {mode === 'ai' ? (
        <button type="button" class="explore-save-btn" data-control="new-case" title={W.fresh} onClick={newCase}>
          <Icon d={NEW_ICON} />
          <span class="explore-save-label">{W.fresh}</span>
        </button>
      ) : null}
      {children}
      <span class="hang">
        <button
          type="button" class="explore-saved-btn" data-control="saved-cases" ref={listButton} aria-label={W.list} title={W.list}
          aria-expanded={listOpen ? 'true' : 'false'} aria-controls={LIST_ID}
          onClick={() => { closeName(false); if (!listOpen) setRows(loadList()); setListOpen(!listOpen); }}
        >
          <Icon d={LIST_ICON} />
          <span class="explore-save-label">{W.list}</span>
        </button>
        <div class="explore-saved hang-box" id={LIST_ID} role="group" aria-label={W.list} hidden={!listOpen} ref={listBox}>
          {rows.length === 0 ? <p class="explore-saved-empty">{W.listEmpty}</p> : (
            <ul class="explore-saved-list">
              {rows.map((r) => {
                const key = rowKey(r);
                const current = key === active;
                const date = r.savedAt === undefined ? null : new Date(r.savedAt);
                return (
                  <li key={key} class="explore-saved-row">
                    <a class="explore-saved-open" data-saved="open" href={hrefOf(r)} aria-current={current ? 'true' : undefined}
                      aria-label={r.name} onClick={(e) => { e.preventDefault(); go(r); }}>
                      <span class="explore-saved-name" title={r.name}>{r.name}</span>
                      {date ? <time dateTime={date.toISOString()}>{dateLabel.format(date)}</time> : null}
                      {current ? <span class="explore-saved-current">{W.current}</span> : null}
                    </a>
                    <button
                      type="button" class="explore-saved-remove" data-saved="remove" aria-label={W.remove.replace('{name}', r.name)} title={W.removeTip}
                      onClick={() => { setRows(removeEntry(r.text, r.name)); if (current) caseBridge.markActive(null); }}
                    ><Icon d={X_ICON} /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {/* the pointer: its own element, outside the menu (the menu scrolls and clips), drawn over the menu's top edge so the two are joined */}
        <span class="hang-tip" data-hang="tip" aria-hidden="true" hidden={!listOpen} />
      </span>
      <div class="explore-save-feedback" data-visible={notice ? '' : undefined}>
        <p class="explore-save-note" role="status" data-explore="save-note">{notice ? WORDS[notice.kind] : ''}</p>
        {notice?.kind === 'cleared' ? (
          <button type="button" class="explore-save-undo" data-control="undo-new-case" onClick={() => caseBridge.undoNewChat()}>{W.undo}</button>
        ) : null}
      </div>
    </div>
  );
}
