import {observationCandidates} from './operation-history.ts';
import {HistoryButton} from './history-button.tsx';
import React from 'react';
import {PenIcon} from './pen-icon.tsx';
import {observeTileNameTitles} from './native-tile-title.ts';
import {SpritePropertiesPanel, type SpritePropertiesPanelProps} from './sprite-properties.tsx';
import {PaneDialog, PaneDialogActions, useDialogIds} from './pane-dialog.tsx';
import type {DefinedConstant, ExtensionVariableGroup, TemporaryVariable, TemporaryVariableFunction, TemporaryVariableOwner, TemporaryVariables} from './temporary-variables.ts';
import {BlockImage, hatName, type GetBlockImage} from './block-image.tsx';
import {cloudVariablePrefix, type SpriteVariableEdit, type SpriteVariableEditError, type SpriteVariableValue, type SpriteListItem} from '@kubohiroya/turbowarp-plus-editor-project-model/sprite-variable-edit';

interface NativeAssetPanelProps {
    children?: React.ReactNode;
    buttons: readonly {title: string; img: string; onClick(): void}[];
    items: readonly {dragPayload?: object; name: string; url?: string; details?: React.ReactNode}[];
    isRtl?: boolean;
    listActions?: React.ElementType;
    selectedItemIndex: number;
    onItemClick(index: number): void;
}

interface NativeSelectorProps extends NativeAssetPanelProps {
    wrapperAttributes?: Record<string, string>;
    listRef?(node: HTMLElement | null): void;
    onListScroll?(event: React.UIEvent<HTMLElement>): void;
    draggingType?: null;
    onAddSortable?(): void;
    onRemoveSortable?(): void;
}

export type SpriteAssetKind = 'costumes' | 'sounds';

export interface SpriteAssetPreviewItem {
    asset: object;
    name: string;
    imageUrl?: string;
    buffer?: AudioBuffer;
    duration?: number;
}

export type NativeAssetSelector = React.ComponentType<NativeSelectorProps>;
export type NativeAssetPanelRenderer = (props: NativeAssetPanelProps, options: {
    panelAttributes: Record<string, string>;
    detailAttributes: Record<string, string>;
    renderSelector(Component: NativeAssetSelector, props: NativeSelectorProps): React.ReactNode;
}) => React.ReactNode;

export type SpriteAssetLayout = (items: readonly SpriteAssetPreviewItem[], index: number,
    detail: React.ReactNode, scrollTop: number) => React.ReactNode;

interface PanelState {
    rememberLayout(render: SpriteAssetLayout): void;
    getScrollTop(): number;
    rememberScrollTop(position: number): void;
}

const noop = () => {};

function NativeAssetPanelSurface({render, panel, kind, state, previewSelector, scrollTop}: {
    render: NativeAssetPanelRenderer;
    panel: NativeAssetPanelProps;
    kind?: SpriteAssetKind;
    state?: PanelState;
    previewSelector?: NativeAssetSelector;
    scrollTop?: number;
}) {
    const list = React.useRef<HTMLElement | null>(null);
    const stopObserving = React.useRef<() => void>();
    const setList = React.useCallback((node: HTMLElement | null) => {
        stopObserving.current?.();
        list.current = node;
        stopObserving.current = observeTileNameTitles(node);
    }, []);
    React.useLayoutEffect(() => {
        const position = state?.getScrollTop() ?? scrollTop;
        if (list.current && position !== undefined) list.current.scrollTop = position;
    }, [state, scrollTop]);
    return render(panel, {
        panelAttributes: {'data-layout-asset-panel': kind ?? ''},
        detailAttributes: {'data-layout-asset-detail': ''},
        renderSelector(Component, props) {
            const selectorProps = {...props, listRef: setList, wrapperAttributes: {'data-layout-asset-list': ''}};
            if (previewSelector) {
                return <div {...{inert: ''}} style={{display: 'contents'}}>
                    {React.createElement(previewSelector, {
                        ...selectorProps, draggingType: null, onAddSortable: noop, onRemoveSortable: noop
                    })}
                </div>;
            }
            return <Component {...selectorProps} onListScroll={event => {
                state?.rememberScrollTop(event.currentTarget.scrollTop);
            }} />;
        }
    });
}

export function NativeAssetPanel({render, previewSelector, panel, kind, locale = 'en', state}: {
    render: NativeAssetPanelRenderer;
    previewSelector: NativeAssetSelector;
    panel: NativeAssetPanelProps;
    kind?: SpriteAssetKind;
    locale?: string;
    state?: PanelState;
}) {
    const {items, buttons, isRtl, listActions} = panel;
    React.useLayoutEffect(() => {
        if (!state) return;
        const previousItems = new Map(items.map(item => [item.dragPayload, item]));
        const readOnlyButtons = buttons.map(({title, img}) => ({title, img, onClick: noop}));
        state.rememberLayout((previewItems, selectedItemIndex, detail, scrollTop) => <NativeAssetPanelSurface
            render={render} kind={kind} previewSelector={previewSelector} scrollTop={scrollTop} panel={{
                isRtl, listActions, selectedItemIndex, buttons: readOnlyButtons,
                onItemClick: noop, children: detail,
                items: previewItems.map(item => {
                    const previous = previousItems.get(item.asset);
                    return {name: item.name, url: item.imageUrl || previous?.url, details: previous?.details};
                })
            }} />);
    }, [state, render, previewSelector, items, buttons, isRtl, listActions, kind]);
    const activePanel = kind === 'sounds' ? {
        ...panel,
        children: <>
            {items.length === 0 && <p className="tw-sprite-media__empty">{labelsFor(locale).emptySounds}</p>}
            {panel.children}
        </>
    } : panel;
    return <NativeAssetPanelSurface render={render} panel={activePanel} kind={kind} state={state} />;
}

export interface SpriteMediaAsset {
    /** Host identity for this item within its target, independent of the list order. */
    id: string;
    name: string;
    imageUrl?: string;
    duration?: number;
    /** Downsampled waveform magnitudes in the range from zero to one. */
    peaks?: readonly number[];
}

export interface SpriteVariable {
    id: string;
    name: string;
    value: SpriteVariableValue;
    scope?: 'local' | 'global';
    isCloud?: boolean;
    monitor?: {visible: boolean; setVisible(visible: boolean): void};
    /** Whether the host's variable panel, apart from the stage, lists this variable. */
    panel?: {visible: boolean; setVisible(visible: boolean): void};
    accesses?: {read: number; write: number; open(access: 'read' | 'write'): void};
}

interface PaneProps {
    locale: string;
    editable: boolean;
}

export interface SpriteMediaPaneProps extends PaneProps {
    kind: 'costumes' | 'sounds';
    items: readonly SpriteMediaAsset[];
    selectedId: string | null;
    detailOnly?: boolean;
    onSelect(id: string): void;
    /** Optional host surface. It must honor editable without unmounting its layout. */
    renderEditor?(selected: SpriteMediaAsset, editable: boolean): React.ReactNode;
}

export interface SpriteVariablePaneProps extends PaneProps {
    kind: 'variables';
    variables: readonly SpriteVariable[];
    properties?: SpritePropertiesPanelProps['values'];
    targetId?: string;
    clone?: boolean;
    global?: {canAddCloudVariable: boolean};
    notice?: React.ReactNode;
    /** Variables of the Temporary Variables extension, listed after the sprite or global variables. */
    temporaryVariables?: TemporaryVariables;
    /** Opens a function of the temporary variable tables in the code, as the project search does. */
    onOpenFunction?(targetId: string, blockId: string): void;
    /**
     * Draws a block as Scratch shows it, for the hats of scripts outside any function. Returns a new
     * element on each call. See `createBlockImageRenderer` in `./block-image`.
     */
    getBlockImage?: GetBlockImage;
    onWriteProperties?: SpritePropertiesPanelProps['onChange'];
    onWrite(id: string, value: SpriteVariable['value']): void;
    onEdit?(edit: SpriteVariableEdit): SpriteVariableEditError | void;
}

export type SpriteAssetPaneProps = SpriteMediaPaneProps | SpriteVariablePaneProps;

const english = {
    costumes: 'Costumes', sounds: 'Sounds', name: 'Name', value: 'Value',
    type: 'Type', variable: 'Variable', list: 'List', constant: 'Constant',
    editList: 'Edit', editListTitle: 'Edit list: %1', emptyList: 'Empty list',
    listItem: 'Item %1', moveUp: 'Move item %1 up', moveDown: 'Move item %1 down',
    deleteItem: 'Delete item %1', addItem: 'Add item', save: 'Save',
    moreItems: '+%1',
    spriteVariables: 'Sprite Variables and Constants', globalVariables: 'Global Variables and Constants',
    spriteDescription: 'Variables that belong to this sprite, and constants that its code defines. The whole project can use the constants.',
    globalDescription: 'The stage and all sprites can use these variables and constants.',
    cloneDescription: 'Each clone has its own values for its sprite variables.',
    showOnStage: 'Show %1 in the Run view (Stage)',
    showOriginalOnStage: 'Show the original sprite’s %1 in the Run view (Stage)',
    stageColumn: 'Run view',
    stageColumnTitle: 'Show in the Run view (Stage)',
    showInPanel: 'Show %1 in the variable list',
    showOriginalInPanel: 'Show the original sprite’s %1 in the variable list',
    panelColumn: 'Show',
    panelColumnTitle: 'Show in the variable list',
    local: 'Sprite', global: 'Project', cloudVariable: 'Cloud variable', emptyCostumes: 'No costumes', emptySounds: 'No sounds',
    emptyVariables: 'No variables, lists or constants', selectCostume: 'Select a costume', selectSound: 'Select a sound',
    imageUnavailable: 'Image unavailable', waveformUnavailable: 'Waveform unavailable', waveform: 'Waveform',
    seconds: 's', read: 'Read', write: 'Write',
    actions: 'Actions', addSprite: 'Add a new sprite variable', addGlobal: 'Add a new global variable',
    rename: 'Rename variable', delete: 'Delete variable',
    cancel: 'Cancel', ok: 'OK', create: 'Create', close: 'Close', confirmDelete: 'Delete',
    newSprite: 'New Sprite Variable', newGlobal: 'New Global Variable',
    renameTitle: 'Rename Variable', deleteTitle: 'Delete Variable', newName: 'New variable name:', newListName: 'New list name:',
    deletePrompt: 'Delete variable “%1”?', emptyName: 'Enter a variable name.',
    duplicateName: 'A variable with this name is already in scope.',
    emptyListName: 'Enter a list name.', duplicateListName: 'A list with this name is already in scope.',
    inUse: 'This variable is used by a block. Remove its uses before deleting it.',
    unavailable: 'This variable or target is no longer available.',
    sharedDefinition: 'This change applies to the original sprite and all its clones.',
    cloudLimit: 'This project cannot have any more cloud variables.',
    threadVariables: 'Thread Variables', runtimeVariables: 'Runtime Variables',
    threadDescription: 'Thread variables of the Temporary Variables extension. Each running script has its own values, which disappear when the script ends.',
    runtimeDescription: 'Runtime variables of the Temporary Variables extension. The whole project shares them, and they are cleared when the project starts or stops.',
    temporaryNotPaused: 'Pause the project with the debugger to see the values at that moment.',
    temporaryDynamicNames: 'Variables whose names change dynamically are not shown here.',
    temporaryEmpty: 'No names are written as fixed text in the code.',
    temporaryUnset: 'Not set', dynamicName: 'Built at run time',
    dynamicNameTitle: 'The code does not name this variable with fixed text. It exists at this pause.',
    threadOwner: '%1 · thread %2', cloneOwner: '%1 (clone %3) · thread %2',
    stageName: 'Stage', definedIn: 'Defined in', referredIn: 'Read in', rewrittenIn: 'Changed in', outsideFunction: 'Outside functions',
    definedInTitle: 'The functions (custom blocks) whose code sets this thread variable',
    runtimeDefinedInTitle: 'The functions (custom blocks) that set this runtime variable',
    referredInTitle: 'The functions (custom blocks) that read this runtime variable or ask whether it exists',
    rewrittenInTitle: 'The functions (custom blocks) that change or delete this runtime variable',
    functionCount: '%1 functions', openFunction: 'Open “%1” in the code', openScript: 'Open this script in the code',
    extensionEmpty: 'No values at this pause.',
    openConstant: 'Open definition', openConstantTitle: 'Open the block that defines “%1” in the code',
    constantUnset: 'No value', constantUnsetTitle: 'The definition needs typed text or another constant.'
};
const japanese: typeof english = {
    costumes: 'コスチューム', sounds: '音', name: '名前', value: '値',
    type: '種類', variable: '変数', list: 'リスト', constant: '定数',
    editList: '編集', editListTitle: 'リストを編集：%1', emptyList: '空のリスト',
    listItem: '項目 %1', moveUp: '項目 %1 を上に移動', moveDown: '項目 %1 を下に移動',
    deleteItem: '項目 %1 を削除', addItem: '項目を追加', save: '保存',
    moreItems: '+%1',
    spriteVariables: 'スプライト変数と定数', globalVariables: 'グローバル変数と定数',
    spriteDescription: 'このスプライト専用の変数と、このスプライトのコードで定義した定数です。定数は作品全体で利用できます。',
    globalDescription: 'このステージとすべてのスプライトで参照・利用できる変数と定数です。',
    cloneDescription: 'クローンのスプライト変数はそれぞれのクローンごとに別々の値を持ちます。',
    showOnStage: '「%1」を実行画面（ステージ）に表示',
    showOriginalOnStage: '元のスプライトの「%1」を実行画面（ステージ）に表示',
    stageColumn: '実行画面',
    stageColumnTitle: '実行画面（ステージ）に表示',
    showInPanel: '「%1」を「変数一覧」に表示',
    showOriginalInPanel: '元のスプライトの「%1」を「変数一覧」に表示',
    panelColumn: '表示',
    panelColumnTitle: '「変数一覧」に表示',
    local: 'スプライト', global: '作品', cloudVariable: 'クラウド変数', emptyCostumes: 'コスチュームがありません', emptySounds: '音がありません',
    emptyVariables: '変数・リスト・定数がありません', selectCostume: 'コスチュームを選択してください', selectSound: '音を選択してください',
    imageUnavailable: '画像を表示できません', waveformUnavailable: '波形を表示できません', waveform: '波形',
    seconds: '秒', read: '読み取り', write: '変更',
    actions: '操作', addSprite: '新しいスプライト変数を追加', addGlobal: '新しいグローバル変数を追加',
    rename: '変数名を変更', delete: '変数を削除',
    cancel: 'キャンセル', ok: 'OK', create: '作成', close: '閉じる', confirmDelete: '削除',
    newSprite: '新しいスプライト変数', newGlobal: '新しいグローバル変数',
    renameTitle: '変数名を変更', deleteTitle: '変数を削除', newName: '新しい変数名:', newListName: '新しいリスト名:',
    deletePrompt: '変数「%1」を削除しますか？', emptyName: '変数名を入力してください。',
    duplicateName: '同じ名前の変数がすでにあります。',
    emptyListName: 'リスト名を入力してください。', duplicateListName: '同じ名前のリストがすでにあります。',
    inUse: 'この変数はブロックで使用中です。削除するには、先に参照を外してください。',
    unavailable: 'この変数または編集対象を操作できなくなりました。',
    sharedDefinition: 'この変更は元のスプライトとすべてのクローンに反映されます。',
    cloudLimit: 'この作品にはこれ以上クラウド変数を追加できません。',
    threadVariables: 'スレッド変数', runtimeVariables: 'ランタイム変数',
    threadDescription: '一時変数拡張のスレッド変数です。実行中のスクリプトごとに別々の値を持ち、スクリプトが終わると消えます。',
    runtimeDescription: '一時変数拡張のランタイム変数です。作品全体で共有され、作品の開始・停止で消えます。',
    temporaryNotPaused: 'デバッガーで一時停止すると、その時点の値を表示します。',
    temporaryDynamicNames: '変数名が動的に変化するものはここには表示されません',
    temporaryEmpty: 'コード中で名前を固定テキストで書いたものはありません。',
    temporaryUnset: '未定義', dynamicName: '実行時の名前',
    dynamicNameTitle: 'コード中で固定テキストとして書かれていない名前です。この一時停止の時点で存在しています。',
    threadOwner: '%1・スレッド %2', cloneOwner: '%1（クローン %3）・スレッド %2',
    stageName: 'ステージ', definedIn: '定義した関数', referredIn: '参照している関数', rewrittenIn: '書き換えている関数', outsideFunction: '関数の外',
    definedInTitle: 'このスレッド変数に値を入れるブロックがある関数（ブロック定義）',
    runtimeDefinedInTitle: 'このランタイム変数に値を入れる（〜にする）ブロックがある関数（ブロック定義）',
    referredInTitle: 'このランタイム変数を読む、または有無を調べるブロックがある関数（ブロック定義）',
    rewrittenInTitle: 'このランタイム変数を変える（〜ずつ変える）、または削除するブロックがある関数（ブロック定義）',
    functionCount: '関数 %1 個', openFunction: '「%1」をコードで開く', openScript: 'このスクリプトをコードで開く',
    extensionEmpty: 'この一時停止の時点で値はありません。',
    openConstant: '定義を開く', openConstantTitle: '「%1」を定義するブロックをコードで開く',
    constantUnset: '値なし', constantUnsetTitle: '定義には、直接書いた文字かほかの定数を入れてください。'
};
const labelsFor = (locale: string) => /^ja(?:-|$)/i.test(locale) ? japanese : english;

function Waveform({name, peaks, label}: {name: string; peaks: readonly number[]; label: string}) {
    const path = peaks.map((sample, index) => {
        const x = (index + 0.5) * 100 / peaks.length;
        const magnitude = Number.isFinite(sample) ? Math.max(0, Math.min(sample, 1)) : 0;
        const y = magnitude * 49;
        return 'M' + x + ' ' + (50 - y) + 'V' + (50 + y);
    }).join(' ');
    return <svg className="tw-sprite-media__waveform" viewBox="0 0 100 100" preserveAspectRatio="none"
        role="img" aria-label={label + ': ' + name}>
        <path d="M0 50H100" vectorEffect="non-scaling-stroke" className="tw-sprite-media__axis" />
        <path d={path} vectorEffect="non-scaling-stroke" className="tw-sprite-media__peaks" />
    </svg>;
}

function MediaPane({kind, items, selectedId, onSelect, renderEditor, editable, locale, detailOnly}: SpriteMediaPaneProps) {
    const labels = labelsFor(locale);
    const isSound = kind === 'sounds';
    const selected = items.find(asset => asset.id === selectedId);
    const duration = selected?.duration;
    return <section className={detailOnly ? 'tw-sprite-media tw-sprite-media--detail' : 'tw-sprite-media'} aria-label={labels[kind]}>
        {!detailOnly && <ul className="tw-sprite-media__list" aria-label={labels[kind]}>
            {items.map(asset => <li key={asset.id}>
                <button type="button" className="tw-sprite-media__item" title={asset.name} aria-current={asset.id === selectedId || undefined}
                    aria-disabled={!editable || undefined} tabIndex={editable ? 0 : -1} onClick={() => {
                        if (editable) onSelect(asset.id);
                    }}>
                    {asset.imageUrl ? <img src={asset.imageUrl} alt="" className="tw-sprite-media__thumbnail" /> :
                        <span className="tw-sprite-media__symbol" aria-hidden="true">{isSound ? '♪' : '◫'}</span>}
                    <span className="tw-sprite-media__name">{asset.name}</span>
                </button>
            </li>)}
        </ul>}
        <div className="tw-sprite-media__detail">
            {selected ? <>
                <h3 className="tw-sprite-media__title">{selected.name}</h3>
                <div className="tw-sprite-media__surface">
                    {renderEditor?.(selected, editable) ?? (isSound ?
                        (selected.peaks?.length ? <Waveform peaks={selected.peaks} name={selected.name} label={labels.waveform} /> :
                            <p>{labels.waveformUnavailable}</p>) :
                        (selected.imageUrl ? <img src={selected.imageUrl} alt={selected.name} className="tw-sprite-media__preview" /> :
                            <p>{labels.imageUnavailable}</p>))}
                </div>
                {isSound && Number.isFinite(duration) && duration >= 0 &&
                    <p className="tw-sprite-media__duration">{new Intl.NumberFormat(locale, {maximumFractionDigits: 2}).format(duration)} {labels.seconds}</p>}
            </> : <p>{items.length ? (isSound ? labels.selectSound : labels.selectCostume) :
                (isSound ? labels.emptySounds : labels.emptyCostumes)}</p>}
        </div>
    </section>;
}

const isList = (value: SpriteVariableValue): value is readonly SpriteListItem[] => Array.isArray(value);

function VariableField({variable, editable, onWrite}: {
    variable: SpriteVariable & {value: string | number};
    editable: boolean;
    onWrite: SpriteVariablePaneProps['onWrite'];
}) {
    const [text, setText] = React.useState<string | null>(null);
    const pending = React.useRef<{text: string; variable: SpriteVariable; write: typeof onWrite} | null>(null);
    const finish = (save: boolean) => {
        const draft = pending.current;
        if (!draft) return;
        pending.current = null;
        setText(null);
        if (!save || draft.text === String(variable.value)) return;
        const number = Number(draft.text);
        const value = typeof draft.variable.value === 'number' && draft.text.trim() && Number.isFinite(number) ?
            number : draft.text;
        draft.write(draft.variable.id, value);
    };

    React.useLayoutEffect(() => {
        // A click can change the active pane before the old input receives blur.
        if (!editable) finish(true);
    }, [editable]);

    return <input className="tw-sprite-variables__input" aria-label={variable.name} data-variable-id={variable.id} readOnly={!editable}
        tabIndex={editable ? 0 : -1} value={text ?? String(variable.value)}
        onChange={event => {
            if (!editable) return;
            const next = event.currentTarget.value;
            pending.current = {text: next, variable, write: onWrite};
            setText(next);
        }}
        onBlur={() => finish(true)}
        onKeyDown={event => {
            if (!editable || event.nativeEvent.isComposing) return;
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            finish(event.key === 'Enter');
        }} />;
}

const variableName = (variable: SpriteVariable) => variable.isCloud && variable.name.startsWith(cloudVariablePrefix) ?
    variable.name.slice(cloudVariablePrefix.length) : variable.name;

type VariableLabels = ReturnType<typeof labelsFor>;

const iconProps = {viewBox: '0 0 16 16', 'aria-hidden': true, focusable: false} as const;
const PlusIcon = () => <svg {...iconProps} className="tw-sprite-variables__icon"><path d="M8 3.5v9M3.5 8h9" /></svg>;
const TrashIcon = () => <svg {...iconProps} className="tw-sprite-variables__icon">
    <path d="M2.8 4.3h10.4M6.3 4.3V2.8h3.4v1.5M4.2 4.3l.7 8.9h6.2l.7-8.9M6.8 6.8v4.1M9.2 6.8v4.1" />
</svg>;
const creationTypes = ['variable', 'list'] as const;

function VariableDialog({action, labels, targetName, error, onSubmit, onClose, onClearError, clone, global}: {
    action: SpriteVariableEdit;
    labels: VariableLabels;
    targetName: string;
    clone?: boolean;
    global?: SpriteVariablePaneProps['global'];
    error?: SpriteVariableEditError;
    onSubmit(event: React.FormEvent<HTMLFormElement>, list: boolean): void;
    onClose(): void;
    onClearError(): void;
}) {
    const {inputId} = useDialogIds();
    const [kind, setKind] = React.useState<typeof creationTypes[number]>('variable');
    const [name, setName] = React.useState(action.type === 'delete' ? '' : action.name);
    const [cloud, setCloud] = React.useState(false);
    const isCreate = action.type === 'create';
    const isDelete = action.type === 'delete';
    const list = kind === 'list';
    const title = isCreate ? (global ? labels.newGlobal : labels.newSprite) :
        action.type === 'rename' ? labels.renameTitle : labels.deleteTitle;
    const selectKind = (next: typeof kind) => {
        if (next === kind) return;
        setKind(next);
        onClearError();
    };
    const errorText = list && error === 'emptyName' ? labels.emptyListName :
        list && error === 'duplicateName' ? labels.duplicateListName : error && labels[error];
    const errorId = inputId + '-error';
    const errorMessage = errorText &&
        <p id={errorId} role="alert" className="tw-sprite-variables__dialog-error">{errorText}</p>;
    const nameField = <>
        <label className="tw-sprite-variables__dialog-label" htmlFor={inputId}>{list ? labels.newListName : labels.newName}</label>
        <input id={inputId} className="tw-sprite-variables__dialog-input" name="name" value={name}
            aria-describedby={errorText ? errorId : undefined}
            aria-invalid={error === 'emptyName' || error === 'duplicateName' || undefined}
            onChange={event => setName(event.currentTarget.value)} autoComplete="off" spellCheck={false} data-initial-focus="" />
        {errorMessage}
    </>;
    return <PaneDialog title={title} closeLabel={labels.close} onClose={onClose}>
        <form onSubmit={event => onSubmit(event, list)}>
            {isCreate ? <>
                <div className="tw-sprite-variables__creation-tabs" role="tablist" aria-label={labels.type}>
                    {creationTypes.map(type => <button key={type} type="button" role="tab"
                        id={inputId + '-' + type + '-tab'} aria-controls={inputId + '-' + type}
                        aria-selected={kind === type} tabIndex={kind === type ? 0 : -1} onClick={() => selectKind(type)}
                        onKeyDown={event => {
                            const {key} = event;
                            if (key !== 'Home' && key !== 'End' && key !== 'ArrowLeft' && key !== 'ArrowRight') return;
                            const target = key === 'Home' || (key !== 'End' && type === 'list') ? 'variable' : 'list';
                            event.preventDefault();
                            selectKind(target);
                            event.currentTarget.ownerDocument.getElementById(inputId + '-' + target + '-tab')?.focus();
                        }}>
                        <VariableTypeIcon list={type === 'list'} />{labels[type]}
                    </button>)}
                </div>
                {creationTypes.map(type => <div key={type} id={inputId + '-' + type} role="tabpanel"
                    aria-labelledby={inputId + '-' + type + '-tab'} hidden={type !== kind}>
                    {type === kind && nameField}
                    {type === kind && type === 'variable' && global && <>
                        <label className="tw-sprite-variables__cloud-option">
                            <input type="checkbox" name="isCloud" disabled={!global.canAddCloudVariable}
                                checked={cloud} onChange={event => setCloud(event.currentTarget.checked)} />
                            {labels.cloudVariable}
                        </label>
                        {!global.canAddCloudVariable && <p>{labels.cloudLimit}</p>}
                    </>}
                </div>)}
            </> : isDelete ? <p className="tw-sprite-variables__dialog-message">{labels.deletePrompt.replace('%1', targetName)}</p> :
                nameField}
            {clone && <p>{labels.sharedDefinition}</p>}
            {isDelete && errorMessage}
            <PaneDialogActions cancelLabel={labels.cancel} onClose={onClose} deleting={isDelete}
                confirmLabel={isCreate ? labels.create : isDelete ? labels.confirmDelete : labels.ok} />
        </form>
    </PaneDialog>;
}

const listItemValue = ({original, text}: {original: SpriteListItem; text: string}): SpriteListItem => {
    if (text === String(original)) return original;
    const number = Number(text);
    return typeof original === 'number' && text.trim() && Number.isFinite(number) ? number : text;
};

function ListValueDialog({name, value, labels, onSave, onClose}: {
    name: string;
    value: readonly SpriteListItem[];
    labels: VariableLabels;
    onSave(items: SpriteListItem[]): void;
    onClose(): void;
}) {
    const [initial] = React.useState(() => value.map((original, id) => ({id, original, text: String(original)})));
    const [items, setItems] = React.useState(initial);
    const nextId = React.useRef(initial.length);
    const focusId = React.useRef<number | null>(null);
    const form = React.useRef<HTMLFormElement>(null);
    React.useLayoutEffect(() => {
        if (focusId.current === null) return;
        const input = form.current?.querySelector<HTMLElement>(`[data-list-item="${focusId.current}"]`);
        (input ?? form.current?.querySelector<HTMLElement>('[data-add-item]'))?.focus();
        focusId.current = null;
    }, [items]);
    const move = (index: number, step: number) => {
        const next = items.slice();
        [next[index], next[index + step]] = [next[index + step], next[index]];
        focusId.current = items[index].id;
        setItems(next);
    };
    const remove = (index: number) => {
        const next = items.filter((_, position) => position !== index);
        focusId.current = (next[index] ?? next[index - 1])?.id ?? -1;
        setItems(next);
    };
    const add = () => {
        const id = nextId.current++;
        focusId.current = id;
        setItems([...items, {id, original: '', text: ''}]);
    };
    return <PaneDialog list title={labels.editListTitle.replace('%1', name)} closeLabel={labels.close} onClose={onClose}>
        <form ref={form} className="tw-sprite-variables__list-form" onSubmit={event => {
            event.preventDefault();
            const next = items.map(listItemValue);
            if (next.length !== initial.length || next.some((item, i) => !Object.is(item, initial[i].original))) {
                onSave(next);
            } else onClose();
        }}>
            <div className="tw-sprite-variables__list-scroll">
                {!items.length && <p>{labels.emptyList}</p>}
                <ol className="tw-sprite-variables__list-items">
                    {items.map((item, index) => {
                        const position = String(index + 1);
                        const up = labels.moveUp.replace('%1', position);
                        const down = labels.moveDown.replace('%1', position);
                        const del = labels.deleteItem.replace('%1', position);
                        return <li key={item.id}>
                            <span className="tw-sprite-variables__list-position" aria-hidden="true">{position}</span>
                            <textarea rows={1} className="tw-sprite-variables__dialog-input" data-list-item={item.id}
                                aria-label={labels.listItem.replace('%1', position)} value={item.text}
                                data-initial-focus={index === 0 ? '' : undefined}
                                onChange={event => {
                                    const text = event.currentTarget.value;
                                    setItems(items.map(entry => entry.id === item.id ? {...entry, text} : entry));
                                }} />
                            <button type="button" className="tw-sprite-variables__action" aria-label={up} title={up}
                                disabled={index === 0} onClick={() => move(index, -1)}>
                                <ListArrow />
                            </button>
                            <button type="button" className="tw-sprite-variables__action" aria-label={down} title={down}
                                disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                                <ListArrow down />
                            </button>
                            <button type="button" className="tw-sprite-variables__action" aria-label={del} title={del}
                                onClick={() => remove(index)}><TrashIcon /></button>
                        </li>;
                    })}
                </ol>
            </div>
            <div className="tw-sprite-variables__list-footer">
                <button type="button" className="tw-sprite-variables__action" data-add-item=""
                    data-initial-focus={!items.length ? '' : undefined} onClick={add}><PlusIcon />{labels.addItem}</button>
                <PaneDialogActions cancelLabel={labels.cancel} confirmLabel={labels.save} onClose={onClose} />
            </div>
        </form>
    </PaneDialog>;
}

const ListArrow = ({down}: {down?: boolean}) => <svg {...iconProps} className="tw-sprite-variables__icon">
    <path d={down ? 'M8 3v10m-4-4 4 4 4-4' : 'M8 13V3M4 7l4-4 4 4'} />
</svg>;

const VariableTypeIcon = ({list}: {list: boolean}) => <svg {...iconProps} className="tw-sprite-variables__icon">
    <path d={list ? 'M2.5 2.5h11v10h-11zM3.5 13v1m9-1v1m-10-8h11m-11 3.3h11M7 4.2h2m-2 3.4h2M7 11h2' :
        'M3 6v7h10V6M2 3h12v3H2zM6.5 8.5h3'} />
</svg>;

function ListPreview({id, value, editable, labels, onEdit}: {
    id: string;
    value: readonly SpriteListItem[];
    editable: boolean;
    labels: VariableLabels;
    onEdit(): void;
}) {
    return <div className="tw-sprite-variables__list-preview" data-variable-id={id} tabIndex={-1}>
        {value.length ? <ul>{value.slice(0, 5).map((item, index) =>
            <li key={index} title={String(item)}>{String(item)}</li>)}
            {value.length > 5 && <li>{labels.moreItems.replace('%1', String(value.length - 5))}</li>}
        </ul> : <span>{labels.emptyList}</span>}
        {editable && <button type="button" className="tw-sprite-variables__action tw-sprite-variables__list-edit"
            onClick={onEdit}><PenIcon />{labels.editList}</button>}
    </div>;
}

type SortColumn = 'stageColumn' | 'panelColumn' | 'type' | 'name' | 'value' | 'read' | 'write';
type SortDirection = 'ascending' | 'descending';
type Sort = {column: SortColumn; direction: SortDirection};

/** Where a checkbox shows the variable: the variable panel, drawn as the Variables section is, and the stage. */
const columnIcons: Partial<Record<SortColumn, React.ReactNode>> = {
    panelColumn: <svg className="tw-sprite-variables__column-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M5 2H3v12h2m6-12h2v12h-2M6 6l4 4m0-4-4 4" />
    </svg>,
    stageColumn: <svg className="tw-sprite-variables__column-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M3.5 2.5C6 .8 8.5 4.5 13.5 2.5v7C8.5 11.5 6 7.8 3.5 9.5Z" fill="#4cbf56" />
        <path d="M3.5 1.5v13" fill="none" stroke="#3a9143" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
};

/** A column header that sorts the whole table, ascending first and then descending on each press. */
function SortHeader({label, icon, direction, onSort, className, title}: {
    label: string;
    /** Shown instead of the label, which then names the button for assistive technology. */
    icon?: React.ReactNode;
    direction?: SortDirection;
    onSort(direction: SortDirection): void;
    className?: string;
    title?: string;
}) {
    return <th scope="col" className={className} aria-sort={direction} title={title}>
        <button type="button" className="tw-sprite-variables__sort" aria-label={icon ? label : undefined}
            onClick={() => onSort(direction === 'ascending' ? 'descending' : 'ascending')}>
            {icon ?? label}
            <svg viewBox="0 0 10 16" aria-hidden="true" focusable="false">
                <path className="tw-sprite-variables__sort-arrow" d="M1 6 5 1l4 5Z" data-active={direction === 'ascending'} />
                <path className="tw-sprite-variables__sort-arrow" d="m1 10 4 5 4-5Z" data-active={direction === 'descending'} />
            </svg>
        </button>
    </th>;
}

/** A row of the table: a variable or list of Scratch, or a constant, which only its defining block changes. */
type Row = SpriteVariable & {constant?: DefinedConstant};
const constantRow = (constant: DefinedConstant): Row => ({
    id: 'constant ' + constant.name, name: constant.name, value: constant.value ?? '', constant,
    accesses: {read: constant.read, write: 0, open: noop}
});
const typeRank = (row: Row) => row.constant ? 2 : Number(isList(row.value));

const referenceCount = (variable: SpriteVariable) => (variable.accesses?.read ?? 0) + (variable.accesses?.write ?? 0);

function compareVariables(a: Row, b: Row, column: SortColumn, collator: Intl.Collator) {
    switch (column) {
    case 'stageColumn': return Number(Boolean(a.monitor?.visible)) - Number(Boolean(b.monitor?.visible));
    case 'panelColumn': return Number(Boolean(a.panel?.visible)) - Number(Boolean(b.panel?.visible));
    case 'type': return typeRank(a) - typeRank(b);
    case 'name': return collator.compare(variableName(a), variableName(b));
    case 'read':
    case 'write': return (a.accesses?.[column] ?? 0) - (b.accesses?.[column] ?? 0);
    case 'value':
        if (isList(a.value)) return isList(b.value) ? a.value.length - b.value.length : 1;
        if (isList(b.value)) return -1;
        if (typeof a.value === 'number' && typeof b.value === 'number') return a.value - b.value;
        if (typeof a.value !== typeof b.value) return typeof a.value === 'number' ? -1 : 1;
        return collator.compare(String(a.value), String(b.value));
    }
}

const ownerLabel = (owner: TemporaryVariableOwner, labels: VariableLabels) =>
    (owner.clone ? labels.cloneOwner : labels.threadOwner).replace('%1', owner.targetName)
        .replace('%2', String(owner.thread)).replace('%3', String(owner.clone ?? ''));

/** How many custom block definitions an entry list names. Uses outside any function are not functions. */
const functionCount = (functions: readonly TemporaryVariableFunction[] | undefined) =>
    (functions ?? []).filter(fn => fn.id).length;

/** The hat of a script as Scratch draws it, with the values that tell it apart from others of its kind. */
function HatImage({fn, locale, getBlockImage}: {
    fn: TemporaryVariableFunction;
    locale: string;
    getBlockImage?: GetBlockImage;
}) {
    const script = fn.script;
    const name = script ? hatName(locale, script.opcode,
        script.opcode === 'event_whenbroadcastreceived' ? script.text[0] : undefined) : '';
    const text = script?.text.join(' ');
    return <span className="tw-sprite-variables__temporary-hat">
        <BlockImage targetId={fn.targetId} blockId={script?.id} label={name} getBlockImage={getBlockImage}
            className="tw-sprite-variables__temporary-hat-image">
            <span className="tw-sprite-variables__temporary-unset">{name}</span>
        </BlockImage>
        {text && <span className="tw-sprite-variables__temporary-hat-text">{text}</span>}
    </span>;
}

function FunctionList({functions, labels, locale, counted, onOpen, getBlockImage}: {
    functions?: readonly TemporaryVariableFunction[];
    labels: VariableLabels;
    locale: string;
    counted?: boolean;
    onOpen?(targetId: string, blockId: string): void;
    getBlockImage?: GetBlockImage;
}) {
    const count = functionCount(functions);
    const badge = counted && <span className="tw-sprite-variables__temporary-count" role="img"
        aria-label={labels.functionCount.replace('%1', String(count))} title={labels.functionCount.replace('%1', String(count))}>
        {count}</span>;
    if (!functions?.length) return badge || null;
    return <>{badge}<ul className="tw-sprite-variables__temporary-functions">{functions.map(fn =>
        <li key={(fn.targetId ?? '') + '\n' + (fn.id ?? fn.script?.id ?? '')} data-function-id={fn.id}
            data-script-id={fn.script?.id} data-target-id={fn.targetId}>
            {fn.targetName !== undefined && <span className="tw-sprite-variables__temporary-owner">
                {fn.stage ? labels.stageName : fn.targetName}</span>}
            {fn.id ? onOpen && fn.targetId ?
                <button type="button" className="tw-sprite-variables__temporary-open"
                    title={labels.openFunction.replace('%1', fn.label ?? '')}
                    onClick={() => onOpen(fn.targetId, fn.id)}><code>{fn.label}</code></button> :
                <code>{fn.label}</code> :
                !fn.script ? <span className="tw-sprite-variables__temporary-unset">{labels.outsideFunction}</span> :
                onOpen && fn.targetId ?
                    <button type="button" className="tw-sprite-variables__temporary-open"
                        title={labels.openScript} onClick={() => onOpen(fn.targetId, fn.script.id)}>
                        <HatImage fn={fn} locale={locale} getBlockImage={getBlockImage} />
                    </button> :
                    <HatImage fn={fn} locale={locale} getBlockImage={getBlockImage} />}
        </li>)}</ul></>;
}

type FunctionColumn = {key: 'functions' | 'readers' | 'writers'; label: string; title: string; counted?: boolean};
type TemporarySortColumn = 'name' | FunctionColumn['key'] | 'value';

const functionText = (functions: readonly TemporaryVariableFunction[] | undefined, labels: VariableLabels) =>
    (functions ?? []).map(fn => [fn.stage ? labels.stageName : fn.targetName,
        fn.label ?? [labels.outsideFunction, fn.script?.opcode, ...fn.script?.text ?? []].filter(Boolean).join(' ')]
        .filter(Boolean).join(' ')).join('\n');

function compareTemporary(a: TemporaryVariable, b: TemporaryVariable, column: TemporarySortColumn,
    labels: VariableLabels, collator: Intl.Collator) {
    switch (column) {
    case 'name': return collator.compare(a.name, b.name);
    // The counted columns sort by how many functions read or rewrite the variable, then by their names.
    case 'readers':
    case 'writers': return functionCount(a[column]) - functionCount(b[column]) ||
        collator.compare(functionText(a[column], labels), functionText(b[column], labels));
    // The numeric collator orders values like 2 before 10, as the project shows them.
    case 'value': return collator.compare(a.values?.[0]?.value ?? '', b.values?.[0]?.value ?? '');
    default: return collator.compare(functionText(a[column], labels), functionText(b[column], labels));
    }
}

function TemporaryVariableSection({scope, variables, paused, labels, locale, collator, onOpenFunction, getBlockImage}: {
    scope: 'thread' | 'runtime';
    variables: readonly TemporaryVariable[];
    paused: boolean;
    labels: VariableLabels;
    locale: string;
    collator: Intl.Collator;
    onOpenFunction?: SpriteVariablePaneProps['onOpenFunction'];
    getBlockImage?: GetBlockImage;
}) {
    const title = scope === 'thread' ? labels.threadVariables : labels.runtimeVariables;
    const [sort, setSort] = React.useState<{column: TemporarySortColumn; direction: SortDirection} | null>(null);
    // Names written in the code come first. Names that only exist at the pause follow them. A chosen
    // column sorts the whole table and keeps that order among equal values.
    const sorted = variables.slice().sort((a, b) =>
        (sort ? (sort.direction === 'ascending' ? 1 : -1) * compareTemporary(a, b, sort.column, labels, collator) : 0) ||
        Number(b.fixed) - Number(a.fixed) || collator.compare(a.name, b.name));
    const header = (column: TemporarySortColumn, label: string, className?: string, title?: string) =>
        <SortHeader key={column} label={label} className={className} title={title}
            direction={sort?.column === column ? sort.direction : undefined} onSort={direction => setSort({column, direction})} />;
    const columns: FunctionColumn[] = scope === 'thread' ?
        [{key: 'functions', label: labels.definedIn, title: labels.definedInTitle}] : [
            {key: 'functions', label: labels.definedIn, title: labels.runtimeDefinedInTitle},
            {key: 'readers', label: labels.referredIn, title: labels.referredInTitle, counted: true},
            {key: 'writers', label: labels.rewrittenIn, title: labels.rewrittenInTitle, counted: true}
        ];
    return <section className="tw-sprite-variables__temporary" aria-label={title} data-temporary-scope={scope}>
        <div className="tw-sprite-variables__intro">
            <h3>{title}</h3>
            <p>{scope === 'thread' ? labels.threadDescription : labels.runtimeDescription}</p>
            <p className="tw-sprite-variables__temporary-hint">{labels.temporaryDynamicNames}</p>
            {!paused && <p className="tw-sprite-variables__temporary-hint">{labels.temporaryNotPaused}</p>}
        </div>
        {sorted.length ? <table className="tw-sprite-variables__table">
            <thead><tr>
                {header('name', labels.name)}
                {columns.map(column => header(column.key, column.label, undefined, column.title))}
                {paused && header('value', labels.value)}
            </tr></thead>
            <tbody>{sorted.map(variable => <tr key={variable.name} data-temporary-name={variable.name}>
                <th scope="row">
                    {variable.name}
                    {!variable.fixed && <span className="tw-sprite-variables__scope" title={labels.dynamicNameTitle}>
                        {labels.dynamicName}</span>}
                </th>
                {columns.map(column => <td key={column.key} data-column={column.key}>
                    <div className="tw-sprite-variables__temporary-cell">
                        <FunctionList functions={variable[column.key]} labels={labels} locale={locale} counted={column.counted}
                            onOpen={onOpenFunction} getBlockImage={getBlockImage} />
                    </div>
                </td>)}
                {paused && <td>{variable.values?.length ?
                    <ul className="tw-sprite-variables__temporary-values">{variable.values.map((entry, index) =>
                        <li key={index}>
                            {entry.owner && <span className="tw-sprite-variables__temporary-owner">
                                {ownerLabel(entry.owner, labels)}</span>}
                            <output className="tw-sprite-variables__temporary-value">{entry.value}</output>
                        </li>)}</ul> :
                    <span className="tw-sprite-variables__temporary-unset">{labels.temporaryUnset}</span>}</td>}
            </tr>)}</tbody>
        </table> : <p className="tw-sprite-variables__temporary-empty">{labels.temporaryEmpty}</p>}
    </section>;
}

/** Variables an extension provides, such as the story variables of TurboWarp Kamishibai, by name and value. */
function ExtensionVariableSection({group, paused, labels, collator}: {
    group: ExtensionVariableGroup;
    paused: boolean;
    labels: VariableLabels;
    collator: Intl.Collator;
}) {
    const [direction, setDirection] = React.useState<SortDirection | null>(null);
    const values = (group.values ?? []).slice().sort((a, b) => direction ?
        (direction === 'ascending' ? 1 : -1) * collator.compare(a.value, b.value) || collator.compare(a.name, b.name) :
        collator.compare(a.name, b.name));
    return <section className="tw-sprite-variables__temporary" aria-label={group.title} data-extension-variables={group.id}>
        <div className="tw-sprite-variables__intro">
            <h3>{group.title}</h3>
            {group.description && <p>{group.description}</p>}
            {!paused && <p className="tw-sprite-variables__temporary-hint">{labels.temporaryNotPaused}</p>}
        </div>
        {paused && (values.length ? <table className="tw-sprite-variables__table">
            <thead><tr>
                <th scope="col">{labels.name}</th>
                <SortHeader label={labels.value} direction={direction ?? undefined} onSort={setDirection} />
            </tr></thead>
            <tbody>{values.map(entry => <tr key={entry.name} data-extension-variable={entry.name}>
                <th scope="row">{entry.name}</th>
                <td><output className="tw-sprite-variables__temporary-value">{entry.value}</output></td>
            </tr>)}</tbody>
        </table> : <p className="tw-sprite-variables__temporary-empty">{labels.extensionEmpty}</p>)}
    </section>;
}

function VariablePane({variables, editable, onWrite, onEdit, locale, properties, targetId, onWriteProperties,
    clone, notice, global, temporaryVariables, onOpenFunction, getBlockImage}: SpriteVariablePaneProps) {
    const labels = labelsFor(locale);
    const [action, setAction] = React.useState<SpriteVariableEdit | null>(null);
    const [error, setError] = React.useState<SpriteVariableEditError | undefined>();
    const [listId, setListId] = React.useState<string | null>(null);
    const [sort, setSort] = React.useState<Sort | null>(null);
    const collator = React.useMemo(() => new Intl.Collator(locale || undefined, {numeric: true, sensitivity: 'base'}), [locale]);
    const activeList = variables.find(variable => variable.id === listId && isList(variable.value));
    const listValue = activeList && isList(activeList.value) ? activeList.value : undefined;
    const start = (next: SpriteVariableEdit | null) => {
        setError(undefined);
        setAction(next);
    };
    React.useLayoutEffect(() => {
        if (!editable) start(null);
        if (!editable || !activeList) setListId(null);
    }, [editable, activeList?.id]);
    const submit = (event: React.FormEvent<HTMLFormElement>, list: boolean) => {
        event.preventDefault();
        if (!onEdit || !editable || !action) return;
        const form = new FormData(event.currentTarget);
        const name = String(form.get('name') ?? '');
        let edit: SpriteVariableEdit = action;
        if (action.type === 'create') {
            edit = list ? {type: 'create', name, variableType: 'list'} :
                {type: 'create', name, ...(global?.canAddCloudVariable && form.has('isCloud') ? {isCloud: true} : {})};
        } else if (action.type === 'rename') edit = {...action, name};
        const result = onEdit(edit);
        if (result) setError(result);
        else start(null);
    };
    const selected = action && action.type !== 'create' ? variables.find(variable => variable.id === action.id) : undefined;
    const observations = typeof document === 'undefined' || clone || (!global && !targetId) ?
        undefined : observationCandidates(document, global ? undefined : targetId);
    const rows: readonly Row[] = [...variables, ...(temporaryVariables?.constants ?? []).map(constantRow)];
    const showAccesses = rows.some(variable => variable.accesses);
    const showMonitors = variables.some(variable => variable.monitor);
    const showPanels = variables.some(variable => variable.panel);
    const sorted = sort ? rows.slice().sort((a, b) =>
        (sort.direction === 'ascending' ? 1 : -1) * compareVariables(a, b, sort.column, collator)) : rows;
    const header = (column: SortColumn, className?: string) => <SortHeader label={labels[column]} className={className}
        icon={columnIcons[column]}
        title={column === 'panelColumn' ? labels.panelColumnTitle : column === 'stageColumn' ? labels.stageColumnTitle : undefined}
        direction={sort?.column === column ? sort.direction : undefined} onSort={direction => setSort({column, direction})} />;
    return <section className="tw-sprite-variables" aria-label={global ? labels.globalVariables : labels.spriteVariables}>
        <div className="tw-sprite-variables__scroll">
            {notice}
            {Boolean(observations?.names.length) && <section className="tw-sprite-variables__temporary">
                <h3>{/^ja/.test(locale) ? '構造化データ' : 'Structured data'}</h3>
                {observations.names.map(name => <div key={name}>
                    <HistoryButton locale={locale} targetId={observations.id} name={name} /> {name}
                </div>)}
            </section>}
            {properties && targetId && onWriteProperties &&
                <SpritePropertiesPanel targetId={targetId} values={properties} locale={locale}
                    disabled={!editable} nameReadOnly={clone} onChange={onWriteProperties} />}
            <div className="tw-sprite-variables__intro">
                <h3>{global ? labels.globalVariables : labels.spriteVariables}</h3>
                <p>{global ? labels.globalDescription : labels.spriteDescription}</p>
                {clone && <p>{labels.cloneDescription}</p>}
            </div>
            {rows.length ? <table className="tw-sprite-variables__table">
                <thead><tr>
                    {showPanels && header('panelColumn', 'tw-sprite-variables__monitor')}
                    {showMonitors && header('stageColumn', 'tw-sprite-variables__monitor')}
                    {header('type', 'tw-sprite-variables__type-cell')}{header('name')}{header('value')}
                    {showAccesses && header('read', 'tw-sprite-variables__references')}
                    {showAccesses && header('write', 'tw-sprite-variables__references')}
                    {onEdit && <th scope="col" className="tw-sprite-variables__actions-cell">{labels.actions}</th>}
                </tr></thead>
                <tbody>{sorted.map(variable => {
                    const {value, constant} = variable;
                    if (constant) return <tr key={variable.id} data-constant-name={constant.name}>
                        {showPanels && <td className="tw-sprite-variables__monitor" />}
                        {showMonitors && <td className="tw-sprite-variables__monitor" />}
                        <td className="tw-sprite-variables__type-cell">{labels.constant}</td>
                        <th scope="row">
                            {constant.name}
                            {constant.targetName !== undefined && <span className="tw-sprite-variables__scope">{constant.targetName}</span>}
                        </th>
                        <td>{constant.value === undefined ?
                            <span className="tw-sprite-variables__temporary-unset" title={labels.constantUnsetTitle}>{labels.constantUnset}</span> :
                            <output className="tw-sprite-variables__temporary-value">{constant.value}</output>}</td>
                        <td className="tw-sprite-variables__references">{constant.read}</td>
                        <td className="tw-sprite-variables__references" />
                        {onEdit && <td className="tw-sprite-variables__actions-cell">
                            {onOpenFunction && <div className="tw-sprite-variables__actions">
                                <button type="button" className="tw-sprite-variables__action" disabled={!editable}
                                    title={labels.openConstantTitle.replace('%1', constant.name)}
                                    onClick={() => onOpenFunction(constant.targetId, constant.blockId)}>{labels.openConstant}</button>
                            </div>}
                        </td>}
                    </tr>;
                    const list = isList(value);
                    const inUse = referenceCount(variable) > 0;
                    const monitorLabel = (clone ? labels.showOriginalOnStage : labels.showOnStage).replace('%1', variableName(variable));
                    const panelLabel = (clone ? labels.showOriginalInPanel : labels.showInPanel).replace('%1', variableName(variable));
                    return <tr key={variable.id}>
                        {showPanels && <td className="tw-sprite-variables__monitor">
                            {variable.panel && <input type="checkbox" data-variable-panel=""
                                aria-label={panelLabel} title={panelLabel}
                                checked={variable.panel.visible} disabled={!editable}
                                onChange={event => variable.panel.setVisible(event.currentTarget.checked)} />}
                        </td>}
                        {showMonitors && <td className="tw-sprite-variables__monitor">
                            {variable.monitor && <input type="checkbox"
                                aria-label={monitorLabel} title={monitorLabel}
                                checked={variable.monitor.visible} disabled={!editable}
                                onChange={event => variable.monitor.setVisible(event.currentTarget.checked)} />}
                        </td>}
                        <td className="tw-sprite-variables__type-cell">
                            {list ? labels.list : labels.variable}
                        </td>
                        <th scope="row">
                            {variableName(variable)}
                            {variable.isCloud && <> <span className="tw-sprite-variables__cloud" role="img"
                                aria-label={labels.cloudVariable} title={labels.cloudVariable}>☁︎</span></>}
                            {onEdit && !list && <button type="button" className="tw-pane-name-edit" disabled={!editable}
                                aria-label={labels.rename} title={labels.rename}
                                onClick={() => start({type: 'rename', id: variable.id, name: variableName(variable)})}>
                                <PenIcon /></button>}
                            {variable.scope && <span className="tw-sprite-variables__scope">{labels[variable.scope]}</span>}
                        </th>
                        <td>{list ? <ListPreview id={variable.id} value={value} editable={editable} labels={labels}
                            onEdit={() => setListId(variable.id)} /> :
                            <VariableField variable={{...variable, value}} editable={editable} onWrite={onWrite} />}</td>
                        {showAccesses && (['read', 'write'] as const).map(access => {
                            const counts = variable.accesses;
                            return <td key={access} className="tw-sprite-variables__references">
                                {counts && (editable ? <a href="#" className="tw-sprite-variables__reference-link"
                                    aria-label={`${variableName(variable)}: ${labels[access]} ${counts[access]}`}
                                    onClick={event => {
                                        event.preventDefault();
                                        counts.open(access);
                                    }}>{counts[access]}</a> : counts[access])}
                            </td>;
                        })}
                        {onEdit && <td className="tw-sprite-variables__actions-cell">
                            {!list && <div className="tw-sprite-variables__actions">
                                <button type="button" className="tw-sprite-variables__action tw-sprite-variables__action--delete"
                                    disabled={!editable || inUse} title={inUse ? labels.inUse : undefined}
                                    onClick={() => start({type: 'delete', id: variable.id})}>
                                    <TrashIcon />{labels.delete}
                                </button>
                            </div>}
                        </td>}
                    </tr>;
                })}</tbody>
            </table> : <p>{labels.emptyVariables}</p>}
            {/* The add button closes the sprite or global variables, before the temporary variables. */}
            {onEdit && <button type="button" className="tw-sprite-variables__add" disabled={!editable}
                onClick={() => start({type: 'create', name: ''})}>
                <span className="tw-sprite-variables__add-icon"><PlusIcon /></span>
                <span className="tw-sprite-variables__add-label">{global ? labels.addGlobal : labels.addSprite}</span>
            </button>}
            {temporaryVariables && <>
                {temporaryVariables.thread &&
                <TemporaryVariableSection scope="thread" variables={temporaryVariables.thread}
                    paused={temporaryVariables.paused} labels={labels} locale={locale} collator={collator}
                    onOpenFunction={editable ? onOpenFunction : undefined} getBlockImage={getBlockImage} />}
                {temporaryVariables.runtime &&<TemporaryVariableSection scope="runtime"
                    variables={temporaryVariables.runtime} paused={temporaryVariables.paused}
                    labels={labels} locale={locale} collator={collator} onOpenFunction={editable ? onOpenFunction : undefined}
                    getBlockImage={getBlockImage} />}
                {temporaryVariables.extensions?.map(group => <ExtensionVariableSection key={group.id} group={group}
                    paused={temporaryVariables.paused} labels={labels} collator={collator} />)}
            </>}
        </div>
        {editable && action && <VariableDialog key={action.type === 'create' ? 'create' : action.type + action.id}
            action={action} labels={labels} error={error} clone={clone} global={global} onSubmit={submit}
            onClose={() => start(null)} onClearError={() => setError(undefined)}
            targetName={selected ? variableName(selected) : ''} />}
        {editable && activeList && listValue &&
            <ListValueDialog key={activeList.id} name={variableName(activeList)} value={listValue} labels={labels}
                onClose={() => setListId(null)} onSave={items => {
                    if (items.length !== listValue.length || items.some((item, index) => !Object.is(item, listValue[index]))) {
                        onWrite(activeList.id, items);
                    }
                    setListId(null);
                }} />}
    </section>;
}

export function SpriteAssetPane(props: SpriteAssetPaneProps) {
    return props.kind === 'variables' ? <VariablePane {...props} /> : <MediaPane {...props} />;
}
