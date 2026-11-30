// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingRecord } from '@/modules/billing/application/ports';
import { AccountProfileProvider } from '@/modules/account/ui/account-profile';
import { BillingForm } from '@/modules/billing/ui/billing-form.client';
import { encodePersisted } from '@/modules/cart/domain/browser-persistence';

const actions = vi.hoisted(() => ({
  getBillingCatalogsAction: vi.fn(),
  listBillingDataAction: vi.fn(),
  saveBillingDataAction: vi.fn(),
}));
vi.mock('@/modules/billing/ui/billing-actions', () => actions);

const redirect = vi.hoisted(() => vi.fn());
vi.mock('@/modules/account/ui/browser-redirect', () => ({ redirectBrowser: redirect }));

const TOKEN_KEY = 'M2_VENIA_BROWSER_PERSISTENCE__signin_token';
const PROFILE = {
  firstName: 'Ana',
  middleName: '',
  lastName: 'Pérez',
  email: 'ana@example.mx',
  phone: null,
  photoUrl: null,
};
const CATALOGS = {
  status: 'ok',
  regimenes: [
    { code: '601', label: 'General de Ley Personas Morales', fisica: false, moral: true, usos: [] },
    { code: '605', label: 'Sueldos y Salarios', fisica: true, moral: false, usos: [] },
  ],
  usosCfdi: [
    { code: 'G03', label: 'Gastos en general', fisica: true, moral: true },
    { code: 'I01', label: 'Construcciones', fisica: false, moral: true },
    { code: 'D01', label: 'Honorarios médicos', fisica: true, moral: false },
  ],
};
const SAVED: BillingRecord = {
  id: 3,
  rfc: 'GODE561231GR8',
  razonSocial: 'Ana Pérez',
  personType: 'fisica',
  regimenFiscal: '605',
  postcode: '22010',
  usoCfdi: 'D01',
  email: '',
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};

function renderForm(props: { entityId?: number; callbackUrl?: string | null } = {}) {
  window.localStorage.setItem(TOKEN_KEY, encodePersisted('a.b.c', Date.now()));
  return render(
    <AccountProfileProvider profile={PROFILE} token="a.b.c">
      <BillingForm entityId={props.entityId} callbackUrl={props.callbackUrl ?? null} />
    </AccountProfileProvider>,
  );
}

const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const optionLabels = (label: string | RegExp) =>
  Array.from((screen.getByLabelText(label) as HTMLSelectElement).options).map(
    (option) => option.textContent,
  );
const change = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fillMoral() {
  await screen.findByLabelText(/Tipo de persona/);
  change(/Tipo de persona/, 'moral');
  change(/RFC/, 'abc010101ab1');
  change(/Código postal/, '22010');
  change(/Razón social/, 'Chupaprecios SA de CV');
  change(/Régimen fiscal/, '601');
  change(/Uso de CFDI/, 'G03');
}

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  actions.getBillingCatalogsAction.mockResolvedValue(CATALOGS);
  redirect.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

describe('BillingForm', () => {
  it('shows the legacy header, disclaimer and required note', async () => {
    renderForm();
    expect(
      await screen.findByRole('heading', { name: 'Agregar o editar datos de facturación' }),
    ).toBeTruthy();
    expect(await screen.findByText('*Este campo es obligatorio')).toBeTruthy();
    expect(screen.getByText('Constancia de Situación Fiscal')).toBeTruthy();
    expect(actions.getBillingCatalogsAction).toHaveBeenCalledWith({ token: 'a.b.c' });
    expect(actions.listBillingDataAction).not.toHaveBeenCalled();
  });

  it('uppercases the RFC and keeps digits only in the postcode while typing', async () => {
    renderForm();
    await screen.findByLabelText(/RFC/);
    change(/RFC/, 'gode-561231 gr8xyz');
    change(/Código postal/, '22a01-09');
    expect(field(/RFC/).value).toBe('GODE561231GR8');
    expect(field(/Código postal/).value).toBe('22010');
  });

  it('labels the name by person type and filters regimen and CFDI by it', async () => {
    renderForm();
    await screen.findByLabelText(/Tipo de persona/);
    expect(optionLabels(/Tipo de persona/)).toEqual(['Selecciona', 'Moral', 'Fisica']);
    expect(optionLabels(/Régimen fiscal/)).toEqual(['Selecciona un tipo de persona']);
    expect(field(/Nombre\(s\)/).disabled).toBe(true);

    change(/Tipo de persona/, 'moral');
    expect(screen.getByLabelText(/Razón social/)).toBeTruthy();
    expect(optionLabels(/Régimen fiscal/)).toEqual([
      'Selecciona un regimen',
      'General de Ley Personas Morales',
    ]);
    expect(optionLabels(/Uso de CFDI/)).toEqual(['Selecciona un uso de Regimen']);
    change(/Régimen fiscal/, '601');
    expect(optionLabels(/Uso de CFDI/)).toEqual([
      'Selecciona un uso de CFDI',
      'Gastos en general',
      'Construcciones',
    ]);
    change(/Uso de CFDI/, 'G03');

    change(/Tipo de persona/, 'fisica');
    expect(screen.getByLabelText(/Nombre\(s\)/)).toBeTruthy();
    expect(optionLabels(/Régimen fiscal/)).toEqual(['Selecciona un regimen', 'Sueldos y Salarios']);
    expect((screen.getByLabelText(/Régimen fiscal/) as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText(/Uso de CFDI/) as HTMLSelectElement).value).toBe('');
  });

  it('shows the legacy validation messages and does not submit', async () => {
    renderForm();
    await screen.findByLabelText(/Tipo de persona/);
    change(/RFC/, 'ABC0101');
    change(/Código postal/, '220');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('El RFC ingresado es incorrecto.')).toBeTruthy();
    expect(screen.getByText('El código postal debe tener 5 dígitos.')).toBeTruthy();
    expect(screen.getAllByText('Este campo es obligatorio').length).toBe(4);
    expect(actions.saveBillingDataAction).not.toHaveBeenCalled();
  });

  it('creates the record and returns to the address book', async () => {
    actions.saveBillingDataAction.mockResolvedValue({ status: 'saved' });
    renderForm();
    await fillMoral();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/my-account/address-book'));
    expect(actions.saveBillingDataAction).toHaveBeenCalledWith({
      token: 'a.b.c',
      id: null,
      data: {
        personType: 'moral',
        rfc: 'ABC010101AB1',
        postcode: '22010',
        razonSocial: 'Chupaprecios SA de CV',
        regimenFiscal: '601',
        usoCfdi: 'G03',
      },
    });
  });

  it('finishes an invoice request: its submit text and its callback', async () => {
    actions.saveBillingDataAction.mockResolvedValue({ status: 'saved' });
    renderForm({ callbackUrl: '/my-account/request-invoice/100001' });
    await fillMoral();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y terminar factura' }));
    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/my-account/request-invoice/100001'),
    );
  });

  it('never follows an external callback', async () => {
    actions.saveBillingDataAction.mockResolvedValue({ status: 'saved' });
    renderForm({ callbackUrl: '//evil.com' });
    await fillMoral();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/my-account/address-book'));
  });

  it('edits a record read by entity id and updates it', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [SAVED] });
    actions.saveBillingDataAction.mockResolvedValue({ status: 'saved' });
    renderForm({ entityId: 3, callbackUrl: '/my-account/address-book' });

    await waitFor(() => expect(field(/RFC/).value).toBe('GODE561231GR8'));
    expect(field(/Nombre\(s\)/).value).toBe('Ana Pérez');
    expect((screen.getByLabelText(/Régimen fiscal/) as HTMLSelectElement).value).toBe('605');
    expect((screen.getByLabelText(/Uso de CFDI/) as HTMLSelectElement).value).toBe('D01');
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/my-account/address-book'));
    expect(actions.saveBillingDataAction).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'a.b.c', id: 3 }),
    );
  });

  it('tells the shopper when the record does not exist', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [SAVED] });
    renderForm({ entityId: 99 });
    expect(await screen.findByText('No encontramos estos datos de facturación.')).toBeTruthy();
  });

  it('shows the legacy blacklist error and the SAT message', async () => {
    actions.saveBillingDataAction.mockResolvedValueOnce({ status: 'rfc_blacklisted' });
    renderForm();
    await fillMoral();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'RFC ABC010101AB1 is in black list',
    );

    actions.saveBillingDataAction.mockResolvedValueOnce({
      status: 'invalid_fiscal_data',
      message: 'RFC no registrado en el padrón',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('RFC no registrado en el padrón'),
    );
    expect(redirect).not.toHaveBeenCalled();
  });

  it('drops a token Magento rejects and sends the shopper to sign in', async () => {
    actions.saveBillingDataAction.mockResolvedValue({ status: 'not_authorized' });
    renderForm();
    await fillMoral();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/sign-in?from=%2Fmy-account%2Fbilling-address'),
    );
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('shows the load error when the catalogs cannot be read', async () => {
    actions.getBillingCatalogsAction.mockResolvedValue({ status: 'failed' });
    renderForm();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.',
    );
  });
});
