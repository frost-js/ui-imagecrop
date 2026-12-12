import { expect, test } from '#test';
import { setupImageCrop } from '../setup/image-crop.js';
import { createImage } from '../support/image.js';

test.describe('ImageCrop', () => {
    test.beforeEach(setupImageCrop);

    test.describe('#init', () => {
        for (const { name, init } of [
            { name: 'class', init: () => UI.ImageCrop.init($.findOne('#crop')) },
            { name: 'QuerySet', init: () => $('#crop').imagecrop() },
        ]) {
            test(`creates and registers an ImageCrop (${name})`, async ({ page }) => {
                const instance = await page.evaluateHandle(init);

                expect(await instance.evaluate((value) => value instanceof UI.ImageCrop)).toBe(true);
                expect(await instance.evaluate((value) => value === $.getData('#crop', 'imagecrop'))).toBe(true);
                await expect(page.locator('#crop canvas')).toHaveCount(1);
                await expect(page.locator('#crop > span')).toHaveText('Existing content');
            });
        }

        test('creates multiple ImageCrops and returns the first (QuerySet)', async ({ page }) => {
            const instance = await page.evaluateHandle(() => $('#crop, #crop2').imagecrop());

            expect(await instance.evaluate((value) => value === $.getData('#crop', 'imagecrop'))).toBe(true);
            expect(await page.evaluate(() => $.getData('#crop2', 'imagecrop') instanceof UI.ImageCrop)).toBe(true);
            await expect(page.locator('canvas')).toHaveCount(2);
        });

        test('reuses an existing instance without changing its options', async ({ page }) => {
            const instance = await page.evaluateHandle(() => UI.ImageCrop.init($.findOne('#crop'), { circle: true }));

            expect(await instance.evaluate((value) => UI.ImageCrop.init(value.node, { circle: false }) === value)).toBe(true);
            await expect(page.locator('#crop .overflow-hidden')).toHaveClass(/rounded-circle/);
            await expect(page.locator('#crop canvas')).toHaveCount(1);
        });

        test('exposes frozen options with explicit values taking precedence over data attributes', async ({ page }) => {
            const instance = await page.evaluateHandle(() => {
                const node = $.findOne('#crop');

                $.setDataset(node, 'uiCircle', true);
                $.setDataset(node, 'uiPreviewWidth', 200);

                return UI.ImageCrop.init(node, { previewWidth: 250 });
            });

            expect(await instance.evaluate((value) => Object.isFrozen(value.options))).toBe(true);
            expect(await instance.evaluate((value) => value.options.previewWidth)).toBe(250);
            expect(await instance.evaluate((value) => value.options.previewHeight)).toBe(300);
            await expect(page.locator('#crop .overflow-hidden')).toHaveClass(/rounded-circle/);
        });

        for (const { name, options } of [
            { name: 'zero preview width', options: { previewWidth: 0 } },
            { name: 'negative preview height', options: { previewHeight: -1 } },
            { name: 'negative maximum preview width', options: { maxPreviewWidth: -1 } },
            { name: 'zero maximum output width', options: { maxWidth: 0 } },
            { name: 'reversed zoom limits', options: { minZoom: 2, maxZoom: 1 } },
        ]) {
            test(`cleans up failed initialization with ${name}`, async ({ page }) => {
                await expect(page.evaluate((options) => UI.ImageCrop.init($.findOne('#crop'), options), options)).rejects.toThrow();
                expect(await page.evaluate(() => $.hasData('#crop', 'imagecrop'))).toBe(false);
                await expect(page.locator('#crop canvas')).toHaveCount(0);
                await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
                await expect(page.locator('#crop canvas')).toHaveCount(1);
            });
        }
    });

    test.describe('#dispose', () => {
        for (const { name, dispose } of [
            { name: 'class', dispose: (instance) => instance.dispose() },
            { name: 'QuerySet', dispose: () => $('#crop').imagecrop('dispose') },
        ]) {
            test(`removes the component and preserves existing content (${name})`, async ({ page }) => {
                const instance = await page.evaluateHandle(() => UI.ImageCrop.init($.findOne('#crop')));

                await page.evaluate(dispose, instance);
                expect(await instance.evaluate((value) => value.node)).toBeNull();
                expect(await instance.evaluate((value) => value.options)).toBeNull();
                expect(await page.evaluate(() => $.hasData('#crop', 'imagecrop'))).toBe(false);
                await expect(page.locator('#crop canvas')).toHaveCount(0);
                await expect(page.locator('#crop > span')).toHaveText('Existing content');
            });
        }

        test('is repeatable and allows reinitialization', async ({ page }) => {
            await page.evaluate(() => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));

                crop.dispose();
                crop.dispose();
                UI.ImageCrop.init($.findOne('#crop'));
            });

            await expect(page.locator('#crop canvas')).toHaveCount(1);
        });

        test('disposes when fQuery removes the host', async ({ page }) => {
            const instance = await page.evaluateHandle(() => UI.ImageCrop.init($.findOne('#crop')));

            await page.evaluate(() => $.remove('#crop'));
            expect(await instance.evaluate((value) => value.node)).toBeNull();
            await expect(page.locator('#crop')).toHaveCount(0);
        });

        test('rejects an outstanding file read with AbortError', async ({ page }) => {
            expect(await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));
                const pending = crop.load(window.imageFile).catch((error) => error.name);

                crop.dispose();

                return pending;
            })).toBe('AbortError');
            await expect(page.locator('#crop canvas')).toHaveCount(0);
        });

        test('rejects an outstanding decode and revokes its URL', async ({ page }) => {
            const state = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));
                const create = URL.createObjectURL;
                const revoke = URL.revokeObjectURL;
                const revoked = [];
                let created;

                URL.createObjectURL = (file) => {
                    created = create(file);
                    queueMicrotask(() => crop.dispose());

                    return created;
                };

                URL.revokeObjectURL = (url) => {
                    revoked.push(url);
                    revoke(url);
                };

                try {
                    const error = await crop.load(window.imageFile).catch((error) => error.name);

                    return { error, created, revoked };
                } finally {
                    URL.createObjectURL = create;
                    URL.revokeObjectURL = revoke;
                }
            });

            expect(state.error).toBe('AbortError');
            expect(state.revoked).toContain(state.created);
            await expect(page.locator('#crop canvas')).toHaveCount(0);
        });

        test('ignores queued drag movement after disposal', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));

                await crop.load(window.imageFile);
            });
            await page.locator('#crop canvas').hover({ position: { x: 150, y: 150 } });
            await page.mouse.down();
            await page.evaluate(() => $.getData('#crop', 'imagecrop').dispose());
            await page.mouse.move(250, 250, { steps: 5 });
            await page.mouse.up();
            await expect(page.locator('#crop canvas')).toHaveCount(0);
        });
    });

    test.describe('#getBounds', () => {
        for (const { name, get } of [
            { name: 'class', get: () => $.getData('#crop', 'imagecrop').getBounds() },
            { name: 'QuerySet', get: () => $('#crop').imagecrop('getBounds') },
        ]) {
            test(`returns source coordinates (${name})`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                const bounds = await page.evaluate(get);

                for (const [index, expected] of [80, 0, 560, 480].entries()) {
                    expect(bounds[index]).toBeCloseTo(expected);
                }
            });
        }

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds())).rejects.toThrow('Load an image');
        });
    });

    test.describe('#getZoom', () => {
        for (const { name, get } of [
            { name: 'class', get: () => $.getData('#crop', 'imagecrop').getZoom() },
            { name: 'QuerySet', get: () => $('#crop').imagecrop('getZoom') },
        ]) {
            test(`returns the fitted zoom (${name})`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                expect(await page.evaluate(get)).toBeCloseTo(0.625);
            });
        }

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).rejects.toThrow('Load an image');
        });
    });

    test.describe('#load', () => {
        for (const { name, load } of [
            { name: 'class', load: () => UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile) },
            { name: 'QuerySet', load: () => $('#crop').imagecrop('load', window.imageFile) },
        ]) {
            test(`loads an image and sizes the viewport (${name})`, async ({ page }) => {
                await page.evaluate(load);
                await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
                await expect(page.locator('#crop canvas')).toHaveAttribute('height', '480');
                await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '300px');
                await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '300px');
            });
        }

        test('uses explicit source offsets and zoom', async ({ page }) => {
            const bounds = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));

                await crop.load(window.imageFile, { x: 400, y: 250, zoom: 1 });

                return crop.getBounds();
            });

            for (const [index, expected] of [90, 80, 390, 380].entries()) {
                expect(bounds[index]).toBeCloseTo(expected);
            }
        });

        test('resets mirroring when loading a normal image after a mirrored image', async ({ page }) => {
            const mirrored = await createImage(page, { orientation: 2 });

            await page.evaluate(async (file) => {
                await UI.ImageCrop.init($.findOne('#crop')).load(file);
            }, mirrored);

            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[2])).toBeGreaterThan(240);
            await page.evaluate(() => $.getData('#crop', 'imagecrop').load(window.imageFile));
            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[0])).toBe(255);
            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[2])).toBe(0);
        });

        test('aborts a superseded load and commits only the replacement', async ({ page }) => {
            const replacement = await createImage(page, { width: 320, height: 240 });

            expect(await page.evaluate(async (file) => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));
                const pending = crop.load(window.imageFile).catch((error) => error.name);

                await crop.load(file);

                return pending;
            }, replacement)).toBe('AbortError');

            await expect(page.locator('#crop canvas')).toHaveAttribute('width', '320');
            await expect(page.locator('#crop canvas')).toHaveAttribute('height', '240');
        });

        test('rejects input that is not a Blob', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').load(null))).rejects.toThrow('Blob');
        });

        test('rejects zero initial zoom', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').load(window.imageFile, { zoom: 0 }))).rejects.toThrow('positive');
        });

        for (const { name, bytes } of [
            { name: 'empty files', bytes: [] },
            { name: 'truncated JPEG markers', bytes: [255, 216, 255] },
            { name: 'truncated EXIF headers', bytes: [255, 216, 255, 225, 0, 8, 69, 120, 105, 102, 0, 0] },
            { name: 'undecodable images', bytes: [1, 2, 3, 4] },
        ]) {
            test(`rejects ${name} and preserves the previous image`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                const previous = await page.locator('#crop canvas').evaluate((canvas) => canvas.toDataURL());

                await expect(page.evaluate(async (bytes) => {
                    await $.getData('#crop', 'imagecrop').load(new Blob([new Uint8Array(bytes)]));
                }, bytes)).rejects.toThrow();

                await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
                expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.toDataURL())).toBe(previous);
                await page.evaluate(() => $.getData('#crop', 'imagecrop').load(window.imageFile));
            });
        }

        test('rejects images without dimensions and preserves the previous image', async ({ page }) => {
            await page.evaluate(async () => {
                await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
            });

            await expect(page.evaluate(() => {
                const file = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"></svg>'], { type: 'image/svg+xml' });

                return $.getData('#crop', 'imagecrop').load(file);
            })).rejects.toThrow();
            await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[0])).toBe(255);
        });

        for (const failure of ['error', 'abort', 'throw']) {
            test(`recovers from a file reader ${failure}`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                await expect(page.evaluate(async (failure) => {
                    const Reader = window.FileReader;

                    window.FileReader = class extends Reader {
                        readAsArrayBuffer() {
                            if (failure === 'throw') {
                                throw new Error('Could not read the image.');
                            }

                            this.dispatchEvent(new Event(failure));
                        }
                    };
                    try {
                        await $.getData('#crop', 'imagecrop').load(window.imageFile);
                    } finally {
                        window.FileReader = Reader;
                    }
                }, failure)).rejects.toThrow(failure === 'abort' ? 'aborted' : 'Could not read');

                await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
                expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[0])).toBe(255);
                await page.evaluate(() => $.getData('#crop', 'imagecrop').load(window.imageFile));
            });
        }

        test('rejects loading after disposal', async ({ page }) => {
            const instance = await page.evaluateHandle(() => UI.ImageCrop.init($.findOne('#crop')));

            await instance.evaluate((value) => value.dispose());
            await expect(instance.evaluate((value) => value.load(window.imageFile))).rejects.toThrow('disposed');
        });
    });

    test.describe('#result', () => {
        test('returns a canvas with numeric dimensions and the cropped image', async ({ page }) => {
            const canvas = await page.evaluateHandle(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));

                await crop.load(window.imageFile);

                const result = await crop.result({ type: 'canvas' });

                $.setProperty(result, 'id', 'result');
                $.append(document.body, result);

                return result;
            });

            await expect(page.locator('#result')).toHaveAttribute('width', '300');
            await expect(page.locator('#result')).toHaveAttribute('height', '300');
            expect(await canvas.evaluate((value) => value.getContext('2d').getImageData(25, 25, 1, 1).data[0])).toBe(255);
        });

        test('returns an encoded Blob through QuerySet', async ({ page }) => {
            const blob = await page.evaluateHandle(async () => {
                await $('#crop').imagecrop('load', window.imageFile);

                return $('#crop').imagecrop('result', { type: 'blob' });
            });

            expect(await blob.evaluate((value) => value instanceof Blob)).toBe(true);
            expect(await blob.evaluate((value) => value.type)).toBe('image/png');

            const image = await blob.evaluateHandle((value) => createImageBitmap(value));

            expect(await image.evaluate((value) => value.width)).toBe(300);
            expect(await image.evaluate((value) => value.height)).toBe(300);
            expect(await image.evaluate((value) => {
                const canvas = $.create('canvas');
                const context = canvas.getContext('2d');

                context.drawImage(value, 0, 0);
                value.close();

                return context.getImageData(25, 25, 1, 1).data[0];
            })).toBe(255);
        });

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').result())).rejects.toThrow('Load an image');
        });
    });

    test.describe('#rotate', () => {
        for (const { name, rotate } of [
            { name: 'class', rotate: () => $.getData('#crop', 'imagecrop').rotate(-90) },
            { name: 'QuerySet', rotate: () => $('#crop').imagecrop('rotate', -90) },
        ]) {
            test(`supports negative quarter turns (${name})`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });
                await page.evaluate(rotate);
                await expect(page.locator('#crop canvas')).toHaveAttribute('width', '480');
                await expect(page.locator('#crop canvas')).toHaveAttribute('height', '640');
                expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(50, 50, 1, 1).data[2])).toBe(255);
            });
        }

        test('restores pixels and bounds after a complete turn', async ({ page }) => {
            await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'));

                await crop.load(window.imageFile, { zoom: 1 });
                crop.setBounds(100, 50, 400, 350);
            });

            const before = await page.locator('#crop canvas').evaluate((canvas) => canvas.toDataURL());

            await page.evaluate(() => {
                const crop = $.getData('#crop', 'imagecrop');

                for (let turn = 0; turn < 4; turn++) {
                    crop.rotate();
                }
            });

            expect(await page.locator('#crop canvas').evaluate((canvas) => canvas.toDataURL())).toBe(before);

            const bounds = await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds());

            for (const [index, expected] of [100, 50, 400, 350].entries()) {
                expect(bounds[index]).toBeCloseTo(expected);
            }
        });

        test('reclamps offsets for a non-square viewport', async ({ page }) => {
            const bounds = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { previewWidth: 300, previewHeight: 100 });

                await crop.load(window.imageFile, { zoom: 1 });
                crop.setBounds(0, 0, 300, 100);
                crop.rotate();

                return crop.getBounds();
            });

            expect(bounds[0]).toBeGreaterThanOrEqual(0);
            expect(bounds[1]).toBeGreaterThanOrEqual(0);
            expect(bounds[2]).toBeLessThanOrEqual(480);
            expect(bounds[3]).toBeLessThanOrEqual(640);
        });

        for (const { name, angle } of [
            { name: 'a non-quarter turn', angle: 45 },
            { name: 'NaN', angle: NaN },
            { name: 'infinity', angle: Infinity },
        ]) {
            test(`rejects ${name} without changing the image`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                await expect(page.evaluate((angle) => $.getData('#crop', 'imagecrop').rotate(angle), angle)).rejects.toThrow('multiple of 90');

                await expect(page.locator('#crop canvas')).toHaveAttribute('width', '640');
            });
        }

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').rotate())).rejects.toThrow('Load an image');
        });
    });

    test.describe('#setBounds', () => {
        for (const { name, set } of [
            { name: 'class', set: () => $.getData('#crop', 'imagecrop').setBounds(100, 100, 300, 300) },
            { name: 'QuerySet', set: () => $('#crop').imagecrop('setBounds', 100, 100, 300, 300) },
        ]) {
            test(`sets the crop coordinates (${name})`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });
                await page.evaluate(set);

                const bounds = await page.evaluate(() => $.getData('#crop', 'imagecrop').getBounds());

                for (const [index, expected] of [100, 100, 300, 300].entries()) {
                    expect(bounds[index]).toBeCloseTo(expected);
                }
            });
        }

        test('resizes the viewport at the current zoom', async ({ page }) => {
            const bounds = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { resize: true });

                await crop.load(window.imageFile, { zoom: 1 });
                crop.setBounds(100, 100, 300, 250);

                return crop.getBounds();
            });

            await expect(page.locator('#crop > .position-relative')).toHaveCSS('width', '200px');
            await expect(page.locator('#crop > .position-relative')).toHaveCSS('height', '150px');
            expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBe(1);
            for (const [index, expected] of [100, 100, 300, 250].entries()) {
                expect(bounds[index]).toBeCloseTo(expected);
            }
        });

        test('centers the requested bounds when zoom and resize are disabled', async ({ page }) => {
            const bounds = await page.evaluate(async () => {
                const crop = UI.ImageCrop.init($.findOne('#crop'), { zoom: false });

                await crop.load(window.imageFile, { zoom: 1 });
                crop.setBounds(100, 100, 300, 300);

                return crop.getBounds();
            });

            for (const [index, expected] of [50, 50, 350, 350].entries()) {
                expect(bounds[index]).toBeCloseTo(expected);
            }
        });

        for (const { name, bounds } of [
            { name: 'zero width', bounds: [0, 0, 0, 10] },
            { name: 'reversed horizontal bounds', bounds: [10, 0, 0, 10] },
            { name: 'reversed vertical bounds', bounds: [0, 10, 10, 0] },
        ]) {
            test(`rejects ${name} without mutating the crop`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                await expect(page.evaluate((bounds) => $.getData('#crop', 'imagecrop').setBounds(...bounds), bounds)).rejects.toThrow('positive');

                expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(0.625);
            });
        }

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').setBounds())).rejects.toThrow('Load an image');
        });
    });

    test.describe('#setZoom', () => {
        for (const { name, set } of [
            { name: 'class', set: () => $.getData('#crop', 'imagecrop').setZoom(2) },
            { name: 'QuerySet', set: () => $('#crop').imagecrop('setZoom', 2) },
        ]) {
            test(`sets the zoom (${name})`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });
                await page.evaluate(set);
                expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBe(2);
                await expect(page.locator('#crop canvas')).toHaveCSS('transform', 'matrix(2, 0, 0, 2, -490, -330)');
            });
        }

        for (const { name, zoom } of [
            { name: 'zero', zoom: 0 },
            { name: 'a negative value', zoom: -1 },
            { name: 'NaN', zoom: NaN },
            { name: 'infinity', zoom: Infinity },
        ]) {
            test(`rejects ${name} without mutating the crop`, async ({ page }) => {
                await page.evaluate(async () => {
                    await UI.ImageCrop.init($.findOne('#crop')).load(window.imageFile);
                });

                await expect(page.evaluate((zoom) => $.getData('#crop', 'imagecrop').setZoom(zoom), zoom)).rejects.toThrow('positive');

                expect(await page.evaluate(() => $.getData('#crop', 'imagecrop').getZoom())).toBeCloseTo(0.625);
            });
        }

        test('rejects calls before loading an image', async ({ page }) => {
            await page.evaluate(() => UI.ImageCrop.init($.findOne('#crop')));
            await expect(page.evaluate(() => $.getData('#crop', 'imagecrop').setZoom())).rejects.toThrow('Load an image');
        });
    });
});
