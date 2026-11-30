import 'server-only';
import {
  InvoiceGatewayError,
  type InvoiceGateway,
  type InvoiceGatewayErrorKind,
} from '@/modules/invoice/application/ports';
import type {
  InvoiceIssuer,
  InvoiceItem,
  InvoiceRecord,
  SatSuggestion,
} from '@/modules/invoice/domain/invoice';
import {
  INVOICE_ISSUER_QUERY,
  ORDER_BILLING_QUERY,
  ORDER_INVOICE_DETAILS_QUERY,
  SEARCH_SAT_CODES_QUERY,
  STAMP_INVOICE_MUTATION,
  UPDATE_SAT_CODE_MUTATION,
} from '@/modules/invoice/infrastructure/invoice.queries';
import { MagentoRequestError, type MagentoClient } from '@/shared/graphql/client';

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

type Raw = Record<string, unknown>;
const asRecord = (value: unknown): Raw | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : null;
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
/** Strings as given, finite numbers as text, anything else empty. */
const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
const asOptionalText = (value: unknown): string | null => asText(value) || null;
/** Numbers or numeric strings (Magento decimals often come as text). */
const asNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
};
/** Booleans, 0/1 or "0"/"1"; anything else is unknown. */
const asOptionalFlag = (value: unknown): boolean | null => {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
};

function mapRecord(raw: unknown): InvoiceRecord | null {
  const entry = asRecord(raw);
  if (!entry) return null;
  return {
    status: asOptionalText(entry.status),
    uuid: asOptionalText(entry.uuid),
    rfc: asOptionalText(entry.rfc),
    pdf: asOptionalText(entry.pdf),
    cfdiXml: asOptionalText(entry.cfdiXml),
    timbreXml: asOptionalText(entry.timbreXml),
    orderIncrementId: asOptionalText(entry.orderIncrementId),
    errorMessage: asOptionalText(entry.errorMessage),
  };
}

function mapSuggestion(raw: unknown): SatSuggestion | null {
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

/** Lines need a SKU: the SAT code update addresses them by it. */
function mapItem(raw: unknown): InvoiceItem | null {
  const entry = asRecord(raw);
  const sku = asText(entry?.sku).trim();
  if (!entry || sku === '') return null;
  return {
    id: asText(entry.order_item_id) || sku,
    sku,
    name: asText(entry.name),
    quantity: asNumber(entry.qty) ?? 0,
    rowTotal: asNumber(entry.row_total),
    satSuggestions: asList(entry.sat_suggestions).flatMap((item) => {
      const mapped = mapSuggestion(item);
      return mapped ? [mapped] : [];
    }),
    selectedSatCode: asText(entry.selected_codigo_sat).trim(),
    selectedSatDescription: asText(entry.selected_codigo_sat_description),
  };
}

/** Legacy `mapIssuerToEmisor`. */
function mapIssuer(raw: unknown): InvoiceIssuer | null {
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

/**
 * Magento invoice adapter. The customer token only travels in the
 * `Authorization` header; the client logs no variables or headers and errors
 * carry only the operation name.
 */
export function createMagentoInvoiceGateway(client: MagentoClient): InvoiceGateway {
  async function call(
    operationName: string,
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ): Promise<Raw | null> {
    try {
      const data = await client.request<unknown>({
        operationName,
        query,
        variables,
        headers: { Authorization: `Bearer ${token}` },
      });
      return asRecord(data);
    } catch (caught) {
      throw new InvoiceGatewayError(classify(caught), `Magento ${operationName} failed`, {
        cause: caught,
      });
    }
  }

  return {
    async getOrderBilling(token, incrementId) {
      const data = await call('Customer', ORDER_BILLING_QUERY, { incrementId }, token);
      const orders = asRecord(asRecord(data?.customer)?.orders);
      const order = asRecord(asList(orders?.items)[0]);
      return asList(order?.billing_data).flatMap((raw) => {
        const mapped = mapRecord(raw);
        return mapped ? [mapped] : [];
      });
    },

    async getOrderInvoiceDetails(token, incrementId) {
      const data = await call(
        'GetOrderInvoiceDetails',
        ORDER_INVOICE_DETAILS_QUERY,
        { incrementId },
        token,
      );
      const details = asRecord(data?.getOrderInvoiceDetails);
      if (!details) return null;
      return {
        incrementId: asText(details.order_increment_id),
        orderDate: asText(details.order_date),
        canRequestInvoice: asOptionalFlag(details.can_request_invoice),
        items: asList(details.items).flatMap((raw) => {
          const mapped = mapItem(raw);
          return mapped ? [mapped] : [];
        }),
      };
    },

    async getIssuer(token) {
      const data = await call('GetInvoiceIssuerData', INVOICE_ISSUER_QUERY, {}, token);
      return mapIssuer(data?.getInvoiceIssuerData);
    },

    async searchSatCodes(token, query) {
      const data = await call('GetSatCodes', SEARCH_SAT_CODES_QUERY, { query }, token);
      return asList(data?.searchSatCodes).flatMap((raw) => {
        const entry = asRecord(raw);
        const code = asText(entry?.codigo).trim();
        if (!entry || code === '') return [];
        return [{ code, description: asText(entry.descripcion), campo1: asText(entry.campo1) }];
      });
    },

    async updateSatCode(token, { incrementId, sku, code }) {
      const data = await call(
        'UpdateOrderItemSatCode',
        UPDATE_SAT_CODE_MUTATION,
        { input: { increment_id: incrementId, sku, codigo_sat: code } },
        token,
      );
      const answer = asRecord(data?.updateOrderItemSatCode);
      if (!answer) {
        throw new InvoiceGatewayError('failure', 'Magento updateOrderItemSatCode gave no answer');
      }
      return { success: asOptionalFlag(answer.success) === true, message: asText(answer.message) };
    },

    async stampInvoice(token, request) {
      const data = await call(
        'StampInvoice',
        STAMP_INVOICE_MUTATION,
        {
          input: {
            billingDataId: request.billingDataId,
            fiscalRegime: request.fiscalRegime,
            cfdiUsage: request.cfdiUsage,
            formaPago: request.formaPago,
            incrementID: request.incrementId,
          },
        },
        token,
      );
      const answer = asRecord(data?.stampInvoice);
      if (!answer) throw new InvoiceGatewayError('failure', 'Magento stampInvoice gave no answer');
      return {
        success: asOptionalFlag(answer.success) === true,
        status: asText(answer.status).trim().toLowerCase(),
        message: asText(answer.message),
      };
    },
  };
}
