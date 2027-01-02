import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {dialogFrameImports, dialogFrameRoute} from './dialog-frame-browser-routes.ts';

const require = createRequire(import.meta.url);
const messageScanner = require.resolve('@kubohiroya/turbowarp-plus-editor-project-model/project-messages');

async function openPane(t) {
    const browser = await chromium.launch({headless: true, executablePath: process.env.SPRITE_PROPERTIES_CHROME});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 800, height: 600}});
    const origin = 'http://relation-wait.test';
    const files = new Map([
        ['/pane.js', fileURLToPath(new URL('../dist/sprite-function-pane.js', import.meta.url))],
        ['/operation-history.js', fileURLToPath(new URL('../dist/operation-history.js', import.meta.url))],
        ['/history-button.js', fileURLToPath(new URL('../dist/history-button.js', import.meta.url))],
        ['/project-scripts.js', path.join(path.dirname(messageScanner), 'project-scripts.js')],
        ['/call-graph-geometry.js', fileURLToPath(new URL('../dist/call-graph-geometry.js', import.meta.url))],
        ['/call-graph-layout.js', fileURLToPath(new URL('../dist/call-graph-layout.js', import.meta.url))],
        ['/call-graph-viewport.js', fileURLToPath(new URL('../dist/call-graph-viewport.js', import.meta.url))],
        ['/pane.css', fileURLToPath(new URL('../src/sprite-asset-pane.css', import.meta.url))],
        ['/react-umd.js', path.join(path.dirname(require.resolve('react/package.json')), 'umd/react.development.js')],
        ['/react-dom-umd.js', path.join(path.dirname(require.resolve('react-dom/package.json')), 'umd/react-dom.development.js')]
    ]);
    await page.route(origin + '/**', async route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/project-messages.js') return route.fulfill({contentType: 'application/javascript', body: await readFile(messageScanner)});
        if (pathname === '/message-call-graph.js') return route.fulfill({contentType: 'application/javascript',
            body: (await readFile(new URL('../dist/message-call-graph.js', import.meta.url), 'utf8')).replace("'@kubohiroya/turbowarp-plus-editor-project-model/project-messages'", "'/project-messages.js'")});
        if (pathname === '/') return route.fulfill({contentType: 'text/html', body: `<!doctype html><html lang="ja">
            <link rel="stylesheet" href="/pane.css"><style>#root{width:600px;height:400px}</style><div id="root"></div>
            <script src="/react-umd.js"></script><script src="/react-dom-umd.js"></script>
            <script type="importmap">{"imports":{"react":"/react.js",${dialogFrameImports}}}</script></html>`});
        const frame = await dialogFrameRoute(pathname);
        if (frame) return route.fulfill(frame);
        const file = files.get(pathname);
        return file ? route.fulfill({body: await readFile(file), contentType: pathname.endsWith('.css') ? 'text/css' : 'application/javascript'}) :
            route.fulfill({status: 404});
    });
    await page.goto(origin);
    return page;
}

test('graph message modes use distinct dash patterns without hourglass icons', {timeout: 30_000}, async t => {
    const page = await openPane(t);
    await page.evaluate(async () => {
        const {SpriteFunctionPane} = await import('/pane.js');
        const {React, ReactDOM} = globalThis as any;
        const node = {id: 'jump', kind: 'procedure', proccode: 'jump', argumentNames: [], warp: false,
            x: 0, y: 0, calls: 1, scriptCalls: 0, callees: []};
        ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(SpriteFunctionPane, {
            kind: 'functions', locale: 'ja', editable: true, view: 'graph', direction: 'TD',
            relationVisibility: {function: false, message: true}, data: {targetId: 'cat', isStage: false, functions: [node],
                scripts: [{targetId: 'cat', scriptId: 'receive', label: 'go を受け取ったとき'}], scriptRelations: [{
                    kind: 'message', label: 'go', wait: true, source: {targetId: 'cat', scriptId: 'jump', blockId: 'wait'},
                    destination: {targetId: 'cat', scriptId: 'receive', blockId: 'receive'}
                }, {kind: 'message', label: 'go', wait: false, source: {targetId: 'cat', scriptId: 'jump', blockId: 'send'},
                    destination: {targetId: 'cat', scriptId: 'receive', blockId: 'receive'}}]}}));
    });
    const lines = page.locator('.tw-sprite-functions__edges > path[data-script-relation="message"]');
    await lines.first().waitFor({state: 'attached'});
    const inspect = () => lines.evaluateAll(paths => paths.map(path => ({
        wait: path.getAttribute('data-wait'), d: path.getAttribute('d'),
        dash: getComputedStyle(path).strokeDasharray.split(/[ ,]+/).map(parseFloat)
    })));
    for (let zoom = 0; zoom < 2; zoom++) {
        const states = await inspect();
        assert.equal(states.length, 2);
        assert.notEqual(states[0].d, states[1].d);
        for (const state of states) assert.deepEqual(state.dash, state.wait === 'true' ? [7, 5] : [3.5, 2.5]);
        assert.equal(await page.locator('.tw-sprite-functions__relation-wait').count(), 0);
        const mini = await page.locator('.tw-sprite-functions__minimap-edges path').evaluateAll(paths =>
            paths.map(path => getComputedStyle(path).strokeDasharray.split(/[ ,]+/).map(parseFloat)));
        assert.deepEqual(mini, [[3.5, 2.5], [7, 5]]);
        await page.getByRole('button', {name: '拡大', exact: true}).click();
    }
});

test('dragging a graph node follows zoom, preserves navigation, and commits or cancels only diagram settings', {timeout: 30_000}, async t => {
    const page = await openPane(t);
    await page.evaluate(async () => {
        const {SpriteFunctionPane} = await import('/pane.js');
        const {React, ReactDOM} = globalThis as any;
        const node = (id: string) => ({id, kind: 'procedure', proccode: id, argumentNames: [], warp: false,
            x: 0, y: 0, calls: 1, scriptCalls: 0, callees: []});
        const endpoint = (id: string) => ({targetId: 'cat', scriptId: id, blockId: id});
        const recorded = {settings: [] as any[], opened: [] as string[], root: undefined as any};
        (globalThis as any).dragFixture = recorded;
        recorded.root = ReactDOM.createRoot(document.getElementById('root'));
        recorded.root.render(React.createElement(SpriteFunctionPane, {kind: 'functions', locale: 'ja', editable: true,
            view: 'graph', direction: 'TD', selectedId: 'worker', onSettingsChange: value => recorded.settings.push(value),
            onOpenFunction: fn => recorded.opened.push(fn.id), data: {targetId: 'cat', isStage: false,
                functions: [node('entry'), node('worker')], scriptRelations: [
                    {kind: 'function', source: endpoint('entry'), destination: endpoint('worker'), label: 'worker', wait: true},
                    {kind: 'function', source: endpoint('worker'), destination: endpoint('worker'), label: 'worker', wait: true},
                    {kind: 'message', source: endpoint('entry'), destination: endpoint('worker'), label: 'ready', wait: true}
                ]}}));
    });
    const worker = page.locator('[data-function-key="worker"]');
    const figure = page.locator('figure');
    const point = () => worker.evaluate(node => ({x: parseFloat((node.parentElement as HTMLElement).style.left),
        y: parseFloat((node.parentElement as HTMLElement).style.top)}));
    await worker.waitFor();
    await page.getByRole('button', {name: '拡大', exact: true}).click();
    const start = await point();
    const canvas = page.locator('.tw-sprite-functions__canvas');
    const transform = await canvas.evaluate(node => (node as HTMLElement).style.transform);
    const incident = page.locator('.tw-sprite-functions__edges > path[data-edge="entry>worker"]').first();
    const self = page.locator('.tw-sprite-functions__edges > path[data-edge="worker>worker"]');
    const message = page.locator('.tw-sprite-functions__edge-label[data-edge="entry>worker"]');
    const before = {edge: await incident.getAttribute('d'), self: await self.getAttribute('d'), label: await message.getAttribute('transform')};
    const box = await worker.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + box.height / 2 + 36, {steps: 5});
    await page.waitForFunction(() => document.querySelector('figure').getAttribute('data-node-dragging') === 'worker');
    let current = await point();
    assert.ok(Math.abs(current.x - start.x - 50) < .1 && Math.abs(current.y - start.y - 30) < .1);
    assert.equal(await figure.getAttribute('data-panning'), null);
    assert.equal(await canvas.evaluate(node => (node as HTMLElement).style.transform), transform, 'bounds changes do not move the viewport during a drag');
    assert.notEqual(await incident.getAttribute('d'), before.edge);
    assert.notEqual(await self.getAttribute('d'), before.self);
    assert.notEqual(await message.getAttribute('transform'), before.label);
    const mini = page.locator('[data-node-key="worker"]');
    assert.ok(Math.abs(Number(await mini.getAttribute('x')) - current.x) < .1);
    await page.mouse.up();
    await page.waitForFunction(() => (globalThis as any).dragFixture.settings.length === 1);
    assert.equal(await figure.getAttribute('data-node-dragging'), null);
    assert.equal(await canvas.evaluate(node => (node as HTMLElement).style.transform), transform, 'release does not recenter the graph');
    const recorded = await page.evaluate(() => (globalThis as any).dragFixture.settings.at(-1));
    assert.ok(Math.abs(recorded.graphPositions.cat.TD.worker.x - current.x) < .001);
    assert.ok(Math.abs(recorded.graphPositions.cat.TD.worker.y - current.y) < .001);
    assert.deepEqual(await page.evaluate(() => (globalThis as any).dragFixture.opened), [], 'the release click does not open a function');
    await worker.press('Enter');
    await page.waitForFunction(() => (globalThis as any).dragFixture.opened.length === 1);
    assert.deepEqual(await page.evaluate(() => (globalThis as any).dragFixture.opened), ['worker']);

    const next = await worker.boundingBox();
    await page.mouse.move(next.x + 20, next.y + next.height / 2);
    await page.mouse.down();
    await page.mouse.move(next.x + 56, next.y + next.height / 2 + 24, {steps: 3});
    await page.waitForFunction(() => document.querySelector('figure').hasAttribute('data-node-dragging'));
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', {pointerId: 1})));
    await page.mouse.up();
    assert.deepEqual(await point(), current, 'pointer cancel restores the committed position');
    assert.equal(await page.evaluate(() => (globalThis as any).dragFixture.settings.length), 1);
    await page.mouse.move(next.x + 96, next.y + next.height / 2 + 60);
    assert.deepEqual(await point(), current, 'cancelled gestures have no remaining move listener');
    const last = await worker.boundingBox();
    await page.mouse.move(last.x + 20, last.y + last.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + 44, last.y + last.height / 2 + 12, {steps: 3});
    await page.waitForFunction(() => document.querySelector('figure').hasAttribute('data-node-dragging'));
    await page.evaluate(() => (globalThis as any).dragFixture.root.unmount());
    await page.mouse.move(100, 100);
    await page.mouse.up();
    assert.equal(await figure.count(), 0);
    assert.equal(await page.evaluate(() => (globalThis as any).dragFixture.settings.length), 1, 'unmount removes the pending drag listeners');
});
