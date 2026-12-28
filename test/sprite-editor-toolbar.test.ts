import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {EventEmitter} from 'node:events';
import {connectOperationHistory, hasHistory} from '../dist/operation-history.js';
import {JSDOM} from 'jsdom';
import React, {act} from 'react';
import {SpriteEditorToolbar, spriteEditorSections, createSpriteEditorSectionIcon} from '../dist/sprite-editor-toolbar.js';

(globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true;
const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
const {window} = dom;
Object.assign(globalThis, {
    window, document: window.document, Node: window.Node, HTMLElement: window.HTMLElement,
    Event: window.Event, MouseEvent: window.MouseEvent
});
const {createRoot} = await import('react-dom/client');

function render(t: TestContext, props: object) {
    const container = window.document.createElement('div');
    window.document.querySelector('main').append(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(SpriteEditorToolbar, {viewId: 'view', locale: 'ja', section: 'code',
        onSectionChange() {}, ...props})));
    t.after(() => {
        act(() => root.unmount());
        container.remove();
    });
    return container;
}

test('the sections read scripts, then media, then data, with a line before each group', t => {
    const container = render(t, {propertiesInVariables: true});
    const buttons = [...container.querySelectorAll('[role="tab"]')];
    assert.deepEqual(buttons.map(button => button.getAttribute('aria-label')),
        ['自由配置', 'ハット・関数一覧', '呼び出し関係', 'コスチューム画像', '音', 'プロパティ', 'メッセージ']);
    assert.deepEqual(buttons.filter(button => button.hasAttribute('data-group-start')).map(button => button.getAttribute('aria-label')),
        ['コスチューム画像', 'プロパティ']);
});

test('the panel of properties, variables and constants has one name for sprites and the stage', t => {
    for (const isStage of [false, true]) for (const [locale, name] of [['ja', 'プロパティ'], ['en', 'Properties']]) {
        const container = render(t, {propertiesInVariables: true, section: 'variables', isStage, locale});
        assert.equal(container.querySelector('[role="tab"][data-section="variables"]').getAttribute('aria-label'), name);
        assert.ok([...container.querySelectorAll('h2, [class*="heading"]')].some(node => node.textContent === name));
    }
});

test('the section rail has no standalone inspector launcher when observation is available', t => {
    const runtime = Object.assign(new EventEmitter(), {targets: []});
    const vm = Object.assign(new EventEmitter(), {runtime});
    const dispose = connectOperationHistory(vm, document, {createHistory: () => ({})});
    t.after(dispose);
    assert.ok(hasHistory(document));
    const container = render(t, {propertiesInVariables: true, section: 'variables'});
    assert.ok(container.querySelector('[role="tab"][data-section="variables"]'));
    assert.equal(container.querySelector('.tw-data-inspector'), null);
});

test('saved layouts keep their section numbers, with the call graph added at the end', () => {
    assert.deepEqual(spriteEditorSections, ['code', 'costumes', 'sounds', 'variables', 'messages', 'functions', 'calls']);
});

test('stage and sprite image sections use distinct icons, shared with the native menu API', t => {
    const stage = render(t, {isStage: true});
    const sprite = render(t, {isStage: false});
    const stageIcon = stage.querySelector('[aria-label="背景画像"] svg');
    const spriteIcon = sprite.querySelector('[aria-label="コスチューム画像"] svg');
    assert.notEqual(stageIcon.innerHTML, spriteIcon.innerHTML);
    assert.equal(createSpriteEditorSectionIcon(document, 'costumes', true).innerHTML, stageIcon.innerHTML);
    assert.equal(createSpriteEditorSectionIcon(document, 'costumes').innerHTML, spriteIcon.innerHTML);
});

test('a host without the own panes shows only the groups it has', t => {
    const container = render(t, {availableSections: ['code', 'costumes', 'sounds'], locale: 'en'});
    const buttons = [...container.querySelectorAll('[role="tab"]')];
    assert.deepEqual(buttons.map(button => button.getAttribute('aria-label')), ['Free layout', 'Costumes', 'Sounds']);
    assert.deepEqual(buttons.filter(button => button.hasAttribute('data-group-start')).map(button => button.getAttribute('aria-label')),
        ['Costumes']);
});

test('section controls occupy a separate rail slot without entering tab navigation', t => {
    const changes: string[] = [];
    const container = render(t, {section: 'calls', onSectionChange: value => changes.push(value),
        sectionControls: React.createElement('button', {type: 'button'}, 'LR|TD')});
    const list = container.querySelector('[role="tablist"]');
    const slot = container.querySelector('.tw-plus-sprite-toolbar-section-controls');
    assert.ok(slot);
    assert.equal(slot.parentElement, list.parentElement);
    assert.equal(list.nextElementSibling, slot);
    assert.equal(list.contains(slot), false);
    assert.equal(list.querySelectorAll('button').length, spriteEditorSections.length);
    assert.equal(list.querySelectorAll('button:not([role="tab"])').length, 0);
    assert.equal(slot.querySelector('button').hasAttribute('role'), false);
    const selected = list.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    act(() => selected.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'End', bubbles: true})));
    assert.deepEqual(changes, ['messages']);
    act(() => slot.querySelector<HTMLButtonElement>('button').click());
    assert.deepEqual(changes, ['messages'], 'a section control does not select a tab');
});
