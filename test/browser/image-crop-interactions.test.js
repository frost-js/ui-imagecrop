import { expect, test } from '#test';
import { setupTouchEvents } from '../setup/browser.js';
import { setupImageCrop } from '../setup/image-crop.js';

test.describe('ImageCrop', () => {
    test.beforeEach(setupImageCrop);

    test.describe('events', () => {
        test('does not emit an update when loading an image', async ({ page }) => {
            expect(await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));
                let updates = 0;

                $.addEvent(crop.node, 'update.ui.imagecrop', () => updates++);
                await crop.load(window.imageFile);

                return updates;
            })).toBe(0);
        });

        for (const { name, update, count } of [
            { name: 'emits one update when zoom changes', update: (crop) => crop.setZoom(1), count: 1 },
            { name: 'emits one update when bounds change', update: (crop) => crop.setBounds(100, 100, 400, 400), count: 1 },
            { name: 'emits one update when rotated', update: (crop) => crop.rotate(), count: 1 },
            { name: 'does not emit an update for unchanged zoom', update: (crop) => crop.setZoom(crop.getZoom()), count: 0 },
            { name: 'does not emit an update for zero rotation', update: (crop) => crop.rotate(0), count: 0 },
        ]) {
            test(name, async ({ page }) => {
                const instance = await page.evaluateHandle(async () => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'));

                    await crop.load(window.imageFile);
                    window.updates = 0;
                    $.addEvent(crop.node, 'update.ui.imagecrop', () => window.updates++);

                    return crop;
                });

                await page.evaluate(update, instance);

                expect(await page.evaluate(() => window.updates)).toBe(count);
            });
        }

        for (const method of ['rotate', 'setBounds', 'setZoom']) {
            test(`can dispose in an update listener during ${method}`, async ({ page }) => {
                await page.evaluate(async (method) => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'));

                    await crop.load(window.imageFile);
                    $.addEvent(crop.node, 'update.ui.imagecrop', () => crop.dispose());

                    const args = { rotate: [90], setBounds: [0, 0, 200, 200], setZoom: [2] };

                    crop[method](...args[method]);
                }, method);

                await expect(page.locator('#crop canvas')).toHaveCount(0);
            });
        }
    });

    test.describe('user events', () => {
        test.beforeEach(async ({ page }) => {
            await setupTouchEvents(page);
        });

        test.describe('mouse', () => {
            for (const direction of ['ltr', 'rtl']) {
                test(`pans with the mouse in ${direction}`, async ({ page }) => {
                    await page.evaluate(async (direction) => {
                        $.setProperty(document.documentElement, 'dir', direction);

                        const crop = UI.ImageCrop.init($.findOne('#crop'));

                        await crop.load(window.imageFile, { zoom: 1 });
                        window.updates = 0;
                        $.addEvent(crop.node, 'update.ui.imagecrop', () => window.updates++);
                    }, direction);

                    const box = await page.locator('#crop .overflow-hidden').boundingBox();

                    await page.mouse.move(box.x + 100, box.y + 100);
                    await page.mouse.down();
                    await page.mouse.move(box.x + 140, box.y + 120, { steps: 4 });
                    await page.mouse.up();

                    const bounds = await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds());

                    for (const [index, expected] of [130, 70, 430, 370].entries()) {
                        expect(bounds[index]).toBeCloseTo(expected);
                    }

                    expect(await page.evaluate(() => window.updates)).toBeGreaterThan(0);
                    await page.mouse.move(box.x + 200, box.y + 200);
                    expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds()[0])).toBeCloseTo(130);
                });
            }

            test('clamps dragging to the image boundary', async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile, { zoom: 1 });
                });
                await page.locator('#crop .overflow-hidden').hover();
                await page.mouse.down();
                await page.mouse.move(750, 550, { steps: 4 });
                await page.mouse.up();

                const bounds = await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds());

                for (const [index, expected] of [0, 0, 300, 300].entries()) {
                    expect(bounds[index]).toBeCloseTo(expected);
                }
            });

            test('ignores secondary-button dragging and resizing', async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop'), { resize: true }).load(window.imageFile, { zoom: 1 });
                });
                for (const selector of ['#crop .overflow-hidden', '#crop .top-100']) {
                    await page.locator(selector).hover();
                    await page.mouse.down({ button: 'right' });
                    await page.mouse.move(500, 400, { steps: 4 });
                    await page.mouse.up({ button: 'right' });
                }

                await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '300px');
                await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '300px');
                expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds()[0])).toBeCloseTo(170);
            });
        });

        test.describe('wheel', () => {
            test('zooms in and out with the wheel', async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile, { zoom: 1 });
                });
                await page.locator('#crop .overflow-hidden').hover();
                await page.mouse.wheel(0, -100);
                await expect.poll(() => page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(1.1);
                await page.mouse.wheel(0, 100);
                await expect.poll(() => page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(1);
            });
        });

        test.describe('touch', () => {
            for (const { name, start, end, zoom, left } of [
                { name: 'pans with one touch', start: [100], end: [140], zoom: 1, left: 130 },
                { name: 'zooms in with a pinch', start: [100, 200], end: [50, 250], zoom: 1 + 100 / Math.hypot(300, 300) },
                { name: 'zooms out with a pinch', start: [50, 250], end: [100, 200], zoom: 1 - 100 / Math.hypot(300, 300) },
                { name: 'ignores three touches', start: [100, 150, 200], end: [50, 150, 250], zoom: 1, left: 170 },
            ]) {
                test(name, async ({ page }) => {
                    await page.evaluate(async ({ start, end }) => {
                        const crop = UI.ImageCrop.init($.findOne('#crop'));

                        await crop.load(window.imageFile, { zoom: 1 });

                        const container = $.findOne('#crop .overflow-hidden');

                        for (const [type, positions] of [['touchstart', start], ['touchmove', end], ['touchend', []]]) {
                            const event = window.createTouchEvent(type, positions);

                            (type === 'touchstart' ? container : window).dispatchEvent(event);
                            await Promise.resolve();
                        }
                    }, { start, end });

                    expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(zoom);
                    if (left !== undefined) {
                        expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds()[0])).toBeCloseTo(left);
                    }
                });
            }

            for (const { remaining, zoom } of [
                { remaining: 50, zoom: true },
                { remaining: 250, zoom: true },
                { remaining: 50, zoom: false },
                { remaining: 250, zoom: false },
            ]) {
                test(`resumes panning from the remaining touch at ${remaining} with zoom ${zoom}`, async ({ page }) => {
                    const movement = await page.evaluate(async ({ remaining, zoom }) => {
                        const crop = UI.ImageCrop.init($.findOne('#crop'), { zoom });

                        await crop.load(window.imageFile, { zoom: 1 });

                        const container = $.findOne('#crop .overflow-hidden');
                        const canvas = $.findOne('#crop canvas');

                        for (const [type, positions] of [
                            ['touchstart', [100]],
                            ['touchstart', [100, 200]],
                            ['touchmove', [50, 250]],
                            ['touchend', [remaining]],
                        ]) {
                            const event = window.createTouchEvent(type, positions);

                            container.dispatchEvent(event);
                            await Promise.resolve();
                        }

                        const before = $.rect(canvas);
                        const move = window.createTouchEvent('touchmove', [remaining + 1], 102);

                        window.dispatchEvent(move);
                        await Promise.resolve();

                        const after = $.rect(canvas);
                        const end = window.createTouchEvent('touchend', []);

                        window.dispatchEvent(end);
                        await Promise.resolve();

                        return { x: after.x - before.x, y: after.y - before.y };
                    }, { remaining, zoom });

                    expect(movement.x).toBeCloseTo(1);
                    expect(movement.y).toBeCloseTo(2);
                    expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(zoom ? 1 + 100 / Math.hypot(300, 300) : 1);
                });
            }

            test('stops pinch zoom after touch cancellation', async ({ page }) => {
                const zoom = await page.evaluate(async () => {
                    const crop = UI.ImageCrop.init($.findOne('#crop'));

                    await crop.load(window.imageFile, { zoom: 1 });

                    for (const [type, positions] of [
                        ['touchstart', [100, 200]],
                        ['touchcancel', []],
                        ['touchmove', [50, 250]],
                    ]) {
                        const event = window.createTouchEvent(type, positions);

                        (type === 'touchstart' ? $.findOne('#crop .overflow-hidden') : window).dispatchEvent(event);
                        await Promise.resolve();
                    }

                    return crop.getZoom();
                });

                expect(zoom).toBe(1);
            });
        });

        test.describe('interruption', () => {
            for (const gesture of ['pan', 'resize', 'pinch']) {
                for (const action of ['dispose', 'load']) {
                    test(`ignores stale ${gesture} movement after ${action}`, async ({ page }) => {
                        await page.evaluate(async ({ gesture, action }) => {
                            const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true });

                            await crop.load(window.imageFile, { zoom: 1 });

                            const target = $.findOne(gesture === 'resize' ? '#crop .top-100' : '#crop .overflow-hidden');

                            target.dispatchEvent(gesture === 'pinch' ?
                                window.createTouchEvent('touchstart', [100, 200]) :
                                new MouseEvent('mousedown', { clientX: 100, clientY: 100 }));
                            if (action === 'dispose') {
                                crop.dispose();
                            } else {
                                await crop.load(window.imageFile, { zoom: 1 });
                            }

                            window.dispatchEvent(gesture === 'pinch' ?
                                window.createTouchEvent('touchmove', [50, 250]) :
                                new MouseEvent('mousemove', { clientX: 200, clientY: 200 }));
                            await Promise.resolve();
                            window.dispatchEvent(gesture === 'pinch' ?
                                window.createTouchEvent('touchend', []) :
                                new MouseEvent('mouseup'));
                        }, { gesture, action });

                        if (action === 'dispose') {
                            await expect(page.locator('#crop canvas')).toHaveCount(0);
                        } else {
                            await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '300px');
                            expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBe(1);
                            expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds()[0])).toBeCloseTo(170);
                        }
                    });
                }
            }
        });

        test('ignores gestures before loading', async ({ page }) => {
            await page.evaluate(() => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true });
                const container = $.findOne('#crop .overflow-hidden');

                container.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }));
                container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
                window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 200 }));
                window.dispatchEvent(new MouseEvent('mouseup'));

                return crop.load(window.imageFile);
            });

            expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(0.625);
            await expect(page.locator('#crop canvas')).toHaveCSS('transform', 'matrix(0.625, 0, 0, 0.625, -50, 0)');
        });
    });
});
