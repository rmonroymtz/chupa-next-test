import 'server-only';
import { InvoiceGatewayError, type InvoiceGateway } from '@/modules/invoice/application/ports';
import type { InvoiceItem, InvoiceRecord } from '@/modules/invoice/domain/invoice';
import {
  INVOICE_ISSUER_QUERY,
  ORDER_BILLING_QUERY,
  ORDER_INVOICE_DETAILS_QUERY,
  SEARCH_SAT_CODES_QUERY,
  STAMP_INVOICE_MUTATION,
  UPDATE_SAT_CODE_MUTATION,
} from '@/modules/invoice/infrastructure/invoice.queries';
import {
  asList,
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
import type { MagentoClient } from '@/shared/graphql/client';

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

/**
 * Magento invoice adapter. The customer token only travels in the
 * `Authorization` header; the client logs no variables or headers and errors
 * carry only the operation name.
 */
export function createMagentoInvoiceGateway(client: MagentoClient): InvoiceGateway {
  const call = createInvoiceCall(client);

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
      return mapList(data?.searchSatCodes, mapSatCode);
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
