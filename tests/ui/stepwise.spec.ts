import { expect, test } from '@playwright/test';

test('completes the mock Gate Rail from project creation through staging export', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Create an extraction project')).toBeVisible();

  await page.getByRole('button', { name: 'Open projects' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByPlaceholder('e.g. Cardiology QBank').fill('UI smoke workspace');
  await page.getByPlaceholder('Authorized provider').fill('Synthetic provider');
  await page.getByPlaceholder('Question bank').fill('Synthetic bank');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText('MOCK MODE')).toBeVisible();

  await page.getByRole('button', { name: 'Emulator & device' }).click();
  await page.getByRole('button', { name: 'Start AVD' }).click();
  await expect(
    page.getByText('Mock emulator start completed with no external side effects.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Application setup' }).click();
  await page.getByRole('button', { name: 'Create session' }).click();
  await expect(
    page.getByText('Mock appium create-session completed with no external side effects.'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Environment diagnostics' }).click();
  await page.getByRole('button', { name: 'Run diagnostics' }).first().click();
  await expect(page.getByText('ready checks')).toBeVisible();

  await page.getByRole('button', { name: 'Reconnaissance' }).click();
  await page.getByRole('button', { name: 'Run mock reconnaissance' }).click();
  await expect(page.getByText('captured', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Extraction method' }).click();
  await page
    .locator('.method-row.recommended')
    .getByRole('button', { name: 'Approve method' })
    .click();
  await expect(page.getByText('approved', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Selector studio' }).click();
  await page.getByRole('button', { name: 'Save selector profile' }).click();
  await expect(page.getByText('v1.0.0 · verified')).toBeVisible();

  await page.getByRole('button', { name: 'One-question capture' }).click();
  await page.getByRole('button', { name: 'Start capture' }).click();
  await expect(page.getByText('SYN-00001', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve record' }).click();
  await page.getByRole('button', { name: 'Dashboard' }).click();
  await expect(page.getByText('source compared')).toBeVisible();

  await page.getByRole('button', { name: 'Pilot run' }).click();
  await page.getByRole('button', { name: 'Run 50-question pilot' }).click();
  await expect(page.getByText('Pilot passed. Bulk mode is unlocked.')).toBeVisible();

  await page.getByRole('button', { name: 'Bulk extraction' }).click();
  await page.getByRole('button', { name: 'Start bulk extraction' }).click();
  await expect(page.getByRole('button', { name: 'Pause after checkpoint' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause after checkpoint' }).click();
  await expect(page.getByText('Bulk run paused safely')).toBeVisible();
  await page.getByRole('button', { name: 'Resume from checkpoint' }).click();

  await page.getByRole('button', { name: 'Review queue' }).click();
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible();
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('checkbox', { name: 'Also prepare a staging-import package' }).check();
  await page.getByRole('button', { name: 'Generate export' }).click();
  await expect(page.getByText('export complete', { exact: true })).toBeVisible();
  await expect(
    page.getByText('This app does not implement direct production import.'),
  ).toBeVisible();
});

test('completes the checkpointed local-package route without Android stages', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open projects' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByPlaceholder('e.g. Cardiology QBank').fill('Local package workspace');
  await page.getByPlaceholder('Authorized provider').fill('Authorized provider');
  await page.getByPlaceholder('Question bank').fill('NBME 3-8');
  await page.getByRole('button', { name: 'Create project' }).click();

  await page.getByRole('button', { name: 'Local package' }).click();
  await page.getByRole('button', { name: 'Select folder' }).click();
  await expect(page.getByText('Android / Appium / network not required')).toBeVisible();
  await page.getByRole('button', { name: 'Probe package' }).click();
  await expect(page.getByText('1', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Approve reviewed mapping' }).click();
  await expect(page.getByText('profile 1.0.0 approved')).toBeVisible();

  await page.getByRole('button', { name: 'Run one-question test' }).click();
  await expect(page.getByText('SYN-00001', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve comparison' }).click();
  await expect(page.getByText('source comparison approved')).toBeVisible();

  await page.getByRole('button', { name: 'Run 50-question pilot' }).click();
  await expect(page.getByText('pilot passed')).toBeVisible();
  await page.getByRole('button', { name: 'Start checkpointed export' }).click();
  await page.getByRole('button', { name: 'Pause export' }).click();
  await expect(page.getByText('paused', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Resume checkpointed export' }).click();
  await expect(page.getByText(/Export complete: 50 valid/u)).toBeVisible();

  await page.getByRole('button', { name: 'Emulator & device' }).click();
  await expect(
    page.getByRole('heading', { name: 'Not required for Local Package' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Bulk extraction' }).click();
  await expect(
    page.getByRole('heading', { name: 'Not required for Local Package' }),
  ).toBeVisible();
});
