'use client';

import { useState } from 'react';
import {
  formatAmount,
  satOptions,
  type InvoiceIssuer,
  type InvoiceItem,
} from '@/modules/invoice/domain/invoice';
import { SatAutocomplete, type SatSearch } from '@/modules/invoice/ui/sat-autocomplete.client';
import { Checkbox } from '@/shared/ui/checkbox';

/**
 * Sections shared by the signed-in request page and the guest `/facturacion`
 * detail: the issuer card and the order lines with their SAT codes.
 */

const CUSTOM_SAT = '__custom__';
export const CARD =
  'flex flex-col gap-3 rounded-lg border border-ds-border-subtle bg-ds-surface p-5';
export const SECTION_LABEL = 'text-sm font-bold tracking-wide text-ds-text-secondary';

/** Legacy `EmitterSection`: nothing without issuer data (the request page keeps the grid cell). */
export function IssuerCard({ issuer }: { readonly issuer: InvoiceIssuer | null }) {
  if (!issuer) return <div />;
  return (
    <section className={`${CARD} sm:flex-row sm:items-start`} aria-labelledby="emisor-title">
      <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-md bg-ds-surface-subtle">
        {issuer.logoBase64 ? (
          // A base64 logo from Magento: next/image adds nothing for a data url.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`data:image/png;base64,${issuer.logoBase64}`}
            alt="Logo"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <span className="text-xs font-bold tracking-wide text-ds-text">CHUPAPRECIOS</span>
        )}
      </div>
      <div className="flex flex-col gap-1 text-sm text-ds-text">
        <h2 id="emisor-title" className={SECTION_LABEL}>
          EMISOR
        </h2>
        {issuer.name ? <p className="font-bold">{issuer.name}</p> : null}
        {issuer.rfc ? <p>{issuer.rfc}</p> : null}
        {issuer.address ? <p>{issuer.address}</p> : null}
        {issuer.city ? <p>{issuer.city}</p> : null}
        {issuer.lugarExpedicion ? <p>Lugar de Expedición: {issuer.lugarExpedicion}</p> : null}
        {issuer.regimenFiscal ? <p>Régimen Fiscal: {issuer.regimenFiscal}</p> : null}
      </div>
    </section>
  );
}

interface ProductTableProps {
  /** The customer token of the signed-in search; the guest page passes `search` instead. */
  readonly token?: string | undefined;
  readonly search?: SatSearch | undefined;
  readonly items: readonly InvoiceItem[];
  readonly updating: boolean;
  /** Last column heading: "Total" (row totals) or "Precio" (the guest order's unit prices). */
  readonly totalLabel?: string;
  onChange(sku: string, code: string): Promise<boolean>;
  onUnauthorized?(): void;
}

/** Lines start in search mode without suggestions or without a code (legacy `ProductTable`). */
const startsCustom = (item: InvoiceItem): boolean =>
  item.satSuggestions.length === 0 || item.selectedSatCode === '';

/** Legacy `ProductTable`: Cant. | Clave SAT | Descripción SAT | Descripción | Total. */
export function ProductTable({
  token,
  search,
  items,
  updating,
  totalLabel = 'Total',
  onChange,
  onUnauthorized = () => undefined,
}: ProductTableProps) {
  const [custom, setCustom] = useState<Readonly<Record<string, boolean>>>(() =>
    Object.fromEntries(items.map((item) => [item.sku, startsCustom(item)])),
  );

  async function select(item: InvoiceItem, code: string, fromSearch: boolean): Promise<void> {
    const saved = await onChange(item.sku, code);
    // After a searched code is saved the line goes back to its list, now holding the code.
    if (saved && fromSearch) setCustom((current) => ({ ...current, [item.sku]: false }));
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-ds-border-subtle">
      <table className="w-full min-w-[640px] text-left text-sm text-ds-text">
        <thead className="bg-ds-surface-subtle text-ds-text-secondary">
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              Cant.
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Clave SAT
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Descripción SAT
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Descripción
            </th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">
              {totalLabel}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const options = satOptions(item);
            const searching = custom[item.sku] ?? startsCustom(item);
            const selectedOption = options.find((option) => option.code === item.selectedSatCode);
            return (
              <tr key={item.id} className="border-t border-ds-border-subtle align-top">
                <td className="px-4 py-3">{item.quantity}</td>
                <td className="min-w-56 px-4 py-3">
                  <div className="flex flex-col gap-2">
                    {searching ? (
                      <>
                        <SatAutocomplete
                          token={token}
                          search={search}
                          label={`Clave SAT de ${item.name}`}
                          initialValue=""
                          disabled={updating}
                          onSelect={(code) => void select(item, code, true)}
                          onUnauthorized={onUnauthorized}
                        />
                        <p className="text-xs text-ds-text-secondary">
                          Puedes ingresar un código SAT o buscarlo por texto
                        </p>
                      </>
                    ) : (
                      <select
                        aria-label={`Clave SAT de ${item.name}`}
                        disabled={updating}
                        value={item.selectedSatCode}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === CUSTOM_SAT) {
                            setCustom((current) => ({ ...current, [item.sku]: true }));
                          } else if (value !== '') {
                            void select(item, value, false);
                          }
                        }}
                        className="h-10 w-full cursor-pointer rounded-md border border-ds-border bg-ds-surface px-3 text-sm text-ds-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-focus disabled:bg-ds-surface-subtle"
                      >
                        <option value="">Seleccionar</option>
                        <option value={CUSTOM_SAT}>+ Agregar nueva clave SAT</option>
                        {options.map((option) => (
                          <option key={option.code} value={option.code}>
                            {option.code}
                          </option>
                        ))}
                      </select>
                    )}
                    <Checkbox
                      label="Otra clave SAT"
                      checked={searching}
                      disabled={item.selectedSatCode === ''}
                      onChange={(event) =>
                        setCustom((current) => ({ ...current, [item.sku]: event.target.checked }))
                      }
                    />
                  </div>
                </td>
                <td className="px-4 py-3">{selectedOption ? selectedOption.description : '-'}</td>
                <td className="px-4 py-3">{item.name}</td>
                <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                  {formatAmount(item.rowTotal)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
