/**
 * Fiscal data GraphQL documents, from the legacy `@chupaprecios/billing-module`
 * `graphql/billingOperations.gql.js` (same operation names and fields). The
 * legacy aliases (`id: entity_id`, `label: value`…) are dropped: the gateway
 * reads the schema names. None of these custom operations is in the cached
 * schema (O1), so the gateway parses every answer defensively.
 */

export const LIST_BILLING_DATA_QUERY = /* GraphQL */ `
  query CustomerInvoiceAddresses {
    customerBillingData {
      entity_id
      rfc
      razon_social
      persona_tipo
      regimen_fiscal
      codigo_postal
      uso_cfdi
      email
      is_default
      created_at
      updated_at
    }
  }
`;

export const REGIMENES_QUERY = /* GraphQL */ `
  query getFiscalRegiment {
    regimenesFiscales {
      value
      key
      fisica
      moral
      usos
    }
  }
`;

export const USOS_CFDI_QUERY = /* GraphQL */ `
  query getCfdis {
    getCfdis {
      key
      value
      fisica
      moral
    }
  }
`;

export const VALIDATE_RFC_QUERY = /* GraphQL */ `
  query validateRfcQuery($customerRfc: String!) {
    validateRfc(rfc: $customerRfc) {
      nombre
      nombreTimbrado
      rfc
    }
  }
`;

export const VALIDATE_FISCAL_DATA_QUERY = /* GraphQL */ `
  query validateBillingDetails($billingDetails: DatosFiscalesInput!) {
    validarDatosFiscales(input: $billingDetails) {
      codigo
      mensaje
      rfc {
        esValido
        estatus
        rfc
        usosCFDIPermitidos
      }
    }
  }
`;

export const CREATE_BILLING_DATA_MUTATION = /* GraphQL */ `
  mutation createBillingData($billingAddress: BillingDataInput!) {
    createBillingData(input: $billingAddress) {
      entity_id
      created_at
    }
  }
`;

export const UPDATE_BILLING_DATA_MUTATION = /* GraphQL */ `
  mutation updateBillingData($billingAddress: BillingDataInput!, $entityId: Int!) {
    updateBillingData(input: $billingAddress, entity_id: $entityId) {
      updated_at
    }
  }
`;

export const DELETE_BILLING_DATA_MUTATION = /* GraphQL */ `
  mutation deleteBillingData($entityId: Int!) {
    deleteBillingData(entity_id: $entityId)
  }
`;
