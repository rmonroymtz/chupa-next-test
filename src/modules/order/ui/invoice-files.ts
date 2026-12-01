import type { BillingRecord } from '@/modules/order/domain/order';
import { downloadBlob } from '@/shared/zip/download';
import { decodeBase64, xmlBytes } from '@/shared/zip/encoding';
import { createStoredZip } from '@/shared/zip/zip';

/**
 * Invoice downloads of the order history (legacy JSZip helpers of
 * `InvoiceActionsBadge` and `useBillingInformation`, without the dependency):
 * the base64 `pdf` and the `cfdiXml` (raw or base64) of a CFDI record.
 */

const pdfBytes = (record: BillingRecord): Uint8Array<ArrayBuffer> | null => {
  if (!record.pdf) return null;
  try {
    return decodeBase64(record.pdf);
  } catch {
    return null;
  }
};

/** `{baseName}.zip` holding `{baseName}.pdf` and `{baseName}.xml`; `null` when a file is missing. */
export function invoiceZip(
  record: BillingRecord,
  baseName: string,
): Uint8Array<ArrayBuffer> | null {
  const pdf = pdfBytes(record);
  if (!pdf || !record.cfdiXml) return null;
  return createStoredZip([
    { name: `${baseName}.pdf`, data: pdf },
    { name: `${baseName}.xml`, data: xmlBytes(record.cfdiXml) },
  ]);
}

/** Saves the zip; `false` when the record lacks a file. */
export function downloadInvoiceZip(record: BillingRecord, baseName: string): boolean {
  const zip = invoiceZip(record, baseName);
  if (!zip) return false;
  downloadBlob(new Blob([zip], { type: 'application/zip' }), `${baseName}.zip`);
  return true;
}

export function downloadInvoicePdf(record: BillingRecord, fileName: string): boolean {
  const pdf = pdfBytes(record);
  if (!pdf) return false;
  downloadBlob(new Blob([pdf], { type: 'application/pdf' }), fileName);
  return true;
}

export function downloadInvoiceXml(record: BillingRecord, fileName: string): boolean {
  if (!record.cfdiXml) return false;
  downloadBlob(new Blob([xmlBytes(record.cfdiXml)], { type: 'application/xml' }), fileName);
  return true;
}
