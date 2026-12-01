import type { PersonType } from '@/modules/billing/domain/billing';

/** A saved fiscal data record (legacy `customerBillingData`). */
export interface BillingRecord {
  /** Magento `entity_id`. */
  readonly id: number;
  readonly rfc: string;
  readonly razonSocial: string;
  /** Empty when Magento answers an unknown person type. */
  readonly personType: PersonType | '';
  readonly regimenFiscal: string;
  readonly postcode: string;
  readonly usoCfdi: string;
  readonly email: string;
  readonly isDefault: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What the form saves (legacy `BillingDataInput`). */
export interface BillingDataInput {
  readonly rfc: string;
  readonly razonSocial: string;
  readonly personType: PersonType;
  readonly regimenFiscal: string;
  readonly postcode: string;
  readonly usoCfdi: string;
}

/** A `regimenesFiscales` entry: `key` is the SAT code, `value` its label, `usos` its usos de CFDI. */
export interface RegimenOption {
  readonly code: string;
  readonly label: string;
  readonly fisica: boolean;
  readonly moral: boolean;
  readonly usos: readonly string[];
}

/** A `getCfdis` entry. */
export interface UsoCfdiOption {
  readonly code: string;
  readonly label: string;
  readonly fisica: boolean;
  readonly moral: boolean;
}

/** What `validarDatosFiscales` checks (legacy `DatosFiscalesInput`, no regimen). */
export interface FiscalDataQuery {
  readonly rfc: string;
  readonly postcode: string;
  /** Razón social or name. */
  readonly name: string;
  /** Sent by the invoice request (legacy); the fiscal data form validates without it. */
  readonly regimenFiscal?: string;
}

/** The `validarDatosFiscales` answer. Missing RFC details read as not valid. */
export interface FiscalDataCheck {
  readonly code: string;
  readonly message: string;
  readonly valid: boolean;
  /** SAT status, shown when the data is not valid. */
  readonly status: string;
  readonly rfc: string;
  readonly allowedUsosCfdi: readonly string[];
}

export type BillingGatewayErrorKind = 'not_authorized' | 'failure';

export class BillingGatewayError extends Error {
  override readonly name = 'BillingGatewayError';
  constructor(
    readonly kind: BillingGatewayErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/**
 * Magento fiscal data operations (custom schema, unverified on the real
 * Magento: answers are parsed defensively). Every method rejects with a
 * {@link BillingGatewayError}. A `null` token sends no `Authorization` header.
 */
export interface BillingGateway {
  listBillingData(token: string): Promise<readonly BillingRecord[]>;
  getRegimenes(token: string | null): Promise<readonly RegimenOption[]>;
  getUsosCfdi(token: string | null): Promise<readonly UsoCfdiOption[]>;
  /** True when `validateRfc` answers anything: the legacy reads any result as a blacklisted RFC. */
  isRfcListed(token: string | null, rfc: string): Promise<boolean>;
  validateFiscalData(token: string | null, query: FiscalDataQuery): Promise<FiscalDataCheck>;
  createBillingData(token: string, data: BillingDataInput): Promise<void>;
  updateBillingData(token: string, id: number, data: BillingDataInput): Promise<void>;
  deleteBillingData(token: string, id: number): Promise<void>;
}
