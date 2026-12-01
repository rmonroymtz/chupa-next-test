import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request received by a mock backend. */
export interface RecordedCall {
  readonly service: 'magento' | 'chapi';
  /** GraphQL operation name, or the CHAPI path. */
  readonly operation: string;
  readonly body: Record<string, unknown>;
  /** `Authorization` header as received (cart operations of signed-in shoppers). */
  readonly authorization?: string;
  /** Position in the shared event order (see `MockBackends.nextSeq`) when the request arrived. */
  readonly receivedSeq: number;
  /** Event order position when the mock finished responding (after any delay). */
  respondedSeq?: number;
  /** Event order position when the client closed the request before any response (e.g. its timeout). */
  abortedSeq?: number;
}

export interface ChapiScenario {
  readonly status?: number;
  readonly body?: unknown;
  readonly delayMs?: number;
}

export interface MockBackendsConfig {
  /** `route()` payloads by url; `'outage'` answers HTTP 503. Unknown urls resolve null. */
  readonly routes: Readonly<Record<string, Record<string, unknown> | 'outage'>>;
  /**
   * `storeConfig` payload; `'outage'` answers HTTP 503. Changeable at runtime
   * with `MockBackends.setStoreConfig`.
   */
  readonly storeConfig: Record<string, unknown> | 'outage';
  /**
   * `cmsPage` payloads by identifier; `'outage'` answers HTTP 503. Unknown
   * identifiers answer Magento's "doesn't exist" GraphQL error.
   */
  readonly cmsPages?: Readonly<Record<string, Record<string, unknown> | 'outage'>>;
  /**
   * `CategoryByUid` categories by uid; `'outage'` answers HTTP 503. Unknown
   * uids answer an empty `categoryList` (Magento's missing or disabled
   * category). The store's category suffix is `.html`.
   */
  readonly categories?: Readonly<Record<string, Record<string, unknown> | 'outage'>>;
  /**
   * `CategoryProducts` items by category uid, paginated like Magento with the
   * requested `pageSize`; `'outage'` answers HTTP 503. Unknown uids have no
   * products.
   */
  readonly categoryProducts?: Readonly<
    Record<string, readonly Record<string, unknown>[] | 'outage'>
  >;
  /** `products(filter: {url_key: {in}})` items by url key. */
  readonly productsByUrlKey?: Readonly<Record<string, Record<string, unknown>>>;
  /**
   * `HeaderMenu` payload (`storeConfig` + `categoryList`); `'outage'` answers
   * HTTP 503. Unset answers HTTP 400 like any unknown operation. Changeable
   * at runtime with `MockBackends.setMenu`.
   */
  readonly menu?: Record<string, unknown> | 'outage';
  /**
   * `GetRandomProducts` answers by the `type` variable (`tendency`,
   * `also_bought`, `recently`): `body` is the whole GraphQL payload. Unset (or
   * an unknown type) answers HTTP 400 like any unknown operation, so the
   * recommendation sliders stay hidden. Changeable with
   * `MockBackends.setRandomProducts`.
   */
  readonly randomProducts?: Readonly<Record<string, ChapiScenario>>;
  /** Delay before answering `HeaderMenu`; changeable with `MockBackends.setMenuDelay`. */
  readonly menuDelayMs?: number;
  /** CHAPI answers by `${store}:${sku}`; unknown keys answer an empty `data`. */
  readonly chapi: Readonly<Record<string, ChapiScenario>>;
  /**
   * CHAPI `/api/v1/search/` answers by `${store}:${query}:${filters}` when
   * that key exists, else by `${store}:${query}` (store = the CHAPI store of
   * the request body); unknown keys answer CHAPI's `no_results` envelope.
   */
  readonly chapiSearch?: Readonly<Record<string, ChapiScenario>>;
  /**
   * CHAPI `/api/v1/search/sort_by` answers by `${store}:${query}`; unknown
   * keys answer an `ok` envelope without options.
   */
  readonly chapiSortBy?: Readonly<Record<string, ChapiScenario>>;
  readonly chapiDefaultDelayMs: number;
}

export interface MockBackends {
  readonly magentoUrl: string;
  readonly chapiUrl: string;
  readonly calls: RecordedCall[];
  /**
   * Next position in one monotonic event order shared by the mocks and the
   * test client (same process). Ordering assertions compare positions instead
   * of wall-clock timestamps, so they never depend on timer resolution.
   */
  nextSeq(): number;
  callsTo(service: RecordedCall['service'], operation?: string): RecordedCall[];
  /** Replaces the `HeaderMenu` answer for the following requests. */
  setMenu(menu: MockBackendsConfig['menu']): void;
  /** Delays the following `HeaderMenu` answers by `ms`. */
  setMenuDelay(ms: number): void;
  /** Replaces the `StoreConfig` answer for the following requests. */
  setStoreConfig(storeConfig: MockBackendsConfig['storeConfig']): void;
  /** Replaces the `GetRandomProducts` answers for the following requests. */
  setRandomProducts(randomProducts: MockBackendsConfig['randomProducts']): void;
  /** Cart ids the mock Magento knows, with their items (see the cart operations). */
  readonly carts: ReadonlyMap<string, MockCartItem[]>;
  reset(): void;
  close(): Promise<void>;
}

export interface MockCartItem {
  readonly sku: string;
  quantity: number;
  readonly vendor: string;
}

/** Starts mock Magento GraphQL and CHAPI HTTP servers that record every request. */
export async function startMockBackends(config: MockBackendsConfig): Promise<MockBackends> {
  const calls: RecordedCall[] = [];
  let seq = 0;
  const nextSeq = () => ++seq;
  let menu = config.menu;
  let storeConfig = config.storeConfig;
  let randomProducts = config.randomProducts;
  let menuDelayMs = config.menuDelayMs ?? 0;
  const carts = new Map<string, MockCartItem[]>();
  let customerState = initialCustomerState();
  let orderState = initialOrderState();

  const magento = createServer((req, res) => {
    if (req.method === 'GET' && req.url?.startsWith(MOCK_SOCIAL_LOGIN_PATH)) {
      answerSocialLoginPopup(res);
      return;
    }
    void handle(req, res, nextSeq, async (body) => {
      const operation = String(body.operationName ?? '');
      const call = record('magento', operation, body, res, req.headers.authorization);
      const variables = (body.variables ?? {}) as Record<string, unknown>;
      let response: { status: number; body: unknown };
      const randomScenario =
        operation === 'GetRandomProducts' ? randomProducts?.[String(variables.type)] : undefined;
      if (operation === 'ProductByRoute') {
        const route = config.routes[String(variables.url)];
        response =
          route === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : { status: 200, body: { data: { route: route ?? null } } };
      } else if (operation === 'CmsPage') {
        const identifier = String(variables.identifier);
        const page = config.cmsPages?.[identifier];
        response =
          page === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : page
              ? { status: 200, body: { data: { cmsPage: page } } }
              : {
                  status: 200,
                  body: {
                    errors: [
                      { message: `The CMS page with the "${identifier}" ID doesn't exist.` },
                    ],
                    data: { cmsPage: null },
                  },
                };
      } else if (operation === 'CategoryByUid') {
        const category = config.categories?.[String(variables.uid)];
        response =
          category === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : {
                status: 200,
                body: {
                  data: {
                    storeConfig: { store_code: 'default', category_url_suffix: '.html' },
                    categoryList: category ? [category] : [],
                  },
                },
              };
      } else if (operation === 'CategoryProducts') {
        const items = config.categoryProducts?.[String(variables.uid)] ?? [];
        response =
          items === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : answerCategoryProducts(
                items,
                Number(variables.currentPage),
                Number(variables.pageSize),
              );
      } else if (operation === 'ProductsByUrlKeys') {
        const keys = Array.isArray(variables.urlKeys) ? variables.urlKeys.map(String) : [];
        const items = keys.flatMap((key) => config.productsByUrlKey?.[key] ?? []);
        response = { status: 200, body: { data: { products: { items } } } };
      } else if (operation === 'HeaderMenu' && menu !== undefined) {
        await delay(menuDelayMs);
        response =
          menu === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : { status: 200, body: { data: menu } };
      } else if (randomScenario !== undefined) {
        await delay(randomScenario.delayMs ?? 0);
        response = { status: randomScenario.status ?? 200, body: randomScenario.body ?? {} };
      } else if (CART_OPERATIONS.has(operation)) {
        response = { status: 200, body: answerCart(operation, variables, carts) };
      } else if (ADDRESS_OPERATIONS.has(operation)) {
        response = {
          status: 200,
          body: answerAddress(operation, variables, req.headers.authorization, customerState),
        };
      } else if (operation === 'GetRegions') {
        response = {
          status: 200,
          body: { data: { country: { id: 'MX', available_regions: MOCK_REGIONS } } },
        };
      } else if (operation === 'getSepomexData') {
        response = {
          status: 200,
          body: {
            data: {
              getSepomexData: {
                city: { key: '1', label: 'Tijuana' },
                municipio: 'Tijuana',
                neighborhoods: [],
                state: { key: '2', label: 'Baja California' },
              },
            },
          },
        };
      } else if (operation === 'AddressFormConfig') {
        // No Amasty field list (the storefront falls back to the default Mexican fields), with
        // Google suggestions on: the e2e tests replace `window.google` with a fake.
        response = {
          status: 200,
          body: {
            data: {
              storeConfig: {
                amasty_checkout_manage_checkout_fields: null,
                amasty_checkout_customer_address_street_lines: 2,
                amasty_checkout_geolocation_google_address_suggestion: true,
                amasty_checkout_geolocation_google_api_key: 'mock-google-key',
              },
            },
          },
        };
      } else if (operation === 'SocialLoginConfig') {
        // Amasty social login on for the sign-in forms; the button opens this mock's popup page.
        const login = `http://${req.headers.host ?? '127.0.0.1'}${MOCK_SOCIAL_LOGIN_PATH}`;
        response = {
          status: 200,
          body: {
            data: {
              storeConfig: {
                store_code: 'default',
                amsociallogin_general_enabled: true,
                amsociallogin_general_login_position: 'popup',
              },
              amSocialLoginButtonConfig: [
                { type: 'google', label: 'Google', url: `${login}?type=google` },
                { type: 'facebook', label: 'Facebook', url: `${login}?type=facebook` },
              ],
            },
          },
        };
      } else if (operation === 'GetCustomerAfterSignIn') {
        response = {
          status: 200,
          body:
            req.headers.authorization === `Bearer ${MOCK_CUSTOMER_TOKEN}`
              ? {
                  data: {
                    customer: {
                      email: customerState.customer.email,
                      firstname: customerState.customer.firstname,
                      lastname: customerState.customer.lastname,
                      is_subscribed: false,
                    },
                  },
                }
              : NOT_AUTHORIZED,
        };
      } else if (operation === 'SocialLoginAccountData') {
        response = {
          status: 200,
          body:
            req.headers.authorization === `Bearer ${MOCK_CUSTOMER_TOKEN}`
              ? { data: { amSocialLoginAccountData: [] } }
              : NOT_AUTHORIZED,
        };
      } else if (operation === 'resetPassword') {
        response = { status: 200, body: answerResetPassword(variables, customerState) };
      } else if (CUSTOMER_OPERATIONS.has(operation)) {
        response = {
          status: 200,
          body: answerCustomer(operation, variables, req.headers.authorization, customerState),
        };
      } else if (operation === 'StoreConfig') {
        response =
          storeConfig === 'outage'
            ? { status: 503, body: { message: 'Service Unavailable' } }
            : { status: 200, body: { data: { storeConfig } } };
      } else if (ORDER_INVOICE_OPERATIONS.has(operation)) {
        response = {
          status: 200,
          body: answerOrderInvoice(operation, variables, req.headers.authorization, orderState),
        };
      } else if (operation === 'generateMagentoSku') {
        response = {
          status: 200,
          body: {
            data: { processSku: { status: 'success', message: 'queued', action: 'create' } },
          },
        };
      } else {
        response = {
          status: 400,
          body: { errors: [{ message: `Unknown operation ${operation}` }] },
        };
      }
      return { call, ...response };
    });
  });

  const chapi = createServer((req, res) => {
    void handle(req, res, nextSeq, async (body) => {
      const call = record('chapi', req.url ?? '', body, res);
      if (req.url === '/api/v1/search/sort_by') {
        const sort = config.chapiSortBy?.[`${String(body.store)}:${String(body.query)}`];
        await delay(sort?.delayMs ?? config.chapiDefaultDelayMs);
        return {
          call,
          status: sort?.status ?? 200,
          body: sort?.body ?? { vendor: body.store, status: 'ok', data: [] },
        };
      }
      if (req.url === '/api/v1/search/') {
        const key = `${String(body.store)}:${String(body.query)}`;
        const search =
          config.chapiSearch?.[`${key}:${String(body.filters ?? '')}`] ?? config.chapiSearch?.[key];
        await delay(search?.delayMs ?? config.chapiDefaultDelayMs);
        return {
          call,
          status: search?.status ?? 200,
          body: search?.body ?? emptySearch(String(body.store)),
        };
      }
      const scenario = config.chapi[`${String(body.store)}:${String(body.sku)}`];
      await delay(scenario?.delayMs ?? config.chapiDefaultDelayMs);
      return {
        call,
        status: scenario?.status ?? 200,
        body: scenario?.body ?? { vendor: body.store, status: 'ok', data: [] },
      };
    });
  });

  function record(
    service: RecordedCall['service'],
    operation: string,
    body: Record<string, unknown>,
    res: ServerResponse,
    authorization?: string,
  ) {
    const call: RecordedCall = {
      service,
      operation,
      body,
      receivedSeq: nextSeq(),
      ...(authorization ? { authorization } : {}),
    };
    // Stamped as the connection closes, so callers see it before any delay ends.
    res.once('close', () => {
      if (!res.writableFinished) call.abortedSeq = nextSeq();
    });
    calls.push(call);
    return call;
  }

  const [magentoPort, chapiPort] = await Promise.all([listen(magento), listen(chapi)]);
  return {
    magentoUrl: `http://127.0.0.1:${magentoPort}/graphql`,
    chapiUrl: `http://127.0.0.1:${chapiPort}`,
    calls,
    nextSeq,
    callsTo: (service, operation) =>
      calls.filter(
        (c) => c.service === service && (operation === undefined || c.operation === operation),
      ),
    setMenu: (next) => {
      menu = next;
    },
    setMenuDelay: (ms) => {
      menuDelayMs = ms;
    },
    setStoreConfig: (next) => {
      storeConfig = next;
    },
    setRandomProducts: (next) => {
      randomProducts = next;
    },
    carts,
    reset: () => {
      calls.length = 0;
      carts.clear();
      customerState = initialCustomerState();
      orderState = initialOrderState();
    },
    close: async () => {
      await Promise.all([close(magento), close(chapi)]);
    },
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  nextSeq: () => number,
  respond: (
    body: Record<string, unknown>,
  ) => Promise<{ call: RecordedCall; status: number; body: unknown }>,
): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    // Recorded with an empty body.
  }
  const result = await respond(body);
  if (res.destroyed) return; // The client gave up (timeout); see `abortedSeq`.
  res.writeHead(result.status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(result.body), () => {
    result.call.respondedSeq = nextSeq();
  });
}

/** CHAPI's answer to a search without results (staging shape). */
function emptySearch(store: string): unknown {
  return {
    vendor: store,
    status: 'no_results',
    data: {
      vendor: store,
      products: [],
      totalProducts: 0,
      pagination: { current: 1, next: '', prev: '', links: [] },
      refinements: [],
      sorts: [],
    },
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

function close(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve()));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One page of a category's products as Magento answers it: zero pages for an
 * empty category, and Magento's GraphQL input error for a page beyond the
 * last one of a non-empty category.
 */
function answerCategoryProducts(
  items: readonly Record<string, unknown>[],
  currentPage: number,
  pageSize: number,
): { status: number; body: unknown } {
  const totalPages = Math.ceil(items.length / pageSize);
  if (items.length > 0 && currentPage > totalPages) {
    return {
      status: 200,
      body: {
        errors: [
          {
            message: `currentPage value ${currentPage} specified is greater than the ${totalPages} page(s) available.`,
            extensions: { category: 'graphql-input' },
          },
        ],
        data: { products: null },
      },
    };
  }
  const start = (currentPage - 1) * pageSize;
  return {
    status: 200,
    body: {
      data: {
        products: {
          total_count: items.length,
          page_info: { current_page: currentPage, page_size: pageSize, total_pages: totalPages },
          items: items.slice(start, start + pageSize),
        },
      },
    },
  };
}

/** Sign-in token the mock Magento accepts; any other token is "not authorized". */
export const MOCK_CUSTOMER_TOKEN = 'mock.customer.token';

/** Password of the mock customer, for the profile mutations. */
export const MOCK_CUSTOMER_PASSWORD = 'Current1!';

interface MockCustomerState {
  customer: Record<string, unknown>;
  password: string;
  addresses: Record<string, unknown>[];
  nextAddressId: number;
}

/** Profile of the mock customer (`GetCustomerInformation`, legacy `AccountInformationPageFragment`). */
function initialCustomerState(): MockCustomerState {
  return {
    customer: {
      id: 1,
      firstname: 'Ana',
      middlename: '',
      lastname: 'Pérez',
      email: 'ana.perez@example.mx',
      social_profile_photo: null,
      phone_number: '6643119682',
    },
    password: MOCK_CUSTOMER_PASSWORD,
    addresses: [
      {
        id: 1,
        city: 'Tijuana',
        country_code: 'MX',
        default_billing: false,
        default_shipping: true,
        firstname: 'Ana',
        lastname: 'Pérez',
        middlename: '',
        postcode: '22010',
        region: { region: 'Baja California', region_code: 'BCN', region_id: 1 },
        street: ['Av. Revolución'],
        telephone: '6643119682',
        custom_attributes: [
          { attribute_code: 'custom_field_1', value: 'García' },
          { attribute_code: 'custom_field_2', value: '123' },
          { attribute_code: 'custom_field_3', value: 'Zona Centro' },
          { attribute_code: 'custom_field_4', value: 'Tijuana' },
        ],
      },
    ],
    nextAddressId: 2,
  };
}

const NOT_AUTHORIZED = {
  errors: [{ message: "The current customer isn't authorized." }],
  data: { customer: null },
};
const WRONG_PASSWORD = {
  errors: [
    { message: "The password doesn't match this account. Verify the password and try again." },
  ],
  data: null,
};

/** The customer operations of the account pages; every one needs the mock token. */
function answerCustomer(
  operation: string,
  variables: Record<string, unknown>,
  authorization: string | undefined,
  state: MockCustomerState,
): unknown {
  if (authorization !== `Bearer ${MOCK_CUSTOMER_TOKEN}`) return NOT_AUTHORIZED;
  if (operation === 'UpdateCustomerPhone') {
    state.customer.phone_number = String(variables.phone);
    return {
      data: { updateCustomer: { customer: { phone_number: state.customer.phone_number } } },
    };
  }
  if (operation === 'SetCustomerInformation') {
    const input = (variables.customerInput ?? {}) as Record<string, unknown>;
    const emailChanged = input.email !== state.customer.email;
    if (emailChanged && input.password !== state.password) return WRONG_PASSWORD;
    state.customer.firstname = String(input.firstname);
    state.customer.lastname = String(input.lastname);
    state.customer.email = String(input.email);
    return { data: { updateCustomer: { customer: { email: state.customer.email } } } };
  }
  if (operation === 'ChangeCustomerPassword') {
    if (variables.currentPassword !== state.password) return WRONG_PASSWORD;
    state.password = String(variables.newPassword);
    return { data: { changeCustomerPassword: { email: state.customer.email } } };
  }
  return { data: { customer: state.customer } };
}

export const MOCK_SOCIAL_LOGIN_PATH = '/amsociallogin/social/login/';

/**
 * The Amasty login popup after the shopper accepted the network: it posts the
 * mock customer token to the opener, from this mock's origin, and closes.
 */
function answerSocialLoginPopup(res: ServerResponse): void {
  const message = JSON.stringify({ result: 1, token: MOCK_CUSTOMER_TOKEN, messages: [] });
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    `<!doctype html><title>Social login</title><script>window.opener.postMessage(${message}, '*');window.close();</script>`,
  );
}

/** Reset-password link token the mock Magento accepts; any other token is expired. */
export const MOCK_RESET_TOKEN = 'mockresettoken0123456789';

/** `resetPassword` is a guest operation: it needs the emailed link token, not a sign-in token. */
function answerResetPassword(
  variables: Record<string, unknown>,
  state: MockCustomerState,
): unknown {
  if (variables.token !== MOCK_RESET_TOKEN) {
    return {
      errors: [{ message: 'The password token is expired. Reset and try again.' }],
      data: null,
    };
  }
  state.password = String(variables.newPassword);
  return { data: { resetPassword: true } };
}

/** Mexican regions the mock Magento lists (`GetRegions`). */
const MOCK_REGIONS = [
  { id: 1, code: 'BCN', name: 'Baja California' },
  { id: 2, code: 'SON', name: 'Sonora' },
];

/** The address book operations of the account pages; every one needs the mock token. */
function answerAddress(
  operation: string,
  variables: Record<string, unknown>,
  authorization: string | undefined,
  state: MockCustomerState,
): unknown {
  if (authorization !== `Bearer ${MOCK_CUSTOMER_TOKEN}`) return NOT_AUTHORIZED;
  const stored = (
    input: Record<string, unknown>,
    id: number,
    previous?: Record<string, unknown>,
  ) => {
    const region = (input.region ?? {}) as Record<string, unknown>;
    const regionId = Number(region.region_id);
    const known = MOCK_REGIONS.find((entry) => entry.id === regionId);
    return {
      ...previous,
      id,
      city: input.city,
      country_code: input.country_id,
      default_billing: previous?.default_billing ?? false,
      default_shipping: previous?.default_shipping ?? state.addresses.length === 0,
      firstname: input.firstname,
      lastname: input.lastname,
      middlename: input.middlename ?? '',
      postcode: input.postcode,
      region: {
        region: known?.name ?? region.region ?? '',
        region_code: known?.code ?? null,
        region_id: known?.id ?? null,
      },
      street: input.street,
      telephone: input.telephone,
      custom_attributes: input.custom_attributes ?? [],
    };
  };
  if (operation === 'AddNewCustomerAddressToAddressBook') {
    const id = state.nextAddressId++;
    state.addresses.push(stored(variables.address as Record<string, unknown>, id));
    return { data: { createCustomerAddress: { id } } };
  }
  if (operation === 'UpdateCustomerAddressInAddressBook') {
    const id = Number(variables.addressId);
    const index = state.addresses.findIndex((entry) => entry.id === id);
    if (index === -1)
      return { errors: [{ message: `Could not find a address with ID "${id}"` }], data: null };
    state.addresses[index] = stored(
      variables.updated_address as Record<string, unknown>,
      id,
      state.addresses[index],
    );
    return { data: { updateCustomerAddress: { id } } };
  }
  if (operation === 'DeleteCustomerAddressFromAddressBook') {
    const id = Number(variables.addressId);
    const before = state.addresses.length;
    state.addresses = state.addresses.filter((entry) => entry.id !== id);
    return { data: { deleteCustomerAddress: state.addresses.length < before } };
  }
  return { data: { customer: { addresses: state.addresses } } };
}

const ADDRESS_OPERATIONS = new Set([
  'GetCustomerAddressesForAddressBook',
  'AddNewCustomerAddressToAddressBook',
  'UpdateCustomerAddressInAddressBook',
  'DeleteCustomerAddressFromAddressBook',
]);

const CUSTOMER_OPERATIONS = new Set([
  'GetCustomerInformation',
  'UpdateCustomerPhone',
  'SetCustomerInformation',
  'ChangeCustomerPassword',
]);

const CART_OPERATIONS = new Set([
  'createCart',
  'AddProductToCart',
  'getItemCount',
  'MiniCartQuery',
  'RemoveItemForMiniCart',
  // The /cart page (legacy GetCartDetails, removeItem, updateItemQuantity) and its summary extras.
  'GetCartDetails',
  'removeItem',
  'updateItemQuantity',
  'GetCartSummaryExtras',
]);

/**
 * Minimal Magento cart for the storefront's cart operations: masked ids of 32
 * characters, unknown ids answer Magento's "Could not find a cart" error.
 */
function answerCart(
  operation: string,
  variables: Record<string, unknown>,
  carts: Map<string, MockCartItem[]>,
): unknown {
  if (operation === 'createCart') {
    const cartId = `mockcart${String(carts.size + 1).padStart(24, '0')}`;
    carts.set(cartId, []);
    return { data: { cartId } };
  }
  const cartId = String(variables.cartId);
  const items = carts.get(cartId);
  if (!items) {
    return {
      errors: [{ message: `Could not find a cart with ID "${cartId}"` }],
      data:
        operation === 'AddProductToCart'
          ? { addProductsToCart: null }
          : operation === 'RemoveItemForMiniCart' || operation === 'removeItem'
            ? null
            : operation === 'updateItemQuantity'
              ? { updateCartItems: null }
              : { cart: null },
    };
  }
  if (operation === 'RemoveItemForMiniCart' || operation === 'removeItem') {
    // Item uids are `item-<position>` (see the cart payload below), as Magento answers them.
    const index = items.findIndex((_item, position) => `item-${position + 1}` === variables.itemId);
    if (index === -1)
      return { errors: [{ message: "The cart doesn't contain the item" }], data: null };
    items.splice(index, 1);
  }
  if (operation === 'updateItemQuantity') {
    const item = items.find((_item, position) => `item-${position + 1}` === variables.itemId);
    if (!item) return { errors: [{ message: "The cart doesn't contain the item" }], data: null };
    item.quantity = Number(variables.quantity);
  }
  if (operation === 'AddProductToCart') {
    const product = (variables.product ?? {}) as Record<string, unknown>;
    const sku = String(product.sku);
    const existing = items.find((item) => item.sku === sku);
    if (existing) existing.quantity += Number(product.quantity);
    else items.push({ sku, quantity: Number(product.quantity), vendor: String(product.vendor) });
  }
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  if (operation === 'AddProductToCart') {
    return {
      data: {
        addProductsToCart: { cart: { id: cartId, total_quantity: totalQuantity }, user_errors: [] },
      },
    };
  }
  if (operation === 'getItemCount') {
    return { data: { cart: { id: cartId, total_quantity: totalQuantity } } };
  }
  if (operation === 'GetCartSummaryExtras') {
    return {
      data: {
        cart: {
          id: cartId,
          prices: { chupaprecios_shipping_estimate: { currency: 'MXN', value: 50 } },
        },
        storeConfig: { free_shipping_subtotal: '500' },
      },
    };
  }
  const cart = {
    id: cartId,
    total_quantity: totalQuantity,
    prices: {
      subtotal_excluding_tax: { currency: 'MXN', value: 100 * totalQuantity },
      grand_total: { currency: 'MXN', value: 100 * totalQuantity },
    },
    items: items.map((item, index) => ({
      uid: `item-${index + 1}`,
      quantity: item.quantity,
      product: {
        uid: `product-${index + 1}`,
        name: `Producto ${item.sku}`,
        sku: item.sku,
        url_key: `${item.vendor}-${item.sku}-producto`,
        thumbnail: null,
        stock_status: 'IN_STOCK',
      },
      prices: { price: { currency: 'MXN', value: 100 } },
    })),
  };
  if (operation === 'RemoveItemForMiniCart' || operation === 'removeItem') {
    return { data: { removeItemFromCart: { cart } } };
  }
  return operation === 'updateItemQuantity'
    ? { data: { updateCartItems: { cart } } }
    : { data: { cart } };
}

/*
 * Phase 6: order history, fiscal data and invoicing. Every operation is a
 * custom Magento one (not in the cached schema): the shapes follow the
 * Next gateways (`src/modules/{order,billing,invoice}/infrastructure`).
 */

/** Orders of the mock customer, newest first (see {@link initialOrderState}). */
export const MOCK_ORDERS = {
  /** Complete two days ago, not invoiced, an external (eBay) product with Estafeta tracking. */
  toInvoice: '000000103',
  /** Complete ten days ago, already invoiced (PDF and XML). */
  invoiced: '000000102',
  /** Canceled ninety days ago. */
  canceled: '000000101',
} as const;

/** The guest `/facturacion` order and the email it was bought with. */
export const MOCK_GUEST_ORDER = { number: '000000201', email: 'invitado@example.mx' } as const;

/** The fiscal data record the mock customer starts with. */
export const MOCK_FISCAL_RFC = 'PEGA900101AB1';

/** An RFC `validateRfc` lists (blacklisted). */
export const MOCK_BLACKLISTED_RFC = 'NEGR800101AB1';

/** Minimal PDF and CFDI XML of the mock invoices (base64 PDF, raw XML). */
const MOCK_INVOICE_PDF = Buffer.from('%PDF-1.4\n% mock invoice\n%%EOF\n').toString('base64');
const MOCK_INVOICE_XML = '<?xml version="1.0" encoding="UTF-8"?><cfdi:Comprobante Version="4.0"/>';

interface MockOrderState {
  orders: Record<string, unknown>[];
  billingData: Record<string, unknown>[];
  nextBillingId: number;
  /** Selected SAT code by `${increment}:${sku}` (signed-in and guest lines). */
  satCodes: Record<string, string>;
}

/** Local `YYYY-MM-DD HH:MM:SS`, `days` before now (Magento's `order_date` format). */
function magentoDate(days: number): string {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

const money = (value: number) => ({ currency: 'MXN', value });

const MOCK_ORDER_ADDRESS = {
  city: 'Tijuana',
  country_code: 'MX',
  firstname: 'Ana',
  lastname: 'Pérez',
  postcode: '22010',
  region: 'Baja California',
  street: ['Av. Revolución 123'],
  telephone: '6643119682',
};

/** A stamped CFDI record (`billing_data` / `customerInvoices`). */
function stampedRecord(orderNumber: string): Record<string, unknown> {
  return {
    cfdiXml: MOCK_INVOICE_XML,
    createdAt: magentoDate(1),
    errorMessage: null,
    invoiceId: `INV-${orderNumber}`,
    orderIncrementId: orderNumber,
    pdf: MOCK_INVOICE_PDF,
    requestId: `REQ-${orderNumber}`,
    rfc: MOCK_FISCAL_RFC,
    status: 'completed',
    timbre: null,
    timbreXml: null,
    updatedAt: magentoDate(1),
    uuid: `0000000-${orderNumber}`,
    zip: null,
  };
}

function mockOrder(
  number: string,
  days: number,
  status: string,
  item: Record<string, unknown>,
  billing: Record<string, unknown>[],
): Record<string, unknown> {
  const price = (item.product_sale_price as { value: number }).value;
  return {
    billing_address: MOCK_ORDER_ADDRESS,
    billing_data: billing,
    id: `order-${number}`,
    invoices: billing.length > 0 ? [{ id: `invoice-${number}` }] : [],
    items: [item],
    number,
    order_date: magentoDate(days),
    payment_methods: [{ name: 'Tarjeta de crédito', type: 'openpay_cards', additional_data: [] }],
    shipments:
      status === 'Complete'
        ? [{ id: `ship-${number}`, tracking: [{ number: `EST${number}` }] }]
        : [],
    shipping_address: MOCK_ORDER_ADDRESS,
    shipping_method: 'Estafeta - Terrestre',
    status,
    state: status.toLowerCase(),
    purchase_order: null,
    total: {
      discounts: [],
      grand_total: money(price + 50),
      subtotal: money(price),
      total_shipping: money(50),
      total_tax: money(0),
    },
  };
}

function initialOrderState(): MockOrderState {
  return {
    orders: [
      mockOrder(
        MOCK_ORDERS.toInvoice,
        2,
        'Complete',
        {
          id: 'item-103',
          product_name: 'Gildan Heavy Cotton T-Shirt',
          product_sale_price: money(450),
          // The scraped eBay product the local stack's CHAPI knows (`local-products.ts`).
          product_sku: '126981644035|428130345038',
          product_url_key: 'ebay-126981644035-gildan-heavy-cotton-t-shirt',
          selected_options: [],
          quantity_ordered: 1,
        },
        [],
      ),
      mockOrder(
        MOCK_ORDERS.invoiced,
        10,
        'Complete',
        {
          id: 'item-102',
          product_name: 'Lámpara de escritorio',
          product_sale_price: money(300),
          product_sku: 'B0E2ELAMP1',
          product_url_key: 'amazon-B0E2ELAMP1-desk-lamp',
          selected_options: [],
          quantity_ordered: 2,
        },
        [stampedRecord(MOCK_ORDERS.invoiced)],
      ),
      mockOrder(
        MOCK_ORDERS.canceled,
        90,
        'Canceled',
        {
          id: 'item-101',
          product_name: 'Taladro inalámbrico',
          product_sale_price: money(1200),
          product_sku: 'B0DRILL001',
          product_url_key: 'amazon-B0DRILL001-taladro',
          selected_options: [],
          quantity_ordered: 1,
        },
        [],
      ),
    ],
    billingData: [
      {
        entity_id: 1,
        rfc: MOCK_FISCAL_RFC,
        razon_social: 'Ana Pérez García',
        persona_tipo: 'fisica',
        regimen_fiscal: '612',
        codigo_postal: '22010',
        uso_cfdi: 'G03',
        email: 'ana.perez@example.mx',
        is_default: 1,
        created_at: '2026-01-10 10:00:00',
        updated_at: '2026-01-10 10:00:00',
      },
    ],
    nextBillingId: 2,
    satCodes: {},
  };
}

const MOCK_REGIMENES = [
  {
    key: '601',
    value: 'General de Ley Personas Morales',
    fisica: false,
    moral: true,
    usos: 'G01,G03',
  },
  {
    key: '612',
    value: 'Personas Físicas con Actividades Empresariales y Profesionales',
    fisica: true,
    moral: false,
    usos: 'G01,G03,S01',
  },
  {
    key: '626',
    value: 'Régimen Simplificado de Confianza',
    fisica: true,
    moral: true,
    usos: 'G03',
  },
];

const MOCK_USOS_CFDI = [
  { key: 'G01', value: 'Adquisición de mercancías', fisica: true, moral: true },
  { key: 'G03', value: 'Gastos en general', fisica: true, moral: true },
  { key: 'S01', value: 'Sin efectos fiscales', fisica: true, moral: true },
];

const MOCK_SAT_CODES = [
  { codigo: '53102500', descripcion: '53102500 - Ropa y accesorios', campo1: '' },
  { codigo: '39111500', descripcion: '39111500 - Iluminación de interiores', campo1: '' },
  { codigo: '27112700', descripcion: '27112700 - Herramientas eléctricas', campo1: '' },
];

const MOCK_ISSUER = {
  rfc: 'CHU180101AB2',
  business_name: 'CHUPAPRECIOS SA DE CV',
  fiscal_regime: '601 - General de Ley Personas Morales',
  address: {
    street: 'Blvd. Agua Caliente',
    exterior_number: '100',
    interior_number: '',
    neighborhood: 'Hipódromo',
    postal_code: '22020',
    city: 'Tijuana',
    state: 'Baja California',
    country: 'México',
  },
  logo_base64: null,
};

/** The SAT check of a valid RFC: the legacy `validarDatosFiscales` / guest shape. */
const VALID_FISCAL_CHECK = (rfc: string) => ({
  codigo: '200',
  mensaje: 'Datos fiscales válidos',
  rfc: [{ esValido: true, estatus: '', rfc, usosCFDIPermitidos: 'G01,G03,S01' }],
});

/** Invoice lines (`getOrderInvoiceDetails` / guest items) of an order, with their SAT codes. */
function invoiceLine(
  state: MockOrderState,
  increment: string,
  item: Record<string, unknown>,
): Record<string, unknown> {
  const sku = String(item.product_sku);
  const selected = state.satCodes[`${increment}:${sku}`] ?? '';
  return {
    sat_suggestions: [
      { codigo_sat: '53102500', description: 'Ropa y accesorios', confidence: 0.92, rank: 1 },
      {
        codigo_sat: '39111500',
        description: 'Iluminación de interiores',
        confidence: 0.4,
        rank: 2,
      },
    ],
    selected_codigo_sat: selected,
    selected_codigo_sat_description:
      MOCK_SAT_CODES.find((code) => code.codigo === selected)?.descripcion.split(' - ')[1] ?? '',
  };
}

const GUEST_ORDER_ITEM = {
  product_name: 'Audífonos inalámbricos',
  product_sku: 'B0GUESTAUD',
  quantity_ordered: 1,
  product_sale_price: money(899),
  product: { uid: 'guest-product-1', image: { url: '' } },
};

/** The mock customer's phase 6 operations; the guest ones need no token. */
function answerOrderInvoice(
  operation: string,
  variables: Record<string, unknown>,
  authorization: string | undefined,
  state: MockOrderState,
): unknown {
  const guest = answerGuestInvoice(operation, variables, state);
  if (guest !== undefined) return guest;
  // Catalogs, issuer and SAT search also serve the guest page (no token).
  if (operation === 'getFiscalRegiment') return { data: { regimenesFiscales: MOCK_REGIMENES } };
  if (operation === 'getCfdis') return { data: { getCfdis: MOCK_USOS_CFDI } };
  if (operation === 'GetInvoiceIssuerData') return { data: { getInvoiceIssuerData: MOCK_ISSUER } };
  if (operation === 'GetSatCodes') {
    const query = String(variables.query ?? '').toLowerCase();
    return {
      data: {
        searchSatCodes: MOCK_SAT_CODES.filter(
          (code) => code.codigo.startsWith(query) || code.descripcion.toLowerCase().includes(query),
        ),
      },
    };
  }
  if (authorization !== `Bearer ${MOCK_CUSTOMER_TOKEN}`) return NOT_AUTHORIZED;

  const orderByNumber = (number: unknown) =>
    state.orders.find((order) => order.number === String(number));

  switch (operation) {
    case 'GetCustomerOrders': {
      const pageSize = Number(variables.pageSize) || 10;
      const currentPage = Number(variables.currentPage) || 1;
      const start = (currentPage - 1) * pageSize;
      return {
        data: {
          customer: {
            orders: {
              items: state.orders.slice(start, start + pageSize),
              page_info: {
                current_page: currentPage,
                total_pages: Math.max(1, Math.ceil(state.orders.length / pageSize)),
              },
              total_count: state.orders.length,
            },
          },
        },
      };
    }
    case 'ReorderOrderItems':
    case 'Customer': {
      const order = orderByNumber(variables.number ?? variables.incrementId);
      return { data: { customer: { orders: { items: order ? [order] : [] } } } };
    }
    case 'CustomerInvoices': {
      const order = orderByNumber(variables.incrementId);
      const records = (order?.billing_data ?? []) as Record<string, unknown>[];
      // An order without a CFDI answers one pending record (what the details block reads).
      return {
        data: {
          customerInvoices: order
            ? records.length > 0
              ? records
              : [{ status: 'pending', orderIncrementId: order.number }]
            : [],
        },
      };
    }
    case 'estafetaTrackingHistory': {
      const order = orderByNumber(variables.incrementId);
      if (!order || order.status !== 'Complete') return { data: { estafetaTrackingHistory: [] } };
      const delivery = magentoDate(-5).slice(0, 10);
      return {
        data: {
          estafetaTrackingHistory: [
            {
              carrier: 'estafeta',
              carrier_title: 'Estafeta',
              service: 'Terrestre',
              status: 'EN_TRANSITO',
              signedby: null,
              deliverydate: delivery,
              deliverytime: null,
              delivery_location: null,
              progressdetail: [
                {
                  activity: 'En tránsito',
                  deliverylocation: 'Tijuana',
                  deliverytime: '10:30:00',
                  deliverydate: magentoDate(1).slice(0, 10),
                },
              ],
              tracking_number: `EST${String(order.number)}`,
            },
          ],
        },
      };
    }
    case 'CustomerInvoiceAddresses':
      return { data: { customerBillingData: state.billingData } };
    case 'validateRfcQuery':
      return {
        data: {
          validateRfc:
            variables.customerRfc === MOCK_BLACKLISTED_RFC
              ? [{ nombre: 'Lista negra', nombreTimbrado: '', rfc: MOCK_BLACKLISTED_RFC }]
              : null,
        },
      };
    case 'validateBillingDetails': {
      const input = (variables.billingDetails ?? {}) as Record<string, unknown>;
      return { data: { validarDatosFiscales: VALID_FISCAL_CHECK(String(input.rfc)) } };
    }
    case 'createBillingData': {
      const id = state.nextBillingId++;
      const input = (variables.billingAddress ?? {}) as Record<string, unknown>;
      state.billingData.push({
        ...input,
        entity_id: id,
        email: 'ana.perez@example.mx',
        is_default: 0,
        created_at: magentoDate(0),
        updated_at: magentoDate(0),
      });
      return { data: { createBillingData: { entity_id: id, created_at: magentoDate(0) } } };
    }
    case 'updateBillingData': {
      const index = state.billingData.findIndex(
        (entry) => entry.entity_id === Number(variables.entityId),
      );
      if (index === -1) return { errors: [{ message: 'Billing data not found' }], data: null };
      const input = (variables.billingAddress ?? {}) as Record<string, unknown>;
      state.billingData[index] = {
        ...state.billingData[index],
        ...input,
        updated_at: magentoDate(0),
      };
      return { data: { updateBillingData: { updated_at: magentoDate(0) } } };
    }
    case 'deleteBillingData': {
      const before = state.billingData.length;
      state.billingData = state.billingData.filter(
        (entry) => entry.entity_id !== Number(variables.entityId),
      );
      return { data: { deleteBillingData: state.billingData.length < before } };
    }
    case 'GetOrderInvoiceDetails': {
      const order = orderByNumber(variables.incrementId);
      if (!order) return { data: { getOrderInvoiceDetails: null } };
      const total = (order.total as { grand_total: { value: number } }).grand_total.value;
      const stamped = ((order.billing_data ?? []) as Record<string, unknown>[]).some(
        (entry) => entry.uuid,
      );
      return {
        data: {
          getOrderInvoiceDetails: {
            order_increment_id: order.number,
            order_id: order.id,
            order_date: order.order_date,
            grand_total: total,
            subtotal: total,
            tax_amount: 0,
            discount_amount: 0,
            can_request_invoice: order.status === 'Complete' && !stamped,
            classification_status: 'classified',
            items: (order.items as Record<string, unknown>[]).map((item) => ({
              order_item_id: item.id,
              sku: item.product_sku,
              name: item.product_name,
              qty: item.quantity_ordered,
              price: (item.product_sale_price as { value: number }).value,
              row_total:
                (item.product_sale_price as { value: number }).value *
                Number(item.quantity_ordered),
              tax_amount: 0,
              discount_amount: 0,
              ...invoiceLine(state, String(order.number), item),
            })),
          },
        },
      };
    }
    case 'UpdateOrderItemSatCode': {
      const input = (variables.input ?? {}) as Record<string, unknown>;
      const code = String(input.codigo_sat);
      state.satCodes[`${String(input.increment_id)}:${String(input.sku)}`] = code;
      return {
        data: {
          updateOrderItemSatCode: {
            success: true,
            message: 'Clave SAT actualizada',
            sku: input.sku,
            codigo_sat: code,
            sat_description:
              MOCK_SAT_CODES.find((entry) => entry.codigo === code)?.descripcion ?? '',
          },
        },
      };
    }
    case 'StampInvoice': {
      const input = (variables.input ?? {}) as Record<string, unknown>;
      const order = orderByNumber(input.incrementID);
      if (!order) return { errors: [{ message: 'Order not found' }], data: null };
      const record = stampedRecord(String(order.number));
      order.billing_data = [record];
      order.invoices = [{ id: `invoice-${String(order.number)}` }];
      return {
        data: {
          stampInvoice: {
            success: true,
            message: 'Factura timbrada',
            pdfBase64: record.pdf,
            xmlBase64: Buffer.from(MOCK_INVOICE_XML).toString('base64'),
            pdfUrl: null,
            status: 'completed',
            requestId: record.requestId,
            invoiceId: record.invoiceId,
            validationUrl: null,
            missingProducts: null,
          },
        },
      };
    }
    default:
      return { errors: [{ message: `Unknown operation ${operation}` }], data: null };
  }
}

/** The guest `/facturacion` operations; `undefined` for any other operation. */
function answerGuestInvoice(
  operation: string,
  variables: Record<string, unknown>,
  state: MockOrderState,
): unknown {
  const matches = (number: unknown, email: unknown) =>
    String(number) === MOCK_GUEST_ORDER.number &&
    String(email).toLowerCase() === MOCK_GUEST_ORDER.email;
  const { number } = MOCK_GUEST_ORDER;
  switch (operation) {
    case 'GetGuestOrder':
      if (!matches(variables.number, variables.email)) {
        return {
          errors: [{ message: 'Please login to view the order.' }],
          data: { guestOrder: null },
        };
      }
      return {
        data: {
          guestOrder: {
            number,
            order_date: magentoDate(3),
            status: 'Complete',
            token: 'mock-guest-order-token',
            billing_address: { ...MOCK_ORDER_ADDRESS, firstname: 'Invitado' },
            shipping_address: { ...MOCK_ORDER_ADDRESS, firstname: 'Invitado' },
            items: [{ ...GUEST_ORDER_ITEM, ...invoiceLine(state, number, GUEST_ORDER_ITEM) }],
            total: {
              subtotal: money(899),
              total_shipping: money(50),
              grand_total: money(949),
              discounts: [],
            },
          },
        },
      };
    case 'GetGuestInvoiceAccess':
      return {
        data: {
          guestInvoiceAccess: matches(variables.orderNumber, variables.email)
            ? {
                status: 'ELIGIBLE',
                invoice_max_days: 60,
                saved_fiscal_data: null,
                invoices: [],
                request_status: null,
              }
            : {
                status: 'DATA_MISMATCH',
                invoice_max_days: 60,
                saved_fiscal_data: null,
                invoices: [],
              },
        },
      };
    case 'ValidateGuestFiscalData':
      if (!matches(variables.orderNumber, variables.email)) return NOT_AUTHORIZED;
      return { data: { validateGuestFiscalData: VALID_FISCAL_CHECK(String(variables.rfc)) } };
    case 'UpdateGuestOrderItemSatCode': {
      if (!matches(variables.orderNumber, variables.email)) return NOT_AUTHORIZED;
      const code = String(variables.codigoSat);
      state.satCodes[`${number}:${String(variables.sku)}`] = code;
      const description = MOCK_SAT_CODES.find((entry) => entry.codigo === code)?.descripcion ?? '';
      return {
        data: {
          updateGuestOrderItemSatCode: {
            success: true,
            message: 'Clave SAT actualizada',
            sku: variables.sku,
            codigo_sat: code,
            sat_description: description,
            selected_codigo_sat: code,
            selected_codigo_sat_description: description,
          },
        },
      };
    }
    case 'RequestGuestInvoice':
      if (!matches(variables.orderNumber, variables.email)) return NOT_AUTHORIZED;
      return {
        data: {
          requestGuestInvoice: {
            success: true,
            status: 'completed',
            requestId: `REQ-${number}`,
            invoiceId: `INV-${number}`,
            message: 'Factura generada',
            pdfBase64: MOCK_INVOICE_PDF,
            xmlBase64: Buffer.from(MOCK_INVOICE_XML).toString('base64'),
          },
        },
      };
    default:
      return undefined;
  }
}

const ORDER_INVOICE_OPERATIONS = new Set([
  // Orders (`order.queries.ts`).
  'GetCustomerOrders',
  'CustomerInvoices',
  'estafetaTrackingHistory',
  'CustomerInvoiceAddresses',
  'ReorderOrderItems',
  // Fiscal data (`billing.queries.ts`).
  'getFiscalRegiment',
  'getCfdis',
  'validateRfcQuery',
  'validateBillingDetails',
  'createBillingData',
  'updateBillingData',
  'deleteBillingData',
  // Signed-in invoices (`invoice.queries.ts`).
  'Customer',
  'GetOrderInvoiceDetails',
  'GetInvoiceIssuerData',
  'GetSatCodes',
  'UpdateOrderItemSatCode',
  'StampInvoice',
  // Guest `/facturacion`.
  'GetGuestOrder',
  'GetGuestInvoiceAccess',
  'ValidateGuestFiscalData',
  'UpdateGuestOrderItemSatCode',
  'RequestGuestInvoice',
]);
