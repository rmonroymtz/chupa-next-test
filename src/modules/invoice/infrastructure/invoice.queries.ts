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

/*
 * Guest `/facturacion` documents, from the same legacy file (same operation
 * names, fields and inline inputs, so they do not depend on the backend's input
 * type names). Sent without a customer token: the number/email pair is the
 * proof of access Magento checks.
 */

export const GUEST_ORDER_QUERY = /* GraphQL */ `
  query GetGuestOrder($number: String!, $email: String!) {
    guestOrder(input: { number: $number, email: $email }) {
      number
      order_date
      status
      token
      billing_address {
        firstname
        lastname
        street
        city
        postcode
      }
      shipping_address {
        firstname
        lastname
        street
        city
      }
      items {
        product_name
        product_sku
        quantity_ordered
        product_sale_price {
          value
          currency
        }
        product {
          uid
          image {
            url
          }
        }
        sat_suggestions {
          codigo_sat
          description
          confidence
          rank
        }
        selected_codigo_sat
        selected_codigo_sat_description
      }
      total {
        subtotal {
          value
          currency
        }
        total_shipping {
          value
          currency
        }
        grand_total {
          value
          currency
        }
        discounts {
          label
          amount {
            value
            currency
          }
        }
      }
    }
  }
`;

export const GUEST_INVOICE_ACCESS_QUERY = /* GraphQL */ `
  query GetGuestInvoiceAccess($orderNumber: String!, $email: String!) {
    guestInvoiceAccess(input: { order_number: $orderNumber, email: $email }) {
      status
      invoice_max_days
      saved_fiscal_data {
        rfc
        razon_social
        persona_tipo
        regimen_fiscal
        codigo_postal
        uso_cfdi
        forma_pago
      }
      invoices {
        status
        uuid
        rfc
        pdf
        cfdiXml
        timbreXml
        zip
        invoiceId
      }
      request_status {
        requestId
        status
        canProceed
        validationSummary {
          totalProducts
          validatedProducts
          missingProducts
        }
      }
    }
  }
`;

/** `codigo` is "200" when the data is valid and "999" when it is not. */
export const VALIDATE_GUEST_FISCAL_DATA_MUTATION = /* GraphQL */ `
  mutation ValidateGuestFiscalData(
    $orderNumber: String!
    $email: String!
    $rfc: String!
    $nombreRazonSocial: String!
    $codigoPostal: String!
    $regimenFiscal: String!
  ) {
    validateGuestFiscalData(
      order_number: $orderNumber
      email: $email
      input: {
        rfc: $rfc
        nombreRazonSocial: $nombreRazonSocial
        codigoPostal: $codigoPostal
        regimenFiscal: $regimenFiscal
      }
    ) {
      codigo
      mensaje
      rfc {
        esValido
        usosCFDIPermitidos
      }
    }
  }
`;

export const REQUEST_GUEST_INVOICE_MUTATION = /* GraphQL */ `
  mutation RequestGuestInvoice(
    $orderNumber: String!
    $email: String!
    $rfc: String!
    $razonSocial: String!
    $codigoPostal: String!
    $regimenFiscal: String!
    $usoCfdi: String!
    $formaPago: String!
  ) {
    requestGuestInvoice(
      order_number: $orderNumber
      email: $email
      input: {
        rfc: $rfc
        razon_social: $razonSocial
        codigo_postal: $codigoPostal
        regimen_fiscal: $regimenFiscal
        uso_cfdi: $usoCfdi
        forma_pago: $formaPago
      }
    ) {
      success
      status
      requestId
      invoiceId
      message
      pdfBase64
      xmlBase64
    }
  }
`;

export const UPDATE_GUEST_SAT_CODE_MUTATION = /* GraphQL */ `
  mutation UpdateGuestOrderItemSatCode(
    $orderNumber: String!
    $email: String!
    $incrementId: String!
    $sku: String!
    $codigoSat: String!
  ) {
    updateGuestOrderItemSatCode(
      order_number: $orderNumber
      email: $email
      input: { increment_id: $incrementId, sku: $sku, codigo_sat: $codigoSat }
    ) {
      success
      message
      sku
      codigo_sat
      sat_description
      selected_codigo_sat
      selected_codigo_sat_description
    }
  }
`;
