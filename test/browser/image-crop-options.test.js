import { expect, test } from '#test';
import { setupTouchEvents } from '../setup/browser.js';
import { setupImageCrop } from '../setup/image-crop.js';
import { createImage } from '../support/image.js';

test.describe('ImageCrop', () => {
    test.beforeEach(setupImageCrop);

    test.describe('zoom option', () => {
        test.beforeEach(async ({ page }) => {
            await setupTouchEvents(page);
        });

        test('disables programmatic, wheel, and pinch zoom', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { zoom: false });

                await crop.load(window.imageFile, { zoom: 1 });
                crop.setZoom(2);

                const container = $.findOne('#crop .overflow-hidden');

                container.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
                for (const [type, positions] of [['touchstart', [100, 200]], ['touchmove', [50, 250]], ['touchend', []]]) {
                    const event = window.createTouchEvent(type, positions);

                    (type === 'touchstart' ? container : window).dispatchEvent(event);
                    await Promise.resolve();
                }
            });

            expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBe(1);
        });
    });

    for (const { name, options, requested, expected } of [
        { name: 'minZoom', options: { minZoom: .8 }, requested: .1, expected: .8 },
        { name: 'maxZoom', options: { maxZoom: 2 }, requested: 10, expected: 2 },
    ]) {
        test.describe(`${name} option`, () => {
            test('clamps programmatic zoom to the configured limit', async ({ page }) => {
                await page.evaluate(async ({ options, requested }) => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'), options);

                    await crop.load(window.imageFile);
                    crop.setZoom(requested);
                }, { options, requested });

                expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(expected);
            });
        });
    }

    test.describe('zoomAmount option', () => {
        test('uses the configured wheel increment', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { zoomAmount: .25 });

                await crop.load(window.imageFile, { zoom: 1 });
            });
            await page.locator('#crop .overflow-hidden').hover();
            await page.mouse.wheel(0, -100);
            await expect.poll(() => page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(1.25);
        });
    });

    test.describe('rotate option', () => {
        test('disables rotation', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { rotate: false });

                await crop.load(window.imageFile);
                crop.rotate();
            });

            await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
            await expect(page.locator('#crop canvas')).toHaveAttribute('height', '480');
            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[0])).toBe(255);
        });
    });

    test.describe('enforceBoundary option', () => {
        test('allows zoom and bounds outside the image when disabled', async ({ page }) => {
            const bounds = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { enforceBoundary: false });

                await crop.load(window.imageFile);
                crop.setBounds(-100, -100, 900, 900);

                return crop.getBounds();
            });

            for (const [index, expected] of [-100, -100, 900, 900].entries()) {
                expect(bounds[index]).toBeCloseTo(expected);
            }
        });
    });

    test.describe('resize option', () => {
        test('has no resize handle when disabled', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.locator('#crop .top-100')).toHaveCount(0);
        });

        test('limits resizing to the scaled image dimensions', async ({ page }) => {
            await page.evaluate(async () => {
                await UI.ImageCrop.init($.findOne('#crop'), { resize: true }).load(window.imageFile, { zoom: .625 });
            });
            await page.locator('#crop .top-100').hover();
            await page.mouse.down();
            await page.mouse.move(750, 550, { steps: 4 });
            await page.mouse.up();
            await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '400px');
            await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '300px');
        });

        for (const direction of ['ltr', 'rtl']) {
            test(`preserves the image position while resizing without boundary enforcement (${direction})`, async ({ page }) => {
                await page.evaluate(async (direction) => {
                    $.setProperty(document.documentElement, 'dir', direction);

                    const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true, enforceBoundary: false });

                    await crop.load(window.imageFile);
                }, direction);

                const canvas = page.locator('#crop canvas');
                const before = await canvas.boundingBox();
                const handle = await page.locator('#crop .top-100').boundingBox();
                const viewport = await page.locator('#crop > .position-relative').boundingBox();

                expect(handle.x).toBeCloseTo(viewport.x + viewport.width);
                expect(handle.y).toBeCloseTo(viewport.y + viewport.height);
                await page.mouse.move(handle.x + 2, handle.y + 2);
                await page.mouse.down();
                await page.mouse.move(handle.x + 42, handle.y + 32, { steps: 5 });
                await page.mouse.up();
                await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '340px');
                await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '330px');

                const after = await canvas.boundingBox();

                expect(after.x).toBeCloseTo(before.x);
                expect(after.y).toBeCloseTo(before.y);
            });
        }

        test('keeps dimensions positive when dragging past the minimum', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true, enforceBoundary: false });

                await crop.load(window.imageFile);
            });

            const handle = page.locator('#crop .top-100');

            await handle.hover();
            await page.mouse.down();
            await page.mouse.move(-100, -100, { steps: 5 });
            await page.mouse.up();
            await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '1px');
            await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '1px');
        });
    });

    for (const { option, dimension } of [
        { option: 'maxPreviewWidth', dimension: 'width' },
        { option: 'maxPreviewHeight', dimension: 'height' },
    ]) {
        test.describe(`${option} option`, () => {
            test(`limits initial and resized viewport ${dimension}`, async ({ page }) => {
                await page.evaluate(async (option) => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true, [option]: 200 });

                    await crop.load(window.imageFile, { zoom: 1 });
                }, option);

                const viewport = page.locator('#crop > .position-relative');

                await expect(viewport).toHaveCSS(dimension, '200px');

                await page.locator('#crop .top-100').hover();
                await page.mouse.down();
                await page.mouse.move(500, 400, { steps: 4 });
                await page.mouse.up();

                await expect(viewport).toHaveCSS(dimension, '200px');
            });
        });
    }

    test.describe('exifOrientation option', () => {
        for (const enabled of [true, false]) {
            test(`applies EXIF exactly once when ${enabled ? 'enabled' : 'disabled'}`, async ({ page }) => {
                const file = await createImage(page, { orientation: 6 });

                await page.evaluate(async ({ file, enabled }) => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'), { exifOrientation: enabled });

                    await crop.load(file);
                }, { file, enabled });

                await expect(page.locator('#crop canvas')).toHaveAttribute('width', enabled ? '480' : '640');
                await expect(page.locator('#crop canvas')).toHaveAttribute('height', enabled ? '640' : '480');
                expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[0])).toBeGreaterThan(240);
            });
        }
    });
});
