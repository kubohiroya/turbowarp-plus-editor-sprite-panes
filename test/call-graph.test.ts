import assert from 'node:assert/strict';
import {test} from 'node:test';
import {layoutCallGraph} from '../dist/call-graph-layout.js';
import {positionedGraph} from '../dist/call-graph-geometry.js';
import {fitView, startView, zoomAround} from '../dist/call-graph-viewport.js';

test('restored node positions expand bounds without changing the automatic layout', () => {
    const fn = (id: string, callees: string[]) => ({id, proccode: id, argumentNames: [], callees});
    for (const direction of ['LR', 'TD'] as const) {
        const layout = layoutCallGraph([fn('a', ['b']), fn('b', [])], direction);
        const snapshot = structuredClone(layout);
        const manual = positionedGraph(layout, {a: {x: -100, y: -70}}, direction, new Map());
        assert.ok(manual.left! < -100 && manual.top! < -70);
        assert.deepEqual(layout, snapshot);
        const size = {width: manual.width, height: manual.height};
        const initial = startView(size, manual);
        assert.deepEqual(fitView(initial, size, manual), initial);
    }
});

test('zoom limits preserve the point under the pointer', () => {
    const initial = {x: 20, y: -10, scale: 1};
    for (const factor of [0.01, 2, 10]) {
        const {scale, x, y} = zoomAround(initial, factor, 80, 50);
        assert.equal(scale, Math.max(0.3, Math.min(factor, 3)));
        assert.equal((80 - x) / scale, 60);
        assert.equal((50 - y) / scale, 60);
    }
});
