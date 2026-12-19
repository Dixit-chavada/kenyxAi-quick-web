import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers.ts';

// The recognised text and the details corrected on the results screen, and the website made again.
// With SHOTS, pictures of every state at four widths.
test.use({ baseURL: 'http://127.0.0.1:8192' });

const WIDTHS = process.env.SHOTS ? [390, 768, 1440, 1920] : [390, 1440];

async function fits(page: Page, name: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(350);
    const wide = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(wide, `${name} ${width}: sideways`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

test('corrects a product and a name of one of two owners and makes that website again', async ({ page }) => {
  test.setTimeout(240_000);
  await signUp(page, 'Edit');
  await page
    .getByLabel('Tell us about your business')
    .fill(
      'My name is Rahul Patel. My business is Patel Hardwer. We make locks and hinges. We are in Rajkot.\n' +
        'Next Business Owner.\nMy name is Amit Shah. My business is ABC Industries. We make valves and pumps.',
    );
  await page.getByRole('button', { name: 'Create website' }).click();
  await expect(page.getByText('Websites ready')).toBeVisible({ timeout: 90_000 });
  const first = page.getByRole('article').first();
  const second = page.getByRole('article').nth(1);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(2);

  // At the right end of the heading row, above the corner of the preview
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const edit = (await first.getByRole('button', { name: /^Edit / }).boundingBox())!;
    const heading = (await first.getByRole('heading', { level: 2 }).boundingBox())!;
    const shot = (await first.locator('.shot').boundingBox())!;
    expect(Math.abs(edit.x + edit.width - (shot.x + shot.width))).toBeLessThanOrEqual(2);
    expect(edit.y + edit.height).toBeLessThanOrEqual(shot.y);
    expect(edit.height).toBeGreaterThanOrEqual(40);
    expect(edit.x).toBeGreaterThanOrEqual(heading.x + heading.width - 1);
  }
  await first.scrollIntoViewIfNeeded();
  await fits(page, 'results');

  await first.getByRole('button', { name: 'Edit Patel Hardwer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Correct the text' });
  const text = dialog.getByLabel('What we heard');
  await expect(text).toHaveValue(/Rahul Patel[^]*Rajkot\.$/);
  await expect(text).not.toHaveValue(/Amit Shah/);
  const save = dialog.getByRole('button', { name: 'Update and make the website again' });
  await expect(save).toBeDisabled();
  await fits(page, 'editor');
  const said = await text.inputValue();
  await text.fill(said.replace('Hardwer', 'Hardware').replace('hinges', 'door handles'));
  await expect(save).toBeEnabled();
  await fits(page, 'changed');
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Close without saving your changes?')).toBeVisible();
  await fits(page, 'unsaved');
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  // Typed and not saved yet: a reload of the page loses nothing.
  await page.reload();
  await first.getByRole('button', { name: 'Edit Patel Hardwer' }).click();
  await expect(text).toHaveValue(/door handles/);
  // Nobody said a number: the field is empty and shows no example that reads like one.
  const number = dialog.getByLabel('Mobile number');
  await expect(number).toHaveValue('');
  await expect(number).toHaveAttribute('placeholder', '');
  await number.pressSequentially('96666');
  // Longer than a number: the field stays as it was and says why, once.
  await number.fill('98250 123456');
  await expect(number).toHaveValue('96666');
  await expect(dialog.getByText(/10 digits/)).toHaveCount(1);
  await fits(page, 'number');
  await number.fill('');
  // An eleventh digit does nothing; in the middle the cursor stays.
  await number.pressSequentially('98250123456666');
  await expect(number).toHaveValue('98250 12345');
  await number.evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 2));
  await page.keyboard.press('7');
  await expect(number).toHaveValue('98250 12345');
  expect(await number.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(2);

  const posts: string[] = [];
  page.on('request', (r) => r.method() === 'POST' && posts.push(new URL(r.url()).pathname));
  await save.dblclick();
  await expect(dialog).toHaveCount(0);
  await expect(first.getByText(/Making the new version/)).toBeVisible();
  await expect(first.getByRole('link', { name: 'Open website' })).toBeVisible();
  await fits(page, 'making');
  expect(posts.filter((p) => p.endsWith('/rewrite'))).toHaveLength(1);
  await expect(first.getByRole('heading', { name: 'Patel Hardware' })).toBeVisible({ timeout: 60_000 });
  await expect(first.getByText(/Making the new version/)).toHaveCount(0, { timeout: 60_000 });
  await expect(second.getByRole('heading', { name: 'ABC Industries' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await fits(page, 'made');
  await first.getByRole('button', { name: 'Edit Patel Hardware' }).click();
  await expect(dialog.getByLabel('Products or services, one on each line')).toHaveValue(/door handles/);
  await expect(number).toHaveValue('98250 12345');

  // The new version cannot be made: the website stays, and so does the edit.
  await dialog.getByLabel('Business name').fill('Breakdown Works');
  await save.click();
  await expect(first.getByText(/The new version could not be made/)).toBeVisible({ timeout: 90_000 });
  await expect(first.getByRole('link', { name: 'Open website' })).toBeVisible();
  await fits(page, 'failed');
  await first.getByRole('button', { name: /^Edit / }).click();
  await expect(dialog.getByLabel('Business name')).toHaveValue('Breakdown Works');
  await dialog.getByLabel('Business name').fill('Patel Hardware');
  await save.click();
  await expect(first.getByText(/Making the new version/)).toBeVisible();
  await expect(first.getByText(/Making the new version|could not be made/)).toHaveCount(0, {
    timeout: 60_000,
  });

  // Software asked for in the text: both are made, and the card says so.
  await expect(first.getByRole('link', { name: 'View demo software' })).toHaveCount(0);
  await first.getByRole('button', { name: 'Edit Patel Hardware' }).click();
  await expect(dialog.getByRole('radio', { name: 'Website only' })).toBeChecked();
  await text.fill(`${await text.inputValue()} We need software to manage our business.`);
  await dialog.getByText('If the text asks for software').scrollIntoViewIfNeeded();
  await fits(page, 'software');
  await save.click();
  await expect(first.getByText(/Making the new website and the demo software/)).toBeVisible();
  await fits(page, 'making-both');
  await expect(first.getByRole('link', { name: 'View demo software' })).toBeVisible({ timeout: 60_000 });
  await fits(page, 'both');
});
