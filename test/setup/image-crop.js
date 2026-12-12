import { createImage } from '../support/image.js';

/** @import { Page } from '@playwright/test'; */

/**
 * Sets up the ImageCrop test page.
 * @param {object} fixtures The test fixtures.
 * @param {Page} fixtures.page The Playwright page.
 * @returns {Promise<void>} The promise.
 */
export async function setupImageCrop({ page }) {
    await page.evaluate(() => {
        $.setHtml(document.body, '<div id="crop"><span>Existing content</span></div><div id="crop2"></div>');
    });

    const file = await createImage(page);

    await page.evaluate((file) => {
        window.imageFile = file;
    }, file);
}
