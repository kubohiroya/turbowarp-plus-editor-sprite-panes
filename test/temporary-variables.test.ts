import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {EventEmitter} from 'node:events';
import {JSDOM} from 'jsdom';
import React, {act} from 'react';
import {readTemporaryVariables, watchTemporaryVariables} from '../dist/temporary-variables.js';
import {SpriteAssetPane} from '../dist/sprite-asset-pane.js';
import {SpriteCloneInspector, SpriteClonePagination, SpriteCloneVariables} from '../dist/sprite-clone-inspector.js';

(globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
const {window} = dom;
Object.assign(globalThis, {
    window, document: window.document, Node: window.Node, HTMLElement: window.HTMLElement,
    Event: window.Event, MouseEvent: window.MouseEvent, FormData: window.FormData
});
const {createRoot} = await import('react-dom/client');

type Blocks = Record<string, object>;
let nextId = 0;
/** A temporary variable block whose VAR input holds fixed text, or a reporter when name is null. */
function block(blocks: Blocks, opcode: string, name: string | null, parent?: string) {
    const id = 'b' + ++nextId;
    const shadow = 's' + nextId;
    blocks[shadow] = {opcode: 'text', fields: {TEXT: {value: name ?? 'ignored'}}};
    let input: string = shadow;
    if (name === null) {
        input = 'r' + nextId;
        blocks[input] = {opcode: 'operator_join', inputs: {}};
    }
    // A block given no parent sits in a script under a green flag hat.
    if (parent === undefined) {
        blocks.flag ??= {opcode: 'event_whenflagclicked', parent: null, inputs: {}, fields: {}};
        parent = 'flag';
    }
    blocks[id] = {opcode: 'lmsTempVars2_' + opcode, parent, inputs: {VAR: {block: input, shadow}}};
    return id;
}

/** The script of the green flag hat that blocks without a parent sit under. */
const flag = {id: 'flag', opcode: 'event_whenflagclicked', text: []};

/** A custom block definition, with a block under it so a temporary variable block can sit deeper. */
function definition(blocks: Blocks, id: string, proccode: string, argumentnames: string[]) {
    blocks[id] = {opcode: 'procedures_definition', parent: null, inputs: {custom_block: {block: id + '-prototype', shadow: id + '-prototype'}}};
    blocks[id + '-prototype'] = {opcode: 'procedures_prototype', parent: id,
        mutation: {proccode, argumentnames: JSON.stringify(argumentnames)}};
    blocks[id + '-body'] = {opcode: 'control_repeat', parent: id};
    return id + '-body';
}

function project({paused = false, loaded = true} = {}) {
    const events = new EventEmitter();
    const sprite: {clones: object[]} = {clones: []};
    const stage = {id: 'stage', isStage: true, isOriginal: true, blocks: {_blocks: {} as Blocks}, getName: () => 'Stage'};
    const cat = {id: 'cat', isStage: false, isOriginal: true, sprite, blocks: {_blocks: {} as Blocks}, getName: () => 'Cat'};
    const clone = {...cat, id: 'cat-clone', isOriginal: false};
    sprite.clones.push(cat, clone);
    const runtime = {
        targets: [stage, cat, clone],
        threads: [] as {target: object; variables?: Record<string, unknown>}[],
        getTargetById: (id: string) => runtime.targets.find(target => target.id === id),
        ioDevices: {clock: {_paused: paused}},
        ...loaded && {ext_lmsTempVars2: {runtimeVariables: {} as Record<string, unknown>}},
        on: (event: string, listener: () => void) => events.on(event, listener),
        removeListener: (event: string, listener: () => void) => events.removeListener(event, listener),
        emit: (event: string) => events.emit(event)
    };
    return {runtime, stage, cat, clone};
}

test('a sprite lists the thread variables its code names with fixed text, with their uses', () => {
    const {runtime, cat, stage} = project();
    block(cat.blocks._blocks, 'setThreadVariable', 'i');
    block(cat.blocks._blocks, 'changeThreadVariable', 'i');
    block(cat.blocks._blocks, 'getThreadVariable', 'i');
    block(cat.blocks._blocks, 'forEachThreadVariable', 'n');
    block(cat.blocks._blocks, 'getThreadVariable', null);
    block(cat.blocks._blocks, 'setRuntimeVariable', 'score');
    block(stage.blocks._blocks, 'setThreadVariable', 'onStage');

    assert.deepEqual(readTemporaryVariables(runtime, 'cat'), {
        paused: false,
        thread: [
            {name: 'i', fixed: true, read: 1, write: 2, functions: [{targetId: 'cat', script: flag}]},
            {name: 'n', fixed: true, read: 0, write: 1, functions: [{targetId: 'cat', script: flag}]}
        ]
    });
});

test('a thread variable names the functions whose code sets it', () => {
    const {runtime, cat} = project();
    const blocks = cat.blocks._blocks;
    const jump = definition(blocks, 'jump', 'jump %s times %b', ['height', 'fast']);
    const walk = definition(blocks, 'walk', 'walk', []);
    block(blocks, 'setThreadVariable', 'i', jump);
    block(blocks, 'changeThreadVariable', 'i', jump);
    block(blocks, 'forEachThreadVariable', 'i', walk);
    block(blocks, 'setThreadVariable', 'i');
    block(blocks, 'getThreadVariable', 'only read', walk);

    assert.deepEqual(readTemporaryVariables(runtime, 'cat').thread, [
        {name: 'i', fixed: true, read: 0, write: 4, functions: [
            {id: 'jump', label: 'jump (height) times <fast>', targetId: 'cat'}, {id: 'walk', label: 'walk', targetId: 'cat'},
            {targetId: 'cat', script: flag}
        ]},
        {name: 'only read', fixed: true, read: 1, write: 0, functions: []}
    ]);
});

test('a use outside any function names its script by the hat, with the values that tell the hat apart', () => {
    const {runtime, cat} = project();
    const blocks = cat.blocks._blocks;
    blocks.receive = {opcode: 'event_whenbroadcastreceived', parent: null, inputs: {},
        fields: {BROADCAST_OPTION: {name: 'BROADCAST_OPTION', id: 'message-go', value: 'go'}}};
    blocks.key = {opcode: 'event_whenkeypressed', parent: null, inputs: {}, fields: {KEY_OPTION: {value: 'space'}}};
    blocks.louder = {opcode: 'event_whengreaterthan', parent: null,
        inputs: {VALUE: {block: 'louder-value', shadow: 'louder-value'}}, fields: {WHENGREATERTHANMENU: {value: 'LOUDNESS'}}};
    blocks['louder-value'] = {opcode: 'math_number', parent: 'louder', inputs: {}, fields: {NUM: {value: '10'}}};
    blocks.wait = {opcode: 'control_wait', parent: 'receive', inputs: {}, fields: {}};
    block(blocks, 'setThreadVariable', 'i', 'wait');
    block(blocks, 'changeThreadVariable', 'i', 'receive');
    block(blocks, 'setThreadVariable', 'i', 'key');
    block(blocks, 'setThreadVariable', 'i', 'louder');
    block(blocks, 'setThreadVariable', 'i', 'clone');
    blocks.clone = {opcode: 'control_start_as_clone', parent: null, inputs: {}, fields: {}};

    assert.deepEqual(readTemporaryVariables(runtime, 'cat').thread[0].functions, [
        {targetId: 'cat', script: {id: 'receive', opcode: 'event_whenbroadcastreceived', text: ['go']}},
        {targetId: 'cat', script: {id: 'key', opcode: 'event_whenkeypressed', text: ['space']}},
        {targetId: 'cat', script: {id: 'louder', opcode: 'event_whengreaterthan', text: ['10', 'LOUDNESS']}},
        {targetId: 'cat', script: {id: 'clone', opcode: 'control_start_as_clone', text: []}}
    ]);
});

test('the stage also lists the runtime variables named anywhere in the project', () => {
    const {runtime, cat, stage} = project();
    block(cat.blocks._blocks, 'setRuntimeVariable', 'score');
    block(stage.blocks._blocks, 'runtimeVariableExists', 'score');
    block(stage.blocks._blocks, 'deleteRuntimeVariable', 'level');
    block(stage.blocks._blocks, 'setThreadVariable', 'tmp');

    const result = readTemporaryVariables(runtime, 'stage');
    assert.deepEqual(result.thread, [{name: 'tmp', fixed: true, read: 0, write: 1, functions: [{targetId: 'stage', script: flag}]}]);
    const stageScript = {targetId: 'stage', targetName: 'Stage', stage: true, script: flag};
    assert.deepEqual(result.runtime, [
        {name: 'score', fixed: true, read: 1, write: 1,
            functions: [{targetId: 'cat', targetName: 'Cat', script: flag}], readers: [stageScript], writers: []},
        {name: 'level', fixed: true, read: 0, write: 1, functions: [], readers: [], writers: [stageScript]}
    ]);
});

test('a runtime variable names the functions that define, read and rewrite it, in every sprite', () => {
    const {runtime, cat, clone, stage} = project();
    const catBlocks = cat.blocks._blocks;
    const reset = definition(catBlocks, 'reset', 'reset score', []);
    const add = definition(catBlocks, 'add', 'add %s', ['points']);
    const show = definition(stage.blocks._blocks, 'show', 'show score', []);
    block(catBlocks, 'setRuntimeVariable', 'score', reset);
    block(catBlocks, 'changeRuntimeVariable', 'score', add);
    block(catBlocks, 'getRuntimeVariable', 'score', add);
    block(catBlocks, 'deleteRuntimeVariable', 'score', reset);
    block(stage.blocks._blocks, 'getRuntimeVariable', 'score', show);
    block(stage.blocks._blocks, 'runtimeVariableExists', 'score');
    // A clone shares the blocks of its sprite, so its functions are not listed twice.
    assert.equal(clone.blocks, cat.blocks);

    const at = (targetId: string, targetName: string, fn: object = {}) =>
        ({...fn, targetId, targetName, ...targetId === 'stage' && {stage: true}});
    assert.deepEqual(readTemporaryVariables(runtime, 'stage').runtime, [{
        name: 'score', fixed: true, read: 3, write: 3,
        functions: [at('cat', 'Cat', {id: 'reset', label: 'reset score'})],
        readers: [at('stage', 'Stage', {id: 'show', label: 'show score'}), at('stage', 'Stage', {script: flag}),
            at('cat', 'Cat', {id: 'add', label: 'add (points)'})],
        writers: [at('cat', 'Cat', {id: 'add', label: 'add (points)'}), at('cat', 'Cat', {id: 'reset', label: 'reset score'})]
    }]);
});

test('a project without the extension has no temporary variables to list', () => {
    const {runtime} = project({loaded: false});
    assert.equal(readTemporaryVariables(runtime, 'cat'), undefined);
    assert.equal(readTemporaryVariables(runtime, 'missing'), undefined);
});

test('while paused, the values of the sprite and its clones are read, including names built at run time', () => {
    const {runtime, cat, clone, stage} = project({paused: true});
    block(cat.blocks._blocks, 'setThreadVariable', 'i');
    block(cat.blocks._blocks, 'setThreadVariable', 'unused');
    runtime.threads.push(
        {target: stage, variables: {i: 'stage value'}},
        {target: cat, variables: {i: 3}},
        {target: clone, variables: {i: 'a', item_2: true}},
        {target: cat}
    );
    runtime.ext_lmsTempVars2.runtimeVariables = {score: 10};

    assert.deepEqual(readTemporaryVariables(runtime, 'cat'), {
        paused: true,
        thread: [
            {name: 'i', fixed: true, read: 0, write: 1, functions: [{targetId: 'cat', script: flag}], values: [
                {owner: {targetName: 'Cat', thread: 2}, value: '3'},
                {owner: {targetName: 'Cat', clone: 1, thread: 3}, value: 'a'}
            ]},
            {name: 'unused', fixed: true, read: 0, write: 1, functions: [{targetId: 'cat', script: flag}], values: []},
            {name: 'item_2', fixed: false, read: 0, write: 0, functions: [], values: [
                {owner: {targetName: 'Cat', clone: 1, thread: 3}, value: 'true'}
            ]}
        ]
    });
    assert.deepEqual(readTemporaryVariables(runtime, 'stage').runtime,
        [{name: 'score', fixed: false, read: 0, write: 0, functions: [], readers: [], writers: [], values: [{value: '10'}]}]);
});

test('the watcher reports pauses, resumes, and values changed by single steps', (t: TestContext) => {
    t.mock.timers.enable({apis: ['setInterval']});
    const {runtime, cat} = project();
    let calls = 0;
    const stop = watchTemporaryVariables(runtime, () => calls++, 100);

    runtime.ioDevices.clock._paused = true;
    runtime.emit('RUNTIME_PAUSED');
    assert.equal(calls, 1);
    t.mock.timers.tick(100);
    assert.equal(calls, 1, 'nothing changed during the pause');
    runtime.threads.push({target: cat, variables: {i: 1}});
    t.mock.timers.tick(100);
    assert.equal(calls, 2, 'a single step changed a value');

    runtime.ioDevices.clock._paused = false;
    runtime.emit('RUNTIME_UNPAUSED');
    assert.equal(calls, 3);
    t.mock.timers.tick(500);
    assert.equal(calls, 3, 'no polling after the pause');

    stop();
    runtime.emit('RUNTIME_PAUSED');
    assert.equal(calls, 3);
});

function render(t: TestContext, element: React.ReactElement) {
    const container = window.document.createElement('div');
    window.document.querySelector('main').append(container);
    const root = createRoot(container);
    act(() => root.render(element));
    t.after(() => {
        act(() => root.unmount());
        container.remove();
    });
    return container;
}

const text = (nodes: Iterable<Element>) => [...nodes].map(node => node.textContent.trim());
const rows = (section: Element) => [...section.querySelectorAll('tbody tr')].map(row => text(row.querySelectorAll('th, td')));

test('the pane lists thread and runtime variables after the global variables', t => {
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, global: {canAddCloudVariable: true},
        variables: [{id: 'v', name: 'score', value: 0}], onWrite() {},
        temporaryVariables: {
            paused: false,
            thread: [{name: 'i', fixed: true, read: 1, write: 2,
                functions: [{id: 'jump', label: 'jump (height)'}, {}]}],
            runtime: []
        }
    }));
    const sections = [...container.querySelectorAll('section[data-temporary-scope]')];
    assert.deepEqual(sections.map(node => node.getAttribute('aria-label')), ['スレッド変数', 'ランタイム変数']);
    assert.deepEqual(text(sections[0].querySelectorAll('thead th')), ['名前', '定義した関数']);
    assert.deepEqual(rows(sections[0]), [['i', 'jump (height)関数の外']]);
    // The defining column of thread variables has no count badge.
    assert.equal(sections[0].querySelector('.tw-sprite-variables__temporary-count'), null);
    assert.deepEqual([...sections[0].querySelectorAll('[data-function-id]')].map(node => node.getAttribute('data-function-id')),
        ['jump']);
    assert.match(sections[0].textContent, /一時停止すると/);
    assert.match(sections[1].textContent, /固定テキストで書いたものはありません/);
    // The temporary sections come after the table of the ordinary variables.
    const tables = [...container.querySelectorAll('table')];
    assert.equal(tables[0].closest('section[data-temporary-scope]'), null);
});

test('while paused, the pane shows each value with the thread that holds it', t => {
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, variables: [], onWrite() {},
        temporaryVariables: {
            paused: true,
            thread: [
                {name: 'tmp', fixed: false, read: 0, write: 0, values: [{owner: {targetName: 'Cat', thread: 2}, value: 'x'}]},
                {name: 'i', fixed: true, read: 1, write: 1, values: [
                    {owner: {targetName: 'Cat', thread: 1}, value: '3'},
                    {owner: {targetName: 'Cat', clone: 2, thread: 4}, value: '5'}
                ]},
                {name: 'j', fixed: true, read: 0, write: 1, values: []}
            ]
        }
    }));
    const section = container.querySelector('section[data-temporary-scope="thread"]');
    assert.equal(container.querySelector('section[data-temporary-scope="runtime"]'), null);
    assert.deepEqual(text(section.querySelectorAll('thead th')), ['名前', '定義した関数', '値']);
    assert.deepEqual(rows(section), [
        ['i', '', 'Cat・スレッド 13Cat（クローン 2）・スレッド 45'],
        ['j', '', '未定義'],
        ['tmp実行時の名前', '', 'Cat・スレッド 2x']
    ]);
});

test('the runtime variables show the functions that define, read and rewrite them', t => {
    const cat = (fn: object = {}) => ({...fn, targetId: 'cat', targetName: 'Cat'});
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, variables: [], onWrite() {},
        temporaryVariables: {
            paused: false, thread: [],
            runtime: [{name: 'score', fixed: true, read: 1, write: 2,
                functions: [cat({id: 'reset', label: 'reset score'})],
                readers: [{targetId: 'stage', targetName: 'Stage', stage: true}],
                writers: [cat({id: 'add', label: 'add (points)'}), cat()]}]
        }
    }));
    const section = container.querySelector('section[data-temporary-scope="runtime"]');
    assert.deepEqual(text(section.querySelectorAll('thead th')),
        ['名前', '定義した関数', '参照している関数', '書き換えている関数']);
    // The reading and rewriting columns lead with how many functions they name; uses outside any
    // function are not counted.
    assert.deepEqual(rows(section), [['score', 'Catreset score', '0ステージ関数の外', '1Catadd (points)Cat関数の外']]);
    const badges = [...section.querySelectorAll('.tw-sprite-variables__temporary-count')];
    assert.deepEqual(badges.map(badge => [badge.closest('td').getAttribute('data-column'), badge.getAttribute('aria-label')]),
        [['readers', '関数 0 個'], ['writers', '関数 1 個']]);
    const cells = (column: string) => [...section.querySelectorAll(`[data-column="${column}"] li`)]
        .map(item => [item.getAttribute('data-target-id'), item.getAttribute('data-function-id')]);
    assert.deepEqual(cells('writers'), [['cat', 'add'], ['cat', null]]);
});

test('a clone’s variable pane keeps the temporary variables of its sprite', t => {
    const listeners = new Map<string, Set<() => void>>();
    const base = {
        isStage: false, x: 0, y: 0, size: 100, direction: 90, visible: true, rotationStyle: 'all around',
        variables: {}, getName: () => 'Cat'
    };
    const sprite = {clones: [] as {id: string}[]};
    const original = {...base, id: 'cat', isOriginal: true, sprite};
    const clone = {...base, id: 'clone', isOriginal: false, sprite};
    sprite.clones.push(original, clone);
    const vm = {
        runtime: {
            getTargetById: (id: string) => sprite.clones.find(target => target.id === id),
            on(event: string, listener: () => void) {
                listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
            },
            removeListener: (event: string, listener: () => void) => listeners.get(event)?.delete(listener),
            requestRedraw() {}
        },
        setVariableValue: () => true
    };
    const pane = React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'en', editable: true, variables: [], onWrite() {},
        temporaryVariables: {paused: false, thread: [{name: 'i', fixed: true, read: 0, write: 1,
            functions: [{id: 'jump', label: 'jump', targetId: 'cat'}]}]},
        onOpenFunction: (targetId: string, blockId: string) => opened.push([targetId, blockId])
    });
    const opened: string[][] = [];
    const view = {viewId: 'view', targetId: 'cat', locale: 'en'};
    const container = render(t, React.createElement(SpriteCloneInspector, {vm},
        React.createElement(SpriteClonePagination, view),
        React.createElement(SpriteCloneVariables, {...view, editable: true}, pane)));
    act(() => (container.querySelector('button[aria-label="Clone 1"]') as HTMLElement).click());
    assert.match(container.textContent, /Editing clone 1/);
    assert.deepEqual(rows(container.querySelector('section[data-temporary-scope="thread"]')), [['i', 'jump']]);
    act(() => container.querySelector<HTMLButtonElement>('.tw-sprite-variables__temporary-open').click());
    assert.deepEqual(opened, [['cat', 'jump']], 'the clone opens the function of its original sprite');
});

test('each column header sorts the whole table, ascending and then descending', t => {
    const at = (label?: string) => ({targetId: 'cat', targetName: 'Cat', ...label && {id: label, label}});
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'en', editable: true, variables: [], onWrite() {},
        temporaryVariables: {
            paused: true, thread: [],
            runtime: [
                {name: 'b', fixed: true, read: 5, write: 1, functions: [at('reset')],
                    readers: [at('show'), at('hud'), at()], writers: [], values: [{value: '10'}]},
                {name: 'a', fixed: true, read: 1, write: 3, functions: [at()],
                    readers: [at('show')], writers: [at('add')], values: [{value: '2'}]},
                {name: 'c', fixed: false, read: 0, write: 0, functions: [], readers: [], writers: [],
                    values: [{value: 'x'}]}
            ]
        }
    }));
    const section = container.querySelector('section[data-temporary-scope="runtime"]');
    const names = () => [...section.querySelectorAll('tbody tr')].map(row => row.getAttribute('data-temporary-name'));
    const press = (label: string) => act(() => [...section.querySelectorAll<HTMLButtonElement>('thead button')]
        .find(button => button.textContent === label).click());
    const sortState = () => [...section.querySelectorAll('thead th[aria-sort]')]
        .map(th => [th.textContent, th.getAttribute('aria-sort')]);

    // Before any choice, names written in the code come first.
    assert.deepEqual(names(), ['a', 'b', 'c']);
    assert.deepEqual(text(section.querySelectorAll('thead th')), ['Name', 'Defined in', 'Read in', 'Changed in', 'Value']);
    press('Read in');
    assert.deepEqual(names(), ['c', 'a', 'b'], 'by how many functions read it');
    assert.deepEqual(sortState(), [['Read in', 'ascending']]);
    press('Read in');
    assert.deepEqual(names(), ['b', 'a', 'c']);
    assert.deepEqual(sortState(), [['Read in', 'descending']]);
    press('Changed in');
    press('Changed in');
    assert.deepEqual(names(), ['a', 'b', 'c'], 'one rewriting function, then none');
    press('Value');
    assert.deepEqual(names(), ['a', 'b', 'c'], 'numbers in their numeric order');
    press('Name');
    press('Name');
    assert.deepEqual(names(), ['c', 'b', 'a']);
    press('Defined in');
    assert.deepEqual(names(), ['c', 'a', 'b'], 'no function, then Cat outside functions, then Cat reset');
});

test('pressing a function name opens it in the code, only while the pane is editable', t => {
    const opened: string[][] = [];
    const props = (editable: boolean) => ({
        kind: 'variables', locale: 'ja', editable, variables: [], onWrite() {},
        onOpenFunction: (targetId: string, blockId: string) => opened.push([targetId, blockId]),
        temporaryVariables: {
            paused: false,
            thread: [{name: 'i', fixed: true, read: 0, write: 1,
                functions: [{id: 'jump', label: 'jump (height)', targetId: 'cat'}, {targetId: 'cat'}]}],
            runtime: [{name: 'score', fixed: true, read: 1, write: 1, functions: [],
                readers: [{id: 'show', label: 'show score', targetId: 'stage', targetName: 'Stage', stage: true}],
                writers: []}]
        }
    });
    const container = render(t, React.createElement(SpriteAssetPane, props(true)));
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.tw-sprite-variables__temporary-open')];
    // Uses outside any function have nothing to open.
    assert.deepEqual(buttons.map(button => [button.textContent, button.title]),
        [['jump (height)', '「jump (height)」をコードで開く'], ['show score', '「show score」をコードで開く']]);
    act(() => buttons[0].click());
    act(() => buttons[1].click());
    assert.deepEqual(opened, [['cat', 'jump'], ['stage', 'show']]);

    const readOnly = render(t, React.createElement(SpriteAssetPane, props(false)));
    assert.equal(readOnly.querySelector('.tw-sprite-variables__temporary-open'), null);
    assert.deepEqual(text(readOnly.querySelectorAll('[data-column] code')), ['jump (height)', 'show score']);
});

test('the add button closes the global variables, before the temporary variables', t => {
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, global: {canAddCloudVariable: true},
        variables: [{id: 'v', name: 'score', value: 0}], onWrite() {}, onEdit() {},
        temporaryVariables: {paused: false, thread: [], runtime: []}
    }));
    const scroll = container.querySelector('.tw-sprite-variables__scroll');
    const order = [...scroll.children].map(node => node.matches('table') ? 'table' :
        node.matches('.tw-sprite-variables__add') ? node.textContent :
        node.getAttribute('data-temporary-scope') ?? node.className);
    assert.deepEqual(order, ['tw-sprite-variables__intro', 'table', '新しいグローバル変数を追加', 'thread', 'runtime']);
    assert.equal(container.querySelectorAll('.tw-sprite-variables__add').length, 1);
});

test('a script outside any function shows its hat as drawn, with the values that tell it apart', t => {
    const opened: string[][] = [];
    const drawn: string[] = [];
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, variables: [], onWrite() {},
        onOpenFunction: (targetId: string, blockId: string) => opened.push([targetId, blockId]),
        getBlockImage: (targetId: string, blockId: string) => {
            drawn.push(targetId + '/' + blockId);
            const svg = window.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.dataset.drawn = blockId;
            return svg;
        },
        temporaryVariables: {
            paused: false,
            thread: [{name: 'i', fixed: true, read: 0, write: 1, functions: [
                {targetId: 'cat', script: {id: 'receive', opcode: 'event_whenbroadcastreceived', text: ['go']}},
                {targetId: 'cat', script: {id: 'flag', opcode: 'event_whenflagclicked', text: []}}
            ]}]
        }
    }));
    const hats = [...container.querySelectorAll('[data-script-id] .tw-block-image')];
    assert.deepEqual(hats.map(node => [node.querySelector('svg').dataset.drawn, node.getAttribute('aria-label')]),
        [['receive', '「go」を受け取ったとき'], ['flag', '緑の旗が押されたとき']]);
    assert.deepEqual(text(container.querySelectorAll('.tw-sprite-variables__temporary-hat-text')), ['go']);
    assert.ok(drawn.includes('cat/receive') && drawn.includes('cat/flag'));
    act(() => container.querySelector<HTMLButtonElement>('[data-script-id="receive"] button').click());
    assert.deepEqual(opened, [['cat', 'receive']]);
});

test('without a renderer, a hat is named in words', t => {
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: false, variables: [], onWrite() {},
        temporaryVariables: {paused: false, thread: [{name: 'i', fixed: true, read: 0, write: 1, functions: [
            {targetId: 'cat', script: {id: 'key', opcode: 'event_whenkeypressed', text: ['space']}}]}]}
    }));
    assert.deepEqual(rows(container.querySelector('section[data-temporary-scope="thread"]')),
        [['i', 'キーが押されたときspace']]);
});

test('extensions list their own variables on the stage, with values only while paused', t => {
    const {runtime, cat} = project({loaded: false});
    let calls = 0;
    const story = {story: {score: 3, name: '浦島', flags: {open: true}}};
    Object.assign(runtime, {
        ext_kamishibai: {getInspectorVariables: () => (calls++, {title: '台本の変数', description: '物語変数です。', variables: story.story})},
        ext_broken: {getInspectorVariables() {throw new Error('no');}},
        ext_silent: {getInspectorVariables: () => null},
        ext_other: {}
    });
    assert.equal(readTemporaryVariables(runtime, 'cat'), undefined, 'sprites do not list them');
    assert.deepEqual(readTemporaryVariables(runtime, 'stage'), {
        paused: false, extensions: [{id: 'kamishibai', title: '台本の変数', description: '物語変数です。'}]
    });
    runtime.ioDevices.clock._paused = true;
    assert.deepEqual(readTemporaryVariables(runtime, 'stage').extensions, [{
        id: 'kamishibai', title: '台本の変数', description: '物語変数です。',
        values: [{name: 'score', value: '3'}, {name: 'name', value: '浦島'}, {name: 'flags', value: '{"open":true}'}]
    }]);
    assert.ok(calls >= 2);

    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, variables: [], onWrite() {},
        temporaryVariables: readTemporaryVariables(runtime, 'stage')
    }));
    assert.equal(container.querySelector('section[data-temporary-scope]'), null,
        'without the Temporary Variables extension, its tables stay hidden');
    const section = container.querySelector('section[data-extension-variables="kamishibai"]');
    assert.equal(section.querySelector('h3').textContent, '台本の変数');
    assert.deepEqual(rows(section), [['flags', '{"open":true}'], ['name', '浦島'], ['score', '3']]);
});

test('a change in an extension variable during a pause is reported', async () => {
    const {runtime} = project({paused: true});
    const values: Record<string, unknown> = {score: 1};
    Object.assign(runtime, {ext_kamishibai: {getInspectorVariables: () => ({title: 'Story', variables: values})}});
    let calls = 0;
    const stop = watchTemporaryVariables(runtime, () => calls++, 5);
    assert.equal(calls, 1);
    values.score = 2;
    await new Promise(resolve => setTimeout(resolve, 30));
    stop();
    assert.equal(calls, 2);
});

test('constants are listed with the variables: those of the code on a sprite, and all of them on the stage', t => {
    const {runtime} = project({loaded: false});
    Object.assign(runtime, {
        ext_values: {getInspectorConstants: () => [
            {name: 'limit', value: '5', targetId: 'cat', blockId: 'define-limit', read: 2},
            {name: 'broken', targetId: 'stage', blockId: 'define-broken', read: 0}
        ]},
        ext_failing: {getInspectorConstants() {throw new Error('no');}}
    });
    const limit = {name: 'limit', value: '5', targetId: 'cat', blockId: 'define-limit', read: 2};
    assert.deepEqual(readTemporaryVariables(runtime, 'cat'), {paused: false, constants: [limit]});
    const targetName = runtime.getTargetById('cat').getName();
    const stage = readTemporaryVariables(runtime, 'stage');
    assert.deepEqual(stage, {paused: false, constants: [{...limit, targetName},
        {name: 'broken', targetId: 'stage', blockId: 'define-broken', read: 0}]});

    const opened: string[][] = [];
    const container = render(t, React.createElement(SpriteAssetPane, {
        kind: 'variables', locale: 'ja', editable: true, global: {canAddCloudVariable: true}, onWrite() {}, onEdit() {},
        variables: [{id: 'v', name: 'score', value: 0}, {id: 'a', name: 'angle', value: 90}],
        onOpenFunction: (targetId: string, blockId: string) => opened.push([targetId, blockId]),
        temporaryVariables: stage
    }));
    assert.equal(container.querySelectorAll('table').length, 1);
    assert.equal(container.querySelector('[data-temporary-scope]'), null);
    const cells = (name: string) => text(container.querySelector(`[data-constant-name="${name}"]`).children);
    assert.deepEqual(cells('limit'), ['定数', 'limit' + targetName, '5', '2', '', '定義を開く']);
    assert.deepEqual(cells('broken'), ['定数', 'broken', '値なし', '0', '', '定義を開く']);
    act(() => container.querySelector<HTMLButtonElement>('[data-constant-name="limit"] button').click());
    assert.deepEqual(opened, [['cat', 'define-limit']]);

    // Sorting mixes constants with variables.
    const sort = [...container.querySelectorAll<HTMLButtonElement>('thead button')].find(button => button.textContent === '名前');
    act(() => sort.click());
    assert.deepEqual([...container.querySelectorAll('tbody th')].map(cell => cell.firstChild.textContent), ['angle', 'broken', 'limit', 'score']);
});
