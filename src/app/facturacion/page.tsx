import type { Metadata } from 'next';
import { GuestInvoicePage } from '@/modules/invoice/ui/guest/guest-invoice-page.client';

/** The legacy page sets only its title (`StoreTitle`, the active tab's), no robots rule. */
export const metadata: Metadata = { title: 'Generar factura' };

/**
 * Legacy `/facturacion` (`GuestRequestInvoicePage`): public guest invoicing,
 * no sign-in. A static route, so it wins over the catch-all CMS page. The flow
 * is a client island; every Magento call goes through its Server Actions.
 */
export default function FacturacionRoute() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-8">
      <GuestInvoicePage />
    </div>
  );
}
