import { test, expect } from '@playwright/test';

const sdk = `window.google = {accounts: {id: {
  initialize(config) { window.googleCredential = config.callback; },
  renderButton(container, options) {
    const button = document.createElement('button');
    button.textContent = 'Continue with Google';
    button.style.cssText = 'height:44px;border:1px solid #ddd;border-radius:24px;background:white;';
    button.style.width = options.width + 'px';
    button.onclick = () => window.googleCredential({credential: 'synthetic-id-token'});
    container.appendChild(button);
  }
}}};`;

test('Google uses the rendered SDK button and submits its credential', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: sdk }));
  await page.route('**/api/v1/auth/google', route => route.fulfill({status:401,json:{success:false,error:{message:'Synthetic credential rejected. Please try again.'}}}));
  await page.goto('/register');
  const button = page.getByRole('button', {name: 'Continue with Google', exact: true});
  await expect(button).toBeVisible();
  const request = page.waitForRequest(request => request.url().endsWith('/auth/google'));
  await button.click();
  expect((await request).postDataJSON()).toEqual({idToken: 'synthetic-id-token'});
  await expect(page.getByText('Synthetic credential rejected. Please try again.')).toBeVisible();
  await expect(page.getByText(/VITE_GOOGLE_CLIENT_ID/)).toHaveCount(0);
});

test('an SDK network failure offers email sign-in and a working retry', async ({ page }) => {
  let attempts = 0;
  await page.route('https://accounts.google.com/gsi/client', route => ++attempts === 1 ? route.abort() : route.fulfill({contentType:'text/javascript',body:sdk}));
  await page.goto('/login');
  await expect(page.getByText(/Google sign-in is temporarily unavailable/)).toBeVisible();
  await expect(page.getByRole('button', {name:'Sign in',exact:true})).toBeEnabled();
  await page.getByRole('button', {name:'Try Google again'}).click();
  await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeVisible();
});

test('auth panels fit desktop and mobile without clipping or overflow', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({contentType:'text/javascript',body:sdk}));
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/register');
  await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeVisible();
  const fits = await page.locator('.helixa-auth-highlights').evaluate(element => {
    const rect = element.getBoundingClientRect();
    return rect.bottom <= innerHeight;
  });
  expect(fits).toBe(true);
  await expect(page.getByText('99.8%')).toHaveCount(0);
  for (const width of [320,390,1024,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByLabel('Password',{exact:true}).fill('SyntheticPass123!');
  await page.getByRole('button',{name:'Show password'}).click();
  await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','text');
});

test('registration preserves the selected patient or doctor account type', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({contentType:'text/javascript',body:sdk}));
  await page.route('**/api/v1/auth/register', route => route.fulfill({status:400,json:{success:false,error:{message:'Synthetic test response.'}}}));
  await page.goto('/register');
  await expect(page.getByLabel('Account type')).toHaveValue('patient');
  await page.getByLabel('Account type').selectOption('doctor');
  await page.getByLabel('Full name').fill('Synthetic Researcher');
  await page.getByLabel('Email address').fill('researcher@example.org');
  await page.getByLabel('Password',{exact:true}).fill('SyntheticPass123!');
  const request = page.waitForRequest(request => request.url().endsWith('/auth/register'));
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  expect((await request).postDataJSON()).toMatchObject({role:'doctor'});
});
