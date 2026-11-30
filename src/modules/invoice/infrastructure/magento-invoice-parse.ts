import 'server-only';
import {
  InvoiceGatewayError,
  type InvoiceGatewayErrorKind,
} from '@/modules/invoice/application/ports';
import type { InvoiceIssuer, SatCode, SatSuggestion } from '@/modules/invoice/domain/invoice';
import { MagentoRequestError, type MagentoClient } from '@/shared/graphql/client';

/**
 * Defensive readers and the request helper shared by the signed-in and guest
 * invoice adapters (custom schema, O1).
 */

const NOT_AUTHORIZED_MESSAGES = ["The current customer isn't authorized", 'not authorized'];

function classify(caught: unknown): InvoiceGatewayErrorKind {
  if (
    caught instanceof MagentoRequestError &&
    caught.kind === 'graphql' &&
    caught.graphqlMessages.some((message) =>
      NOT_AUTHORIZED_MESSAGES.some((fragment) => message.includes(fragment)),
    )
  ) {
    return 'not_authorized';
  }
  return 'failure';
}

export type Raw = Record<string, unknown>;
export const asRecord = (value: unknown): Raw | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : null;
export const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
/** Strings as given, finite numbers as text, anything else empty. */
export const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
export const asOptionalText = (value: unknown): string | null => asText(value) || null;
/** Numbers or numeric strings (Magento decimals often come as text). */
export const asNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
};
/** Booleans, 0/1 or "0"/"1"; anything else is unknown. */
export const asOptionalFlag = (value: unknown): boolean | null => {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
};

/** Maps a list, dropping the entries the mapper rejects. */
export function mapList<T>(value: unknown, map: (raw: unknown) => T | null): T[] {
  return asList(value).flatMap((raw) => {
    const mapped = map(raw);
    return mapped === null ? [] : [mapped];
  });
}

export function mapSuggestion(raw: unknown): SatSuggestion | null {
  const entry = asRecord(raw);
  const code = asText(entry?.codigo_sat).trim();
  if (!entry || code === '') return null;
  return {
    code,
    description: asText(entry.description),
    confidence: asNumber(entry.confidence),
    rank: asNumber(entry.rank),
  };
}

/** A `searchSatCodes` entry; entries without a code are dropped. */
export function mapSatCode(raw: unknown): SatCode | null {
  const entry = asRecord(raw);
  const code = asText(entry?.codigo).trim();
  if (!entry || code === '') return null;
  return { code, description: asText(entry.descripcion), campo1: asText(entry.campo1) };
}

/** Legacy `mapIssuerToEmisor`. */
export function mapIssuer(raw: unknown): InvoiceIssuer | null {
  const entry = asRecord(raw);
  if (!entry) return null;
  const address = asRecord(entry.address) ?? {};
  const part = (key: string) => asText(address[key]).trim();
  const interior = part('interior_number');
  return {
    name: asText(entry.business_name),
    rfc: asText(entry.rfc),
    address: [
      part('street'),
      part('exterior_number'),
      interior ? `INT ${interior}` : '',
      part('neighborhood'),
    ]
      .filter(Boolean)
      .join(' '),
    city: [part('city'), part('state')].filter(Boolean).join(', '),
    lugarExpedicion: [part('postal_code'), part('city')].filter(Boolean).join(' '),
    regimenFiscal: asText(entry.fiscal_regime),
    logoBase64: asText(entry.logo_base64),
  };
}

export type InvoiceCall = (
  operationName: string,
  query: string,
  variables: Record<string, unknown>,
  /** Null sends no `Authorization` header (guest). */
  token: string | null,
) => Promise<Raw | null>;

/**
 * One Magento request. The token only travels in the `Authorization` header;
 * the client logs no variables or headers and errors carry only the operation.
 */
export function createInvoiceCall(client: MagentoClient): InvoiceCall {
  return async (operationName, query, variables, token) => {
    try {
      const data = await client.request<unknown>({
        operationName,
        query,
        variables,
        ...(token === null ? {} : { headers: { Authorization: `Bearer ${token}` } }),
      });
      return asRecord(data);
    } catch (caught) {
      throw new InvoiceGatewayError(classify(caught), `Magento ${operationName} failed`, {
        cause: caught,
      });
    }
  };
}
