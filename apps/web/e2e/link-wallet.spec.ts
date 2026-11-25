/**
 * Linking a Solana wallet (sign once, then any amount from it is credited) and Add funds from a
 * linked wallet. The e2e API runs the fake card provider without USDC, so the USDC endpoints are
 * answered here; the API side (signature check, crediting) is covered in apps/api/test/usdc.test.ts.
 * The wallet is a stand-in registered through the Wallet Standard, signing with a real ed25519 key.
 */
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { base58 } from '@scure/base';
import { API_URL } from './env';
import { createUser, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

const ALTITUDE = 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey, privateKey, address: base58.encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)) };
}

/** A wallet in the page, as Phantom's extension would register one; it signs in Node with `key`. */
async function installWallet(page: Page, key: ReturnType<typeof keypair>) {
  await page.exposeFunction('__testWalletSign', (bytes: number[]) => [...sign(null, Buffer.from(bytes), key.privateKey)]);
  await page.addInitScript((address: string) => {
    const account = { address, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: ['solana:signMessage'], label: 'Test', icon: undefined };
    const wallet = {
      version: '1.0.0',
      name: 'Test Wallet',
      icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=',
      chains: ['solana:mainnet'],
      accounts: [],
      features: {
        'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
        'standard:events': { version: '1.0.0', on: () => () => {} },
        'solana:signMessage': {
          version: '1.0.0',
          signMessage: async ({ message }: { message: Uint8Array }) => {
            const sig = await (window as unknown as { __testWalletSign: (b: number[]) => Promise<number[]> }).__testWalletSign([...message]);
            return [{ signedMessage: message, signature: new Uint8Array(sig) }];
          },
        },
      },
    };
    const register = ({ register }: { register: (w: unknown) => void }) => register(wallet);
    window.addEventListener('wallet-standard:app-ready', (e) => register((e as CustomEvent).detail));
    window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
  }, key.address);
}

test('the link page signs the exact message with the wallet and links it', async ({ page }) => {
  const key = keypair();
  await installWallet(page, key);
  let message = '';
  let verified = false;
  await page.route(`${API_URL}/wallet/link/challenge`, async (route) => {
    const body = route.request().postDataJSON() as { token: string; address: string };
    expect(body).toEqual({ token: 'tok_e2e_0123456789abcdef', address: key.address });
    message = `Link this wallet to Wildcard\n\nWallet: ${body.address}\nCode: e2e`;
    await route.fulfill({ json: { message } });
  });
  await page.route(`${API_URL}/wallet/link/complete`, async (route) => {
    const body = route.request().postDataJSON() as { token: string; signature: string };
    verified = verify(null, Buffer.from(message, 'utf8'), key.publicKey, Buffer.from(body.signature, 'base64'));
    await route.fulfill(verified ? { json: { address: key.address, linkedAt: new Date().toISOString() } } : { status: 400, json: { error: { code: 'VALIDATION', message: 'bad signature' } } });
  });

  await page.goto('/link-wallet#t=tok_e2e_0123456789abcdef');
  await expect(page.getByRole('heading', { name: 'Link your wallet' })).toBeVisible();
  await page.getByRole('button', { name: 'Link Test Wallet' }).click();
  await expect(page.getByRole('status')).toHaveText(`Linked ${key.address.slice(0, 4)}…${key.address.slice(-4)}`);
  expect(verified).toBe(true);
});

test('without a wallet in the browser, the page offers to open in a wallet app', async ({ page }) => {
  await page.goto('/link-wallet#t=tok_e2e_0123456789abcdef');
  const phantom = page.getByRole('button', { name: 'Open in Phantom' });
  await expect(phantom).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open in Solflare' })).toBeVisible();
  // And with no code at all, it says so.
  await page.goto('/link-wallet');
  await expect(page.getByRole('alert')).toContainText('This link is incomplete');
});

test('Add funds: a linked wallet sends any amount; otherwise it offers to link one', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'linkwallet' }));
  const linked = keypair();
  let state: 'unlinked' | 'linked' | 'credited' = 'unlinked';
  await page.route(`${API_URL}/wallet`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({
      response: res,
      json: {
        ...json,
        depositsEnabled: true,
        depositMethods: ['usdc'],
        walletLinking: true,
        linkedWallets: state === 'unlinked' ? [] : [{ address: linked.address, linkedAt: new Date().toISOString() }],
        usdcReceive: { network: 'solana', token: 'USDC', mint: USDC_MINT, address: ALTITUDE },
        balanceCents: state === 'credited' ? '4321' : json.balanceCents,
      },
    });
  });
  await page.route(`${API_URL}/wallet/linked-wallets/start`, (route) =>
    route.fulfill({ json: { token: 'tok_e2e_from_add_funds_0123', expiresAt: new Date(Date.now() + 900_000).toISOString(), url: `${new URL(page.url()).origin}/link-wallet#t=tok_e2e_from_add_funds_0123` } }),
  );

  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  const balance = page.getByRole('region', { name: 'Balance' });
  await balance.getByRole('button', { name: 'Add funds' }).click();
  let sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: /Link it and skip the exact amount/ }).click();
  await expect(page).toHaveURL(/\/link-wallet#t=tok_e2e_from_add_funds_0123$/);
  await expect(page.getByRole('heading', { name: 'Link your wallet' })).toBeVisible();

  // Linked: Add funds shows where to send, with no amount to type.
  state = 'linked';
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  await balance.getByRole('button', { name: 'Add funds' }).click();
  sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet.getByTestId('usdc-linked')).toBeVisible();
  await expect(sheet.getByText('Send any amount. No exact amount needed.')).toBeVisible();
  await expect(sheet.getByTestId('usdc-address')).toHaveText(ALTITUDE);
  await expect(sheet.getByText(`${linked.address.slice(0, 4)}…${linked.address.slice(-4)}`)).toBeVisible();

  // The transfer lands: the sheet closes on the new balance.
  state = 'credited';
  await expect(sheet).toBeHidden({ timeout: 20_000 });
  await expect(balance).toContainText('$43.21');

  // Cash App instead: the exact-amount form is one tap away.
  await balance.getByRole('button', { name: 'Add funds' }).click();
  sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: /Use an exact amount/ }).click();
  await expect(sheet.getByRole('button', { name: '$100', exact: true })).toBeVisible();
});
