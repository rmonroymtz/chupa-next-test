'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  satSearchQuery,
  splitSatDescription,
  type SatCode,
} from '@/modules/invoice/domain/invoice';
import type { SearchSatCodesResult } from '@/modules/invoice/application/invoice-service';
import { searchSatCodesAction } from '@/modules/invoice/ui/invoice-actions';

/** Legacy debounce of the SAT search. */
export const SAT_SEARCH_DEBOUNCE_MS = 500;

type Search =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'done'; readonly codes: readonly SatCode[] };

/** A SAT code search; the guest page searches without a token. */
export type SatSearch = (
  query: string,
) => Promise<SearchSatCodesResult | { readonly status: 'failed' }>;

interface SatAutocompleteProps {
  /** The customer token for the signed-in search (used when `search` is not given). */
  readonly token?: string | undefined;
  /** Replaces the signed-in search (guest flow). */
  readonly search?: SatSearch | undefined;
  /** Accessible name of the text box (one per order line). */
  readonly label: string;
  readonly initialValue: string;
  readonly disabled: boolean;
  onSelect(code: string): void;
  /** A rejected token: the page drops the session. */
  onUnauthorized(): void;
}

/**
 * Legacy `SatAutocomplete`: "Buscar clave SAT..." searches `searchSatCodes`
 * from 2 characters, 500 ms after the last keystroke; a suggestion sets the
 * line's code.
 */
export function SatAutocomplete({
  token,
  search: searchCodes,
  label,
  initialValue,
  disabled,
  onSelect,
  onUnauthorized,
}: SatAutocompleteProps) {
  const listId = useId();
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<Search>({ kind: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      latest.current += 1;
    },
    [],
  );

  function runSearch(query: string): void {
    const request = ++latest.current;
    setSearch({ kind: 'loading' });
    const run = searchCodes ?? ((text: string) => searchSatCodesAction({ token, query: text }));
    void run(query)
      .catch(() => ({ status: 'failed' }) as const)
      .then((result) => {
        if (request !== latest.current) return;
        if (result.status === 'not_authorized') {
          onUnauthorized();
          return;
        }
        setSearch({ kind: 'done', codes: result.status === 'ok' ? result.codes : [] });
      });
  }

  function onChange(next: string): void {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    const query = satSearchQuery(next);
    if (query === null) {
      latest.current += 1;
      setOpen(false);
      setSearch({ kind: 'idle' });
      return;
    }
    setOpen(true);
    timer.current = setTimeout(() => runSearch(query), SAT_SEARCH_DEBOUNCE_MS);
  }

  function choose(code: SatCode): void {
    setValue(code.code);
    setOpen(false);
    onSelect(code.code);
  }

  return (
    <div className="relative">
      <input
        type="text"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        role="combobox"
        value={value}
        disabled={disabled}
        placeholder="Buscar clave SAT..."
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          if (satSearchQuery(value) !== null) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
        }}
        className="h-10 w-full rounded-md border border-ds-border bg-ds-surface px-3 text-sm text-ds-text placeholder:text-ds-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus disabled:bg-ds-surface-subtle"
      />
      {open ? (
        <div
          id={listId}
          className="absolute top-full right-0 left-0 z-10 mt-1 max-h-64 overflow-y-auto rounded-md border border-ds-border-subtle bg-ds-surface shadow-md"
        >
          {search.kind === 'done' && search.codes.length > 0 ? (
            <ul className="flex flex-col py-1">
              {search.codes.map((code) => {
                const { code: shown, title } = splitSatDescription(code.description);
                return (
                  <li key={code.code}>
                    <button
                      type="button"
                      onClick={() => choose(code)}
                      className="w-full px-3 py-2 text-left text-sm text-ds-text hover:bg-ds-surface-subtle focus-visible:bg-ds-surface-subtle focus-visible:outline-none"
                    >
                      <strong>{shown || code.code}</strong>
                      {title ? (
                        <>
                          &nbsp;-&nbsp;<span>{title}</span>
                        </>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p role="status" className="px-3 py-2 text-sm text-ds-text-secondary">
              {search.kind === 'done' ? 'No se encontraron resultados' : 'Buscando...'}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
