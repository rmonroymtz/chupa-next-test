// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingRecord } from '@/modules/billing/application/ports';
import { AccountProfileProvider } from '@/modules/account/ui/account-profile';
import { BillingAddresses } from '@/modules/billing/ui/billing-addresses.client';
import { encodePersisted } from '@/modules/cart/domain/browser-persistence';

const actions = vi.hoisted(() => ({
  listBillingDataAction: vi.fn(),
  getBillingCatalogsAction: vi.fn(),
  deleteBillingDataAction: vi.fn(),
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
  ],
  usosCfdi: [{ code: 'G03', label: 'Gastos en general', fisica: true, moral: true }],
};
const record = (overrides: Partial<BillingRecord> = {}): BillingRecord => ({
  id: 3,
  rfc: 'ABC010101AB1',
  razonSocial: 'Chupaprecios SA de CV',
  personType: 'moral',
  regimenFiscal: '601',
  postcode: '22010',
  usoCfdi: 'G03',
  email: '',
  isDefault: true,
  createdAt: '',
  updatedAt: '',
  ...overrides,
});
const COMPANY = record();
const PERSON = record({
  id: 4,
  rfc: 'GODE561231GR8',
  razonSocial: 'Ana Pérez',
  personType: 'fisica',
  regimenFiscal: '605',
  usoCfdi: 'D01',
  isDefault: false,
});

function renderSection() {
  window.localStorage.setItem(TOKEN_KEY, encodePersisted('a.b.c', Date.now()));
  return render(
    <AccountProfileProvider profile={PROFILE} token="a.b.c">
      <BillingAddresses />
    </AccountProfileProvider>,
  );
}

const card = (rfc: string) => screen.getByRole('listitem', { name: rfc });

beforeEach(() => {
  Object.values(actions).forEach((mock) => mock.mockReset());
  actions.getBillingCatalogsAction.mockResolvedValue(CATALOGS);
  redirect.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

describe('BillingAddresses', () => {
  it('lists the records as legacy cards with catalog labels and the add link', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [COMPANY, PERSON] });
    renderSection();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'DIRECCIONES DE FACTURACIÓN' }),
    ).toBeTruthy();
    await screen.findByText('ABC010101AB1');
    expect(actions.listBillingDataAction).toHaveBeenCalledWith({ token: 'a.b.c' });
    const company = within(card('ABC010101AB1'));
    expect(company.getByText('Principal')).toBeTruthy();
    for (const text of [
      'Razón social:',
      'Chupaprecios SA de CV',
      'Tipo de persona:',
      'Moral',
      'CP:',
      '22010',
      'Régimen fiscal:',
      '601 - General de Ley Personas Morales',
      'Uso de CFDI:',
      'G03 - Gastos en general',
    ]) {
      expect(company.getByText(text)).toBeTruthy();
    }
    const person = within(card('GODE561231GR8'));
    expect(person.queryByText('Principal')).toBeNull();
    expect(person.getByText('Física')).toBeTruthy();
    expect(person.getByText('605')).toBeTruthy();
    expect(
      person.getByRole('link', { name: 'Editar RFC GODE561231GR8' }).getAttribute('href'),
    ).toBe('/my-account/billing-address/4?callbackUrl=%2Fmy-account%2Faddress-book');
    expect(screen.getByRole('link', { name: 'Agregar RFC' }).getAttribute('href')).toBe(
      '/my-account/billing-address',
    );
  });

  it('shows the legacy empty text with the SAT link and the add link', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [] });
    renderSection();

    const link = await screen.findByRole('link', { name: 'Constancia de Situación Fiscal' });
    expect(link.getAttribute('href')).toBe(
      'https://www.sat.gob.mx/aplicacion/login/43824/genera-tu-constancia-de-situacion-fiscal',
    );
    expect(link.parentElement?.textContent).toBe(
      'Derivado disposiciones fiscales, para la emisión de CFDI versión 4.0 solicitamos amablemente confirmar sus datos fiscales conforme a su Constancia de Situación Fiscal para generar sus facturas cuando usted lo solicite.',
    );
    expect(screen.getByRole('link', { name: 'Agregar RFC' }).getAttribute('href')).toBe(
      '/my-account/billing-address',
    );
    expect(screen.queryAllByRole('listitem')).toEqual([]);
  });

  it('asks to confirm with Eliminar / Cancelar, then deletes and drops the card', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [COMPANY, PERSON] });
    actions.deleteBillingDataAction.mockResolvedValue({ status: 'saved' });
    renderSection();
    await screen.findByText('GODE561231GR8');

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar RFC GODE561231GR8' }));
    fireEvent.click(within(card('GODE561231GR8')).getByRole('button', { name: 'Cancelar' }));
    expect(actions.deleteBillingDataAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar RFC GODE561231GR8' }));
    fireEvent.click(within(card('GODE561231GR8')).getByRole('button', { name: 'Eliminar' }));

    await waitFor(() => expect(screen.queryByText('GODE561231GR8')).toBeNull());
    expect(actions.deleteBillingDataAction).toHaveBeenCalledWith({ token: 'a.b.c', id: 4 });
    expect(screen.getByText('ABC010101AB1')).toBeTruthy();
  });

  it('keeps the card and says so when the delete fails', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [PERSON] });
    actions.deleteBillingDataAction.mockResolvedValue({ status: 'failed' });
    renderSection();
    await screen.findByText('GODE561231GR8');

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar RFC GODE561231GR8' }));
    fireEvent.click(within(card('GODE561231GR8')).getByRole('button', { name: 'Eliminar' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'No pudimos eliminar los datos de facturación. Inténtalo de nuevo.',
    );
    expect(screen.getByText('GODE561231GR8')).toBeTruthy();
  });

  it('shows the codes alone when the catalogs cannot be read', async () => {
    actions.getBillingCatalogsAction.mockResolvedValue({ status: 'failed' });
    actions.listBillingDataAction.mockResolvedValue({ status: 'ok', records: [COMPANY] });
    renderSection();
    expect(await screen.findByText('601')).toBeTruthy();
    expect(screen.getByText('G03')).toBeTruthy();
  });

  it('shows the load error when the list cannot be read', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'failed' });
    renderSection();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Algo salió mal. Por favor, actualiza la página e inténtalo de nuevo.',
    );
  });

  it('drops a token Magento rejects and sends the shopper to sign in', async () => {
    actions.listBillingDataAction.mockResolvedValue({ status: 'not_authorized' });
    renderSection();
    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('/sign-in?from=%2Fmy-account%2Faddress-book'),
    );
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
