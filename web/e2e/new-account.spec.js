// New staff account creation, end to end in a real browser.
//
// An organisation IT Admin creates a staff login in Admin → Users. The account
// starts with a temporary password that must be changed at first sign-in, and
// the role is proposed as pending so a second administrator has to approve it
// (maker-checker). This flow proves all three: the account appears for the
// administrator, the new person is forced onto "Set a new password", and the
// session they end up with is authenticated.
//
// The test creates one real user row. Run it against a throwaway database; the
// email carries a timestamp so a re-run never collides with the previous one.
import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@yopsa.demo';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'PamojaDemo#2026';

const stamp = Date.now();
const NEW_EMAIL = `e2e.staff.${stamp}@yopsa.test`;
const NEW_NAME = `E2E Staff ${stamp}`;
const TEMP_PASSWORD = 'E2eTemp#Pass2026';
const FINAL_PASSWORD = 'E2eFinal#Pass2026';

async function signIn(page, email, password) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('an IT admin creates a staff account and the new person sets their own password', async ({ page }) => {
  // 1. The administrator signs in and opens Admin → Users.
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.waitForURL((url) => new URL(url).pathname === '/');
  await expect(page.locator('.header-signout')).toBeVisible();

  await page.goto('/admin/users');
  const createButton = page.getByRole('button', { name: 'Create staff user' });
  await expect(createButton).toBeVisible();
  await createButton.click();

  // 2. Create the account with a temporary password.
  await page.locator('#staff-fullname').fill(NEW_NAME);
  await page.locator('#staff-email').fill(NEW_EMAIL);
  await page.locator('#staff-role').selectOption('secretary');
  await page.locator('#staff-scope-type').selectOption('Org');
  await page.locator('#staff-password').fill(TEMP_PASSWORD);
  await page.locator('#staff-admin-password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Create user' }).click();

  await expect(page.getByText('Staff user created. A second administrator must approve the role.')).toBeVisible();
  const createdRow = page.getByRole('row').filter({ hasText: NEW_EMAIL });
  await expect(createdRow).toBeVisible();
  await expect(createdRow).toContainText(/active/i);

  // 3. The new person signs in with the temporary password.
  await page.locator('.header-signout').click();
  await page.waitForURL((url) => new URL(url).pathname === '/login');
  await signIn(page, NEW_EMAIL, TEMP_PASSWORD);

  // 4. The temporary password is not accepted as a long-term credential: the
  //    app forces "Set a new password" before anything else.
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await page.locator('#current-password').fill(TEMP_PASSWORD);
  await page.locator('#new-password').fill(FINAL_PASSWORD);
  await page.locator('#confirm-password').fill(FINAL_PASSWORD);
  await page.getByRole('button', { name: 'Set new password' }).click();

  // 5. The password screen is gone and the session is authenticated.
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeHidden();
  await expect(page.locator('.header-signout')).toBeVisible();
  const me = await page.request.get('/api/auth/me');
  expect(me.ok()).toBeTruthy();
  const body = await me.json();
  expect(body.user.email).toBe(NEW_EMAIL);
  expect(body.user.mustChangePassword).toBe(false);

  // 6. The session survives a full page load: it is a cookie session, not
  //    in-memory state.
  await page.reload();
  await expect(page.locator('.header-signout')).toBeVisible();
  await expect(page).not.toHaveURL(/\/login$/);
});
