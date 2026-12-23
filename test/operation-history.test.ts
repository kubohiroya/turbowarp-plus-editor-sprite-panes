import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {connectOperationHistory, hasHistory, openHistory} from '../dist/operation-history.js';

test('record only the selected target, reattach on flag and never resume a discarded run', () => {
    const {window} = new JSDOM('<body/>', {pretendToBeVisual: true});
    const doc = window.document;
    const target = id => ({id, getName: () => id, blocks: {getScripts: () => []}});
    const targets = [target('a'), target('b')];
    const runtime = Object.assign(new EventEmitter(), {targets});
    const vm = Object.assign(new EventEmitter(), {runtime, editingTarget: targets[0],
        extensionManager: {isExtensionLoaded: () => true}});
    const calls = [];
    let ui, state;
    const markers = [];
    const dispose = connectOperationHistory(vm, doc, {
        createHistory: () => ({}), workspace: () => null,
        TraceSession: class {
            emit(event) { markers.push(event); }
            subscribe(scope) { calls.push(['filter', scope.targetId, scope.name]); }
            stop() { calls.push(['stop']); }
        },
        mountPlayback(host, ja, actions) {
            ui = actions;
            return {configure() {}, update(next) { state = next; }, dispose() {host.remove();}};
        }
    });
    const api = {extensions: {register: () => 42}};
    vm.emit('CREATE_UNSANDBOXED_EXTENSION_API', api);
    const observer = {getInfo: () => ({id: 'kubohiroyastructureddata'}),
        observe(t) { calls.push(['watch', t.id]); return () => calls.push(['off',t.id]); }};
    assert.equal(api.extensions.register(observer), 42);
    runtime.emit('RUNTIME_DISPOSED');
    openHistory(doc, 'a');
    assert.equal(state.available, true);
    assert.deepEqual(calls, []);
    ui.start('scores', 100);
    const marker = {name: 'scores', targetId: 'a', threadId: 'worker', blockId: 'test'};
    for (const extra of [{targetId: 'b'}, {name: 'other'}, {cloneId: 'clone'}, {}]) {
        runtime.emit('TW_ALGORITHM_COMPARE', {...marker, ...extra});
    }
    assert.deepEqual(markers, [{...marker, op: 'compare'}]);
    runtime.emit('PROJECT_STOP_ALL');
    assert.equal(runtime.listenerCount('TW_ALGORITHM_COMPARE'), 0);
    runtime.emit('PROJECT_START');
    assert.deepEqual(calls, [['filter','a','scores'],['watch','a'],['stop'],['off','a'],
        ['filter','a','scores'],['watch','a']]);
    const first = state.history;
    ui.select('b');
    assert.notEqual(state.history, first);
    assert.equal(state.active, false);
    ui.start('scores', 0);
    assert.deepEqual(calls.slice(-2), [['filter','b','scores'],['watch','b']]);
    ui.stop();
    const old = state.history;
    runtime.emit('PROJECT_START');
    assert.notEqual(state.history, old);
    assert.deepEqual(calls.at(-1), ['off','b']);
    runtime.emit('PROJECT_LOADED');
    assert.equal(doc.getElementById('tw-operation-history'), null);
    dispose();
    assert.equal(hasHistory(doc), false);
    assert.equal(vm.listenerCount('CREATE_UNSANDBOXED_EXTENSION_API'), 0);
    assert.equal(runtime.listenerCount('PROJECT_START'), 0);
    window.close();
});
