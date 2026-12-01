// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProfileProvider } from '@/modules/account/ui/account-profile';
import { InvoiceProcessing } from '@/modules/invoice/ui/invoice-processing';
import { InvoiceReady } from '@/modules/invoice/ui/invoice-ready.client';

const actions = vi.hoisted(() => ({ invoiceFilesAction: vi.fn() }));
vi.mock('@/modules/invoice/ui/invoice-actions', () => actions);

const files = vi.hoisted(() => ({
  downloadInvoicePdf: vi.fn(),
  downloadInvoiceXml: vi.fn(),
  downloadInvoiceZip: vi.fn(),
}));
vi.mock('@/modules/order/ui/invoice-files', () => files);

const redirect = vi.hoisted(() => vi.fn());
vi.mock('@/modules/account/ui/browser-redirect', () => ({ redirectBrowser: redirect }));

const PROFILE = {
  firstName: 'Ana',
  middleName: '',
  lastName: 'Pérez',
  email: 'ana@example.mx',
  phone: null,
  photoUrl: null,
};
const RECORD = {
  status: 'completed',
  uuid: 'U-1',
  rfc: 'ABC010101AB1',
  pdf: 'JVBERi0=',
  cfdiXml: '<cfdi/>',
  timbreXml: '<t/>',
  orderIncrementId: '000012',
  errorMessage: null,
};

beforeEach(() => {
  actions.invoiceFilesAction.mockReset();
  Object.values(files).forEach((mock) => mock.mockReset());
  redirect.mockReset();
});
afterEach(cleanup);

describe('InvoiceProcessing', () => {
  it('shows the legacy copy and links', () => {
    render(<InvoiceProcessing incrementId="000012" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('FACTURA #000012');
    expect(screen.getByText('¡Tu Factura está en camino!')).toBeTruthy();
    expect(screen.getByText('Gracias por facturar tu orden')).toBeTruthy();
    expect(screen.getByText(/llegará a tu bandeja de entrada en las próximas horas/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a mi ordenes' }).getAttribute('href')).toBe(
      '/my-account/order-history',
    );
    expect(screen.getByRole('link', { name: 'continuar comprando' }).getAttribute('href')).toBe(
      '/',
    );
  });
});

describe('InvoiceReady', () => {
  function renderReady() {
    return render(
      <AccountProfileProvider profile={PROFILE} token="a.b.c">
        <InvoiceReady incrementId="000012" />
      </AccountProfileProvider>,
    );
  }

  it('downloads the PDF, the XML and both from billing_data', async () => {
    actions.invoiceFilesAction.mockResolvedValue({ status: 'ok', record: RECORD });
    renderReady();
    expect(await screen.findByText('¡Tu factura está lista!')).toBeTruthy();
    expect(actions.invoiceFilesAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      incrementId: '000012',
    });
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    fireEvent.click(screen.getByRole('button', { name: 'XML' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF y XML' }));
    expect(files.downloadInvoicePdf).toHaveBeenCalledWith(RECORD, 'factura-000012.pdf');
    expect(files.downloadInvoiceXml).toHaveBeenCalledWith(RECORD, 'factura-000012.xml');
    expect(files.downloadInvoiceZip).toHaveBeenCalledWith(RECORD, 'factura-000012');
  });

  it('disables the downloads without files', async () => {
    actions.invoiceFilesAction.mockResolvedValue({ status: 'ok', record: null });
    renderReady();
    await screen.findByText('¡Tu factura está lista!');
    expect(
      (screen.getByRole('button', { name: 'Descargar PDF y XML' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('drops the session on not_authorized and shows the load error', async () => {
    actions.invoiceFilesAction.mockResolvedValue({ status: 'not_authorized' });
    renderReady();
    await waitFor(() => expect(redirect).toHaveBeenCalledTimes(1));
    expect(String(redirect.mock.calls[0]?.[0])).toContain('/sign-in');
    cleanup();
    actions.invoiceFilesAction.mockResolvedValue({ status: 'failed' });
    renderReady();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
