// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {SpriteAssetPane} from '../dist/sprite-asset-pane.js';

const show = (visible: boolean) => ({visible, setVisible() {}});
const render = (variables: object[], locale = 'ja') => renderToStaticMarkup(createElement(SpriteAssetPane as any, {
    kind: 'variables', locale, editable: true, variables, onWrite() {}
}));

test('the variable list has a checkbox for the variable panel beside the one for the stage', () => {
    const html = render([{id: 'a', name: '得点', value: 1, monitor: show(false), panel: show(true)}]);
    assert.match(html, /title="「変数一覧」に表示"[^]*aria-label="表示"[^]*title="実行画面（ステージ）に表示"[^]*aria-label="実行画面"/);
    const box = html.match(/<input[^>]*data-variable-panel[^>]*>/)![0];
    assert.match(box, /aria-label="「得点」を「変数一覧」に表示"/);
    assert.match(box, /checked/);
    assert.match(render([{id: 'a', name: 'score', value: 1, panel: show(false)}], 'en'), /Show score in the variable list/);
});

test('without a variable panel in the host the column is absent', () => {
    assert.doesNotMatch(render([{id: 'a', name: '得点', value: 1, monitor: show(false)}]), /data-variable-panel|変数パネル/);
});
