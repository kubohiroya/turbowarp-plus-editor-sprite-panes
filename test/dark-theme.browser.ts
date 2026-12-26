import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

let browser;
before(async () => { browser = await chromium.launch({executablePath: process.env.SPRITE_PROPERTIES_CHROME}); });
after(() => browser?.close());

// The GUI's dark theme changes --text-primary but leaves --text-primary-transparent at the light theme's color.
const themes = {
    light: '--text-primary:#575e75;--text-primary-transparent:rgba(87,94,117,.75);--ui-white:#fff;background:#fff',
    dark: '--text-primary:#eee;--text-primary-transparent:rgba(87,94,117,.75);--ui-white:#111;background:#111'
};

test('secondary text follows the theme, and keeps its color in the light one', async () => {
    const css = await Promise.all(['sprite-asset-pane.css', 'sprite-properties.css']
        .map(file => readFile(new URL('../src/' + file, import.meta.url), 'utf8')));
    const page = await browser.newPage();
    const colors = async theme => {
        await page.setContent(`<html style="${themes[theme]}"><style>${css.join('\n')}</style><body><section class="tw-sprite-variables">
            <div class="tw-sprite-variables__intro"><p>text</p></div>
            <table class="tw-sprite-variables__table"><thead><tr><th class="tw-sprite-variables__actions-cell">text</th></tr></thead></table></section></body></html>`);
        return page.locator('.tw-sprite-variables__intro p, th').evaluateAll(nodes => nodes.map(node => {
            // A canvas turns any color notation into numbers.
            const context = document.createElement('canvas').getContext('2d');
            const paint = color => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
            const read = () => [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
            paint(getComputedStyle(document.documentElement).backgroundColor);
            const background = read();
            paint(getComputedStyle(node).color);
            const color = read();
            const luminance = rgb => rgb.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
                .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
            const [a, b] = [luminance(color), luminance(background)].sort((x, y) => y - x);
            return {color, contrast: (a + .05) / (b + .05)};
        }));
    };
    const dark = await colors('dark');
    assert.equal(dark.length, 2);
    for (const {contrast} of dark) assert.ok(contrast >= 4.5, `the contrast is ${contrast}`);
    for (const {color} of await colors('light')) {
        // rgba(87, 94, 117, .75) on white
        [129, 134, 152].forEach((value, index) => assert.ok(Math.abs(color[index] - value) <= 1, `the color is ${color}`));
    }
    await page.close();
});
