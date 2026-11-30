/**
 * Order history GraphQL documents, from the legacy PWA Studio storefront so
 * both apps send Magento the same operations:
 * - `GetCustomerOrders`, `CustomerInvoices`: the chupaprecios-pwa override of
 *   peregrine `talons/OrderHistoryPage/orderHistoryPage.gql.js` (without the
 *   unused number filter).
 * - `estafetaTrackingHistory`: the override of venia-ui
 *   `OrderHistoryPage/OrderDetails/EstafetaTracking` (it includes the two fields
 *   `@chupaprecios/order-history` `useOrderStatus` reads).
 * - `CustomerInvoiceAddresses`: `@chupaprecios/billing-module`
 *   `billingOperations.gql.js`, reduced to `entity_id` (only its presence is read here).
 * `billing_data`, `customerInvoices`, `estafetaTrackingHistory` and
 * `customerBillingData` are custom Magento fields: their answers are parsed defensively.
 */

export const CUSTOMER_ORDERS_QUERY = /* GraphQL */ `
  query GetCustomerOrders($pageSize: Int!, $sort: CustomerOrderSortInput, $currentPage: Int = 1) {
    customer {
      orders(pageSize: $pageSize, sort: $sort, currentPage: $currentPage) {
        items {
          billing_address {
            city
            country_code
            firstname
            lastname
            postcode
            region
            street
            telephone
          }
          billing_data {
            cfdiXml
            createdAt
            errorMessage
            invoiceId
            orderIncrementId
            pdf
            requestId
            rfc
            status
            timbre
            timbreXml
            updatedAt
            uuid
            zip
          }
          id
          invoices {
            id
          }
          items {
            id
            product_name
            product_sale_price {
              currency
              value
            }
            product_sku
            product_url_key
            selected_options {
              label
              value
            }
            quantity_ordered
          }
          number
          order_date
          payment_methods {
            name
            type
            additional_data {
              name
              value
            }
          }
          shipments {
            id
            tracking {
              number
            }
          }
          shipping_address {
            city
            country_code
            firstname
            lastname
            postcode
            region
            street
            telephone
          }
          shipping_method
          status
          state
          purchase_order
          total {
            discounts {
              amount {
                currency
                value
              }
            }
            grand_total {
              currency
              value
            }
            subtotal {
              currency
              value
            }
            total_shipping {
              currency
              value
            }
            total_tax {
              currency
              value
            }
          }
        }
        page_info {
          current_page
          total_pages
        }
        total_count
      }
    }
  }
`;

export const CUSTOMER_INVOICES_QUERY = /* GraphQL */ `
  query CustomerInvoices($incrementId: String!) {
    customerInvoices(increment_id: $incrementId) {
      cfdiXml
      createdAt
      invoiceId
      orderIncrementId
      pdf
      timbre
      timbreXml
      updatedAt
      uuid
      errorMessage
      requestId
      status
      zip
    }
  }
`;

export const ESTAFETA_TRACKING_QUERY = /* GraphQL */ `
  query estafetaTrackingHistory($incrementId: String!) {
    estafetaTrackingHistory(increment_id: $incrementId) {
      carrier
      carrier_title
      service
      status
      signedby
      deliverydate
      deliverytime
      delivery_location
      progressdetail {
        activity
        deliverylocation
        deliverytime
        deliverydate
      }
      tracking_number
    }
  }
`;

export const CUSTOMER_BILLING_DATA_QUERY = /* GraphQL */ `
  query CustomerInvoiceAddresses {
    customerBillingData {
      entity_id
    }
  }
`;

/**
 * One order by number for "Volver a comprar": the item fields the legacy
 * `useReorder` reads from the order (`toReorderItem`), plus the status the
 * server checks. Magento's standard `CustomerOrdersFilterInput.number`.
 */
export const REORDER_ORDER_QUERY = /* GraphQL */ `
  query ReorderOrderItems($number: String!) {
    customer {
      orders(filter: { number: { eq: $number } }, pageSize: 1) {
        items {
          number
          status
          items {
            id
            product_name
            product_sale_price {
              currency
              value
            }
            product_sku
            product_url_key
            quantity_ordered
          }
        }
      }
    }
  }
`;
