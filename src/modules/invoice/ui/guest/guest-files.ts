import type { BillingRecord } from '@/modules/order/domain/order';
import {
  downloadInvoicePdf,
  downloadInvoiceXml,
  downloadInvoiceZip,
} from '@/modules/order/ui/invoice-files';
import { downloadBlob } from '@/shared/zip/download';
import { decodeBase64 } from '@/shared/zip/encoding';

/**
 * Guest invoice downloads over the order history helpers: a base64 PDF, the
 * CFDI XML raw or base64 (legacy `xmlPayloadToBlob`), and both in a zip (the
 * one Magento sends, else built from the two files).
 */

export interface GuestFiles {
  readonly pdf: string | null;
  readonly xml: string | null;
  /** A ready-made base64 zip (`guestInvoiceAccess.invoices[].zip`). */
  readonly zip?: string | null;
}

const recordOf = ({ pdf, xml }: GuestFiles): BillingRecord => ({
  status: null,
  uuid: null,
  rfc: null,
  pdf,
  cfdiXml: xml,
  orderIncrementId: null,
  errorMessage: null,
});

export function downloadGuestPdf(files: GuestFiles, baseName: string): boolean {
  return downloadInvoicePdf(recordOf(files), `${baseName}.pdf`);
}

export function downloadGuestXml(files: GuestFiles, baseName: string): boolean {
  return downloadInvoiceXml(recordOf(files), `${baseName}.xml`);
}

/** Whether "Descargar PDF y XML" has something to save. */
export function canDownloadBoth(files: GuestFiles): boolean {
  return Boolean(files.zip) || Boolean(files.pdf && files.xml);
}

export function downloadGuestZip(files: GuestFiles, baseName: string): boolean {
  if (files.zip) {
    try {
      const zip = decodeBase64(files.zip);
      downloadBlob(new Blob([zip], { type: 'application/zip' }), `${baseName}.zip`);
      return true;
    } catch {
      // An undecodable zip falls back to building one from the two files.
    }
  }
  return downloadInvoiceZip(recordOf(files), baseName);
}
