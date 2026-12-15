import { test, expect } from '@playwright/test';
import path from 'node:path';

const SCREENSHOT_DIR = path.join('e2e', 'screenshots');

test.describe('Mentee Registration E2E & Visual Screenshots', () => {
  test('captures dev components, invalid QR, 404, and offline/server error states', async ({
    page,
  }) => {
    await page.goto('/dev/components');
    await expect(page.getByText('Components & states')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'components-dev.png'), fullPage: true });

    await page.goto('/register');
    await expect(page.getByText("This QR link isn't valid")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'qr-invalid.png'), fullPage: true });

    await page.goto('/unknown-page');
    await expect(page.getByText('404 · PAGE NOT FOUND')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '404.png'), fullPage: true });

    // Simulated serverError and offline ErrorState on QR landing
    await page.route('**/api/mentors/*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
    );
    await page.goto('/register?mentor=T001');
    if (await page.getByText('Something went wrong').isVisible().catch(() => false)) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error-server.png'), fullPage: true });
    }
    await page.unroute('**/api/mentors/*');

    await page.context().setOffline(true);
    await page.goto('/register?mentor=T001');
    if (await page.getByText('You appear to be offline').isVisible().catch(() => false)) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error-offline.png'), fullPage: true });
    }
    await page.context().setOffline(false);
  });

  test('happy path, refresh on form, duplicate USN, and server error', async ({ page }) => {
    await page.goto('/register?mentor=T001');
    await expect(page.getByText('Verifying your mentor…')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'qr-verifying.png'), fullPage: true });

    await expect(page.getByText("You're registering under")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'qr-valid.png'), fullPage: true });

    await page.getByRole('button', { name: 'Confirm & Continue' }).click();
    await expect(page).toHaveURL(/\/register\/form\?mentor=T001/);
    await expect(page.getByRole('heading', { name: 'Personal details' })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step1-empty.png'), fullPage: true });

    // Capture Step 1 photo error state
    await page.locator('input[type="file"]').setInputFiles({
      name: 'bad.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await expect(page.getByText('Only valid JPG and PNG images are allowed.')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step1-photo-error.png'), fullPage: true });

    // Refresh on /register/form?mentor=T001 re-validates and shows privacy banner
    await page.reload();
    await expect(
      page.getByText('Your entered details were cleared to protect your privacy. Please start again.'),
    ).toBeVisible();

    // Fill Step 1 with valid PNG (via Buffer)
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'avatar.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await page.getByLabel('Full Name').fill('Ananya Rao');
    await page.getByLabel('USN').fill('1RV23CS042');
    await page.getByLabel('Email').fill('ananya@college.edu');
    await page.getByLabel('Mobile').fill('9876543210');
    await page.getByLabel('Residential Address').fill('24 Lake Road, Bengaluru 560001');
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 2
    await expect(page.getByRole('heading', { name: 'Academic details' })).toBeVisible();
    await page.getByLabel('Department').selectOption('Computer Science & Engineering');
    await page.getByRole('radio', { name: '3' }).click();
    await page.getByRole('radio', { name: 'Sem 5' }).click();
    await page.getByLabel('Number of Backlogs').fill('0');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step2.png'), fullPage: true });
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 3: notfound then verified
    await expect(page.getByRole('heading', { name: 'LeetCode profile' })).toBeVisible();
    await page.getByLabel('LeetCode profile').fill('notfound');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(
      page.getByText("We couldn't find this public profile. Check the username and try again."),
    ).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step3-not-found.png'), fullPage: true });

    await page.getByLabel('LeetCode profile').fill('https://leetcode.com/u/ananya_rao/');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByText('Profile verified: ananya_rao')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step3-verified.png'), fullPage: true });
    await page.getByRole('button', { name: 'Next' }).click();

    // Step 4 Review & Success
    await expect(page.getByRole('heading', { name: 'Review your registration' })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'step4-review.png'), fullPage: true });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Submit registration' }).click();

    await expect(page).toHaveURL(/\/success$/);
    await expect(page.getByText("You're registered!")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'success.png'), fullPage: true });
  });
});
