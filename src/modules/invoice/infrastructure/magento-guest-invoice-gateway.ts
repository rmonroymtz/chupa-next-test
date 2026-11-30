import 'server-only';
import { InvoiceGatewayError, type GuestInvoiceGateway } from '@/modules/invoice/application/ports';
import { PERSON_TYPES, type PersonType } from '@/modules/billing/domain/billing';
import {
  parseAllowedUsosCfdi,
  type GuestInvoiceDocument,
  type GuestOrderItem,
  type Money,
  type SavedFiscalData,
} from '@/modules/invoice/domain/guest-invoice';
import {
  GUEST_INVOICE_ACCESS_QUERY,
  GUEST_ORDER_QUERY,
  INVOICE_ISSUER_QUERY,
  REQUEST_GUEST_INVOICE_MUTATION,
  SEARCH_SAT_CODES_QUERY,
  UPDATE_GUEST_SAT_CODE_MUTATION,
  VALIDATE_GUEST_FISCAL_DATA_MUTATION,
} from '@/modules/invoice/infrastructure/invoice.queries';
import {
  asNumber,
  asOptionalFlag,
  asOptionalText,
  asRecord,
  asText,
  createInvoiceCall,
  mapIssuer,
  mapList,
  mapSatCode,
  mapSuggestion,
} from '@/modules/invoice/infrastructure/magento-invoice-parse';
import { MagentoRequestError, type MagentoClient } from '@/shared/graphql/client';

function mapMoney(raw: unknown): Money | null {
  const entry = asRecord(raw);
  const value = asNumber(entry?.value);
  if (!entry || value === null) return null;
  return { value, currency: asText(entry.currency) || 'MXN' };
}

/** Lines need a SKU: the SAT code update addresses them by it. */
function mapGuestItem(raw: unknown): GuestOrderItem | null {
  const entry = asRecord(raw);
  const sku = asText(entry?.product_sku).trim();
  if (!entry || sku === '') return null;
  const price = mapMoney(entry.product_sale_price);
  return {
    id: sku,
    sku,
    name: asText(entry.product_name),
    quantity: asNumber(entry.quantity_ordered) ?? 0,
    rowTotal: price?.value ?? null,
    price,
    imageUrl: asOptionalText(asRecord(asRecord(entry.product)?.image)?.url),
    satSuggestions: mapList(entry.sat_suggestions, mapSuggestion),
    selectedSatCode: asText(entry.selected_codigo_sat).trim(),
    selectedSatDescription: asText(entry.selected_codigo_sat_description),
  };
}

function mapDiscount(raw: unknown) {
  const entry = asRecord(raw);
  const amount = mapMoney(entry?.amount);
  if (!entry || !amount) return null;
  return { label: asText(entry.label), amount };
}

const toPersonType = (value: unknown): PersonType | '' => {
  const text = asText(value).trim().toLowerCase();
  return PERSON_TYPES.find((type) => type === text) ?? '';
};

function mapSavedFiscalData(raw: unknown): SavedFiscalData | null {
  const entry = asRecord(raw);
  if (!entry) return null;
  return {
    rfc: asText(entry.rfc).trim(),
    razonSocial: asText(entry.razon_social),
    personType: toPersonType(entry.persona_tipo),
    regimenFiscal: asText(entry.regimen_fiscal).trim(),
    postcode: asText(entry.codigo_postal).trim(),
    usoCfdi: asText(entry.uso_cfdi).trim(),
    formaPago: asText(entry.forma_pago).trim(),
  };
}

function mapDocument(raw: unknown): GuestInvoiceDocument | null {
  const entry = asRecord(raw);
  if (!entry) return null;
  return {
    status: asOptionalText(entry.status),
    uuid: asOptionalText(entry.uuid),
    rfc: asOptionalText(entry.rfc),
    pdf: asOptionalText(entry.pdf),
    cfdiXml: asOptionalText(entry.cfdiXml),
    timbreXml: asOptionalText(entry.timbreXml),
    zip: asOptionalText(entry.zip),
    invoiceId: asOptionalText(entry.invoiceId),
  };
}

/** The customer validation answers `rfc` as a list; the guest one as an object. Both are read. */
const firstRfcDetails = (value: unknown) => asRecord(Array.isArray(value) ? value[0] : value);

/**
 * Magento guest invoice adapter: no `Authorization` header; the number/email
 * pair travels as variables, which the client never logs.
 */
export function createMagentoGuestInvoiceGateway(client: MagentoClient): GuestInvoiceGateway {
  const call = createInvoiceCall(client);
  const answerOf = (data: Record<string, unknown> | null, field: string) => {
    const answer = asRecord(data?.[field]);
    if (!answer) throw new InvoiceGatewayError('failure', `Magento ${field} gave no answer`);
    return answer;
  };

  return {
    async getGuestOrder({ orderNumber, email }) {
      let data;
      try {
        data = await call('GetGuestOrder', GUEST_ORDER_QUERY, { number: orderNumber, email }, null);
      } catch (caught) {
        // Magento answers a pair with no match by failing the field (no such
        // entity, invalid input or "please login"): for a guest all of them
        // mean the same dead end. Transport failures stay failures.
        const cause = caught instanceof InvoiceGatewayError ? caught.cause : undefined;
        if (cause instanceof MagentoRequestError && cause.kind === 'graphql') return null;
        throw caught;
      }
      const order = asRecord(data?.guestOrder);
      if (!order) return null;
      const total = asRecord(order.total);
      return {
        number: asText(order.number) || orderNumber,
        orderDate: asText(order.order_date),
        status: asText(order.status),
        hasAccessToken: asText(order.token) !== '',
        items: mapList(order.items, mapGuestItem),
        totals: {
          subtotal: mapMoney(total?.subtotal),
          shipping: mapMoney(total?.total_shipping),
          grandTotal: mapMoney(total?.grand_total),
          discounts: mapList(total?.discounts, mapDiscount),
        },
      };
    },

    async getGuestInvoiceAccess({ orderNumber, email }) {
      const data = await call(
        'GetGuestInvoiceAccess',
        GUEST_INVOICE_ACCESS_QUERY,
        { orderNumber, email },
        null,
      );
      const access = asRecord(data?.guestInvoiceAccess);
      if (!access) return null;
      const request = asRecord(access.request_status);
      return {
        status: asText(access.status).trim().toUpperCase() || null,
        invoiceMaxDays: asNumber(access.invoice_max_days),
        savedFiscalData: mapSavedFiscalData(access.saved_fiscal_data),
        invoices: mapList(access.invoices, mapDocument),
        requestStatus: request
          ? {
              requestId: asText(request.requestId),
              status: asText(request.status),
              canProceed: asOptionalFlag(request.canProceed),
            }
          : null,
      };
    },

    async validateGuestFiscalData({ orderNumber, email }, query) {
      const data = await call(
        'ValidateGuestFiscalData',
        VALIDATE_GUEST_FISCAL_DATA_MUTATION,
        {
          orderNumber,
          email,
          rfc: query.rfc,
          nombreRazonSocial: query.name,
          codigoPostal: query.postcode,
          regimenFiscal: query.regimenFiscal,
        },
        null,
      );
      const answer = answerOf(data, 'validateGuestFiscalData');
      const rfc = firstRfcDetails(answer.rfc);
      return {
        code: asText(answer.codigo).trim(),
        message: asText(answer.mensaje),
        valid: asOptionalFlag(rfc?.esValido) === true,
        allowedUsosCfdi: parseAllowedUsosCfdi(rfc?.usosCFDIPermitidos),
      };
    },

    async updateGuestSatCode({ orderNumber, email }, { sku, code }) {
      const data = await call(
        'UpdateGuestOrderItemSatCode',
        UPDATE_GUEST_SAT_CODE_MUTATION,
        { orderNumber, email, incrementId: orderNumber, sku, codigoSat: code },
        null,
      );
      const answer = answerOf(data, 'updateGuestOrderItemSatCode');
      // The selected pair is what the line now carries: it wins when sent (legacy).
      return {
        success: asOptionalFlag(answer.success),
        message: asText(answer.message),
        sku: asText(answer.sku).trim() || sku,
        code: asText(answer.selected_codigo_sat).trim() || asText(answer.codigo_sat).trim() || code,
        description:
          asText(answer.selected_codigo_sat_description) || asText(answer.sat_description),
      };
    },

    async requestGuestInvoice({ orderNumber, email }, request) {
      const data = await call(
        'RequestGuestInvoice',
        REQUEST_GUEST_INVOICE_MUTATION,
        {
          orderNumber,
          email,
          rfc: request.rfc,
          razonSocial: request.razonSocial,
          codigoPostal: request.postcode,
          regimenFiscal: request.regimenFiscal,
          usoCfdi: request.usoCfdi,
          formaPago: request.formaPago,
        },
        null,
      );
      const answer = answerOf(data, 'requestGuestInvoice');
      return {
        success: asOptionalFlag(answer.success),
        status: asText(answer.status).trim().toLowerCase(),
        requestId: asText(answer.requestId),
        invoiceId: asText(answer.invoiceId),
        message: asText(answer.message),
        pdfBase64: asOptionalText(answer.pdfBase64),
        xmlBase64: asOptionalText(answer.xmlBase64),
      };
    },

    async getIssuer() {
      const data = await call('GetInvoiceIssuerData', INVOICE_ISSUER_QUERY, {}, null);
      return mapIssuer(data?.getInvoiceIssuerData);
    },

    async searchSatCodes(query) {
      const data = await call('GetSatCodes', SEARCH_SAT_CODES_QUERY, { query }, null);
      return mapList(data?.searchSatCodes, mapSatCode);
    },
  };
}
