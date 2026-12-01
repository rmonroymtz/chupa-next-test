/**
 * Signed-in invoice GraphQL documents, from the legacy
 * `@chupaprecios/billing-module` `graphql/billingOperations.gql.js` and
 * `SatAutocomplete` (same operation names and fields). None of these custom
 * operations is in the cached schema (O1), so the gateway parses every answer
 * defensively.
 */

export const ORDER_BILLING_QUERY = /* GraphQL */ `
  query Customer($incrementId: String!) {
    customer {
      orders(filter: { number: { eq: $incrementId } }) {
        items {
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
        }
      }
    }
  }
`;

export const ORDER_INVOICE_DETAILS_QUERY = /* GraphQL */ `
  query GetOrderInvoiceDetails($incrementId: String!) {
    getOrderInvoiceDetails(increment_id: $incrementId) {
      order_increment_id
      order_id
      order_date
      grand_total
      subtotal
      tax_amount
      discount_amount
      can_request_invoice
      classification_status
      items {
        order_item_id
        sku
        name
        qty
        price
        row_total
        tax_amount
        discount_amount
        sat_suggestions {
          codigo_sat
          description
          confidence
          rank
        }
        selected_codigo_sat
        selected_codigo_sat_description
      }
    }
  }
`;

export const INVOICE_ISSUER_QUERY = /* GraphQL */ `
  query GetInvoiceIssuerData {
    getInvoiceIssuerData {
      rfc
      business_name
      fiscal_regime
      address {
        street
        exterior_number
        interior_number
        neighborhood
        postal_code
        city
        state
        country
      }
      logo_base64
    }
  }
`;

export const SEARCH_SAT_CODES_QUERY = /* GraphQL */ `
  query GetSatCodes($query: String!) {
    searchSatCodes(query: $query) {
      codigo
      descripcion
      campo1
    }
  }
`;

export const UPDATE_SAT_CODE_MUTATION = /* GraphQL */ `
  mutation UpdateOrderItemSatCode($input: UpdateSatCodeInput!) {
    updateOrderItemSatCode(input: $input) {
      success
      message
      sku
      codigo_sat
      sat_description
    }
  }
`;

export const STAMP_INVOICE_MUTATION = /* GraphQL */ `
  mutation StampInvoice($input: StampInvoiceInput!) {
    stampInvoice(input: $input) {
      success
      message
      pdfBase64
      xmlBase64
      pdfUrl
      status
      requestId
      invoiceId
      validationUrl
      missingProducts
    }
  }
`;
