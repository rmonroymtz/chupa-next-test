import 'server-only';
import {
  OrderGatewayError,
  type OrderGateway,
  type OrderGatewayErrorKind,
} from '@/modules/order/application/ports';
import type {
  BillingRecord,
  CustomerOrder,
  EstafetaTracking,
  Money,
  OrderAddress,
  OrderItem,
  TrackingEvent,
} from '@/modules/order/domain/order';
import { ORDER_PAGE_SIZE } from '@/modules/order/domain/order-rules';
import {
  CUSTOMER_BILLING_DATA_QUERY,
  CUSTOMER_INVOICES_QUERY,
  CUSTOMER_ORDERS_QUERY,
  ESTAFETA_TRACKING_QUERY,
  REORDER_ORDER_QUERY,
} from '@/modules/order/infrastructure/order.queries';
import { MagentoRequestError, type MagentoClient } from '@/shared/graphql/client';

const NOT_AUTHORIZED_MESSAGES = ["The current customer isn't authorized", 'not authorized'];

function classify(caught: unknown): OrderGatewayErrorKind {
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
const asString = (value: unknown): string => (typeof value === 'string' ? value : '');
const asText = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const asList = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const records = (value: unknown): Raw[] =>
  asList(value).flatMap((entry): Raw[] => {
    const record = asRecord(entry);
    return record ? [record] : [];
  });

function mapMoney(value: unknown): Money | null {
  const money = asRecord(value);
  const amount = asNumber(money?.value);
  return money && amount !== null ? { value: amount, currency: asString(money.currency) } : null;
}

function mapAddress(value: unknown): OrderAddress | null {
  const address = asRecord(value);
  if (!address) return null;
  return {
    firstName: asString(address.firstname),
    lastName: asString(address.lastname),
    street: asList(address.street)
      .map(asString)
      .filter((line) => line !== ''),
    city: asString(address.city),
    region: asString(address.region),
    postcode: asString(address.postcode),
    countryCode: asString(address.country_code),
    telephone: asString(address.telephone),
  };
}

/** A `billing_data` / `customerInvoices` record: custom fields, each one optional. */
function mapBillingRecord(raw: Raw): BillingRecord {
  return {
    status: asText(raw.status),
    uuid: asText(raw.uuid),
    rfc: asText(raw.rfc),
    pdf: asText(raw.pdf),
    cfdiXml: asText(raw.cfdiXml),
    orderIncrementId: asText(raw.orderIncrementId),
    errorMessage: asText(raw.errorMessage),
  };
}

function mapItem(raw: Raw): OrderItem {
  return {
    id: asString(raw.id),
    name: asString(raw.product_name),
    sku: asString(raw.product_sku),
    urlKey: asString(raw.product_url_key),
    salePrice: mapMoney(raw.product_sale_price),
    options: records(raw.selected_options).map((option) => ({
      label: asString(option.label),
      value: asString(option.value),
    })),
    quantity: asNumber(raw.quantity_ordered) ?? 0,
  };
}

function mapOrder(value: unknown): CustomerOrder | null {
  const order = asRecord(value);
  const number = asText(order?.number);
  if (!order || !number) return null;
  const total = asRecord(order.total);
  const firstShipment = records(order.shipments)[0];
  const firstTracking = records(firstShipment?.tracking)[0];
  return {
    id: asString(order.id),
    number,
    orderDate: asString(order.order_date),
    status: asString(order.status),
    items: records(order.items).map(mapItem),
    billingAddress: mapAddress(order.billing_address),
    shippingAddress: mapAddress(order.shipping_address),
    billingData: records(order.billing_data).map(mapBillingRecord),
    invoiceIds: records(order.invoices).flatMap((invoice) => asText(invoice.id) ?? []),
    paymentMethods: records(order.payment_methods).flatMap((method) => asText(method.name) ?? []),
    trackingNumber: asText(firstTracking?.number),
    shippingMethod: asText(order.shipping_method),
    purchaseOrder: asText(order.purchase_order),
    totals: {
      subtotal: mapMoney(total?.subtotal),
      discounts: records(total?.discounts).flatMap((discount) => mapMoney(discount.amount) ?? []),
      tax: mapMoney(total?.total_tax),
      shipping: mapMoney(total?.total_shipping),
      grandTotal: mapMoney(total?.grand_total),
    },
  };
}

function mapTracking(value: unknown): EstafetaTracking | null {
  const tracking = asRecord(asList(value)[0]);
  if (!tracking) return null;
  return {
    trackingNumber: asText(tracking.tracking_number),
    status: asText(tracking.status),
    signedBy: asText(tracking.signedby),
    deliveryDate: asText(tracking.deliverydate),
    deliveryTime: asText(tracking.deliverytime),
    deliveryLocation: asText(tracking.delivery_location),
    progress: records(tracking.progressdetail).map((event): TrackingEvent => ({
      activity: asString(event.activity),
      location: asString(event.deliverylocation),
      date: asString(event.deliverydate),
      time: asString(event.deliverytime),
    })),
  };
}

/**
 * Magento order history adapter. The customer token only travels in the
 * `Authorization` header; the client logs no variables or headers and errors
 * carry only the operation name (orders hold personal and fiscal data).
 */
export function createMagentoOrderGateway(client: MagentoClient): OrderGateway {
  async function call<TData>(
    operationName: string,
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ): Promise<TData> {
    try {
      return await client.request<TData>({
        operationName,
        query,
        variables,
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (caught) {
      throw new OrderGatewayError(classify(caught), `Magento ${operationName} failed`, {
        cause: caught,
      });
    }
  }

  return {
    async listOrders(token, currentPage) {
      const data = await call<{ customer: { orders?: unknown } | null } | null>(
        'GetCustomerOrders',
        CUSTOMER_ORDERS_QUERY,
        {
          pageSize: ORDER_PAGE_SIZE,
          currentPage,
          sort: { sort_field: 'CREATED_AT', sort_direction: 'DESC' },
        },
        token,
      );
      const orders = asRecord(data?.customer?.orders);
      if (!orders) throw new OrderGatewayError('failure', 'Magento returned no customer orders');
      const pageInfo = asRecord(orders.page_info);
      const mapped = asList(orders.items).flatMap((raw) => mapOrder(raw) ?? []);
      return {
        orders: mapped,
        currentPage: asNumber(pageInfo?.current_page) ?? currentPage,
        totalPages: asNumber(pageInfo?.total_pages) ?? currentPage,
        totalCount: asNumber(orders.total_count) ?? mapped.length,
      };
    },

    async customerInvoices(token, incrementId) {
      const data = await call<{ customerInvoices?: unknown } | null>(
        'CustomerInvoices',
        CUSTOMER_INVOICES_QUERY,
        { incrementId },
        token,
      );
      return records(data?.customerInvoices).map(mapBillingRecord);
    },

    async estafetaTracking(token, incrementId) {
      const data = await call<{ estafetaTrackingHistory?: unknown } | null>(
        'estafetaTrackingHistory',
        ESTAFETA_TRACKING_QUERY,
        { incrementId },
        token,
      );
      return mapTracking(data?.estafetaTrackingHistory);
    },

    async hasFiscalData(token) {
      const data = await call<{ customerBillingData?: unknown } | null>(
        'CustomerInvoiceAddresses',
        CUSTOMER_BILLING_DATA_QUERY,
        {},
        token,
      );
      return records(data?.customerBillingData).length > 0;
    },

    async orderForReorder(token, number) {
      const data = await call<{ customer: { orders?: unknown } | null } | null>(
        'ReorderOrderItems',
        REORDER_ORDER_QUERY,
        { number },
        token,
      );
      const order = records(asRecord(data?.customer?.orders)?.items).find(
        (candidate) => asText(candidate.number) === number,
      );
      return order
        ? { number, status: asString(order.status), items: records(order.items).map(mapItem) }
        : null;
    },
  };
}
