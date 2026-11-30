import 'server-only';
import {
  BillingGatewayError,
  type BillingDataInput,
  type BillingGateway,
  type BillingGatewayErrorKind,
  type BillingRecord,
  type FiscalDataCheck,
  type RegimenOption,
  type UsoCfdiOption,
} from '@/modules/billing/application/ports';
import { PERSON_TYPES, type PersonType } from '@/modules/billing/domain/billing';
import {
  CREATE_BILLING_DATA_MUTATION,
  DELETE_BILLING_DATA_MUTATION,
  LIST_BILLING_DATA_QUERY,
  REGIMENES_QUERY,
  UPDATE_BILLING_DATA_MUTATION,
  USOS_CFDI_QUERY,
  VALIDATE_FISCAL_DATA_QUERY,
  VALIDATE_RFC_QUERY,
} from '@/modules/billing/infrastructure/billing.queries';
import { MagentoRequestError, type MagentoClient } from '@/shared/graphql/client';

const NOT_AUTHORIZED_MESSAGES = ["The current customer isn't authorized", 'not authorized'];

function classify(caught: unknown): BillingGatewayErrorKind {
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
/** Strings as given, finite numbers as text (codes may come as numbers), anything else empty. */
const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
/** Magento custom resolvers answer flags as booleans, 0/1 or "0"/"1". */
const asFlag = (value: unknown): boolean =>
  value === true || value === 1 || value === '1' || value === 'true';
const asId = (value: unknown): number | null => {
  const id = typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : value;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
};
/** A list of codes, or a comma separated string of them. */
const asCodes = (value: unknown): string[] => {
  const entries = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return entries.map((entry) => asText(entry).trim()).filter(Boolean);
};
const asPersonType = (value: unknown): PersonType | '' => {
  const normalized = asText(value).trim().toLowerCase();
  return PERSON_TYPES.find((type) => type === normalized) ?? '';
};

function mapRecord(raw: unknown): BillingRecord | null {
  const entry = asRecord(raw);
  const id = asId(entry?.entity_id);
  if (!entry || id === null) return null;
  return {
    id,
    rfc: asText(entry.rfc),
    razonSocial: asText(entry.razon_social),
    personType: asPersonType(entry.persona_tipo),
    regimenFiscal: asText(entry.regimen_fiscal),
    postcode: asText(entry.codigo_postal),
    usoCfdi: asText(entry.uso_cfdi),
    email: asText(entry.email),
    isDefault: asFlag(entry.is_default),
    createdAt: asText(entry.created_at),
    updatedAt: asText(entry.updated_at),
  };
}

/** Catalog entries need a code and a label; others are dropped. */
function mapCatalog<T>(raw: unknown, build: (entry: Raw, code: string, label: string) => T): T[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const entry = asRecord(item);
    const code = asText(entry?.key).trim();
    const label = asText(entry?.value).trim();
    return entry && code !== '' && label !== '' ? [build(entry, code, label)] : [];
  });
}

/** The legacy `BillingDataInput`. */
function toMagentoInput(data: BillingDataInput): Record<string, string> {
  return {
    rfc: data.rfc,
    razon_social: data.razonSocial,
    persona_tipo: data.personType,
    regimen_fiscal: data.regimenFiscal,
    codigo_postal: data.postcode,
    uso_cfdi: data.usoCfdi,
  };
}

/**
 * Magento fiscal data adapter. The customer token only travels in the
 * `Authorization` header; the client logs no variables or headers and errors
 * carry only the operation name (RFCs and names are personal data).
 */
export function createMagentoBillingGateway(client: MagentoClient): BillingGateway {
  async function call<TData>(
    operationName: string,
    query: string,
    variables: Record<string, unknown>,
    token: string | null,
  ): Promise<TData> {
    try {
      return await client.request<TData>({
        operationName,
        query,
        variables,
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      });
    } catch (caught) {
      throw new BillingGatewayError(classify(caught), `Magento ${operationName} failed`, {
        cause: caught,
      });
    }
  }

  return {
    async listBillingData(token) {
      const data = await call<Raw | null>(
        'CustomerInvoiceAddresses',
        LIST_BILLING_DATA_QUERY,
        {},
        token,
      );
      if (!data) throw new BillingGatewayError('failure', 'Magento billing data list was empty');
      const records = data.customerBillingData;
      if (!Array.isArray(records)) return [];
      return records.flatMap((raw) => {
        const mapped = mapRecord(raw);
        return mapped ? [mapped] : [];
      });
    },

    async getRegimenes(token) {
      const data = await call<Raw | null>('getFiscalRegiment', REGIMENES_QUERY, {}, token);
      return mapCatalog(data?.regimenesFiscales, (entry, code, label): RegimenOption => ({
        code,
        label,
        fisica: asFlag(entry.fisica),
        moral: asFlag(entry.moral),
        usos: asCodes(entry.usos),
      }));
    },

    async getUsosCfdi(token) {
      const data = await call<Raw | null>('getCfdis', USOS_CFDI_QUERY, {}, token);
      return mapCatalog(data?.getCfdis, (entry, code, label): UsoCfdiOption => ({
        code,
        label,
        fisica: asFlag(entry.fisica),
        moral: asFlag(entry.moral),
      }));
    },

    async isRfcListed(token, rfc) {
      const data = await call<Raw | null>(
        'validateRfcQuery',
        VALIDATE_RFC_QUERY,
        { customerRfc: rfc },
        token,
      );
      const result = data?.validateRfc;
      if (Array.isArray(result)) return result.length > 0;
      return result !== null && result !== undefined;
    },

    async validateFiscalData(token, query) {
      const data = await call<Raw | null>(
        'validateBillingDetails',
        VALIDATE_FISCAL_DATA_QUERY,
        {
          billingDetails: {
            codigoPostal: query.postcode,
            nombreRazonSocial: query.name,
            rfc: query.rfc,
            ...(query.regimenFiscal ? { regimenFiscal: query.regimenFiscal } : {}),
          },
        },
        token,
      );
      const answer = asRecord(data?.validarDatosFiscales);
      if (!answer) {
        throw new BillingGatewayError('failure', 'Magento validarDatosFiscales gave no answer');
      }
      // The legacy reads `rfc` as a list (`const [{ isValid }] = …`); a single object is accepted too.
      const details = asRecord(Array.isArray(answer.rfc) ? answer.rfc[0] : answer.rfc);
      return {
        code: asText(answer.codigo),
        message: asText(answer.mensaje),
        valid: asFlag(details?.esValido),
        status: asText(details?.estatus),
        rfc: asText(details?.rfc),
        allowedUsosCfdi: asCodes(details?.usosCFDIPermitidos),
      } satisfies FiscalDataCheck;
    },

    async createBillingData(token, billing) {
      const data = await call<Raw | null>(
        'createBillingData',
        CREATE_BILLING_DATA_MUTATION,
        { billingAddress: toMagentoInput(billing) },
        token,
      );
      if (!asRecord(data?.createBillingData)) {
        throw new BillingGatewayError('failure', 'Magento createBillingData answered no record');
      }
    },

    async updateBillingData(token, id, billing) {
      const data = await call<Raw | null>(
        'updateBillingData',
        UPDATE_BILLING_DATA_MUTATION,
        { billingAddress: toMagentoInput(billing), entityId: id },
        token,
      );
      if (!asRecord(data?.updateBillingData)) {
        throw new BillingGatewayError('failure', 'Magento updateBillingData answered no record');
      }
    },

    async deleteBillingData(token, id) {
      const data = await call<Raw | null>(
        'deleteBillingData',
        DELETE_BILLING_DATA_MUTATION,
        { entityId: id },
        token,
      );
      // The legacy only checked for errors; a falsy or missing answer is read as a refusal.
      if (!data?.deleteBillingData) {
        throw new BillingGatewayError('failure', 'Magento deleteBillingData did not confirm');
      }
    },
  };
}
