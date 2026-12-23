/** Optional observation of one named value on one target. No project serialization. */
type Target = {
    variables?: Record<string, {value: unknown}>;
    id: string; isStage?: boolean; isOriginal?: boolean; getName(): string;
    blocks: {getBlock(id: string): Block; getScripts(): string[]};
    getCurrentCostume?(): {asset?: CostumeAsset} | undefined;
};
type CostumeAsset = {encodeDataURI?(): string};
type Block = {id: string; opcode: string; next?: string; inputs: Record<string, {block?: string}>;
    fields: Record<string, {value: unknown}>};
type Comparison = {targetId: string; name: string; threadId: string; blockId?: string; cloneId?: string};
type Session = {
    emit(header: Comparison & {op: 'compare'}): void;
    subscribe(filter: {targetId: string; name: string}, listener: (event: unknown) => void): () => void;
    stop(): void;
};
type HistoryBuffer = {append(event: unknown, elapsed: number): void};
type Observer = {
    listObservationCandidates?(target: Target): readonly {
        reference: {namespace: string; kind: string; scope: string; name: string};
        observable: boolean;
    }[];
    getInfo(): {id: string};
    observe(target: Target, scope: {targetId: string}, session: Session): () => void;
};
type API = {extensions: {register(extension: Observer): unknown}};
type Bounds = {low: number; mid: number; high: number} | {end: number};
type Runtime = {
    renderer?: {
        addOverlay(element: HTMLElement, mode: 'scale-centered'): unknown;
        removeOverlay(element: HTMLElement): void;
        getNativeSize?(): number[];
    };
    targets: Target[];
    on(event: string, handler: (event?: Comparison) => void): void;
    off(event: string, handler: (event?: Comparison) => void): void;
};
type VM = {
    runtime: Runtime;
    editingTarget?: Target;
    extensionManager: {
        isExtensionLoaded(id: string): boolean;
        getExtensionServicePort?(): {get(name: string): Observer};
        _loadedExtensions?: Map<string, string>;
    };
    on(event: string, handler: (api: API) => void): void;
    off(event: string, handler: (api: API) => void): void;
};
type Mode = 'tab' | 'window' | 'drawer';
type Reveal = {mode: Mode | 'standalone'; fallback?: boolean; besideStage?: boolean};
interface Ports {
    panel?(options: {id: string; title: string; content: HTMLElement; japanese: boolean; avoidStage?: boolean; onClose(): void}):
        {show(mode?: Mode, report?: (result: Reveal) => void): void; close(): void; dispose(): void};
    notify?(text: string, japanese: boolean): void;
    createHistory(options: {limit: number}): HistoryBuffer;
    TraceSession: new (id: string) => Session;
    mountPlayback(host: HTMLElement, japanese: boolean, actions: {
        renderer?: Runtime['renderer'];
        bounds?(event: object): Bounds | undefined;
        names?(): string[];
        hosted?: boolean; select(id: string): void; start(name: string, limit: number): void; stop(): void;
        clear(): void; close(): void; highlight(id?: string): boolean;
    }): {
        configure(items: {id: string; label: string; icon(): string | undefined}[], id: string, names: string[]): void;
        update(state: {history: HistoryBuffer; active: boolean; waiting: boolean; available: boolean; elapsed: number}): void;
        suspend?(): void;
        dispose(): void;
    };
    workspace(): {getBlockById(id: string): {getSvgRoot(): SVGElement} | null};
}
const extensionId = 'kubohiroyastructureddata';
const hosts = new WeakMap<Document, (id?: string, mode?: Mode, name?: string) => void>();
const candidates = new WeakMap<Document, (targetId?: string) => {id: string; names: string[]} | undefined>();
export const observationCandidates = (doc: Document, targetId?: string) => candidates.get(doc)?.(targetId);
export const historyTitle = (locale: string) => /^ja/.test(locale) ? 'データ構造の観察' : 'Data Structure Inspector';
export const openHistory = (doc: Document, id?: string, mode?: Mode, name?: string) =>
    hosts.get(doc)?.(id, mode, name);
export const openInspector = (doc: Document, mode: Mode) => openHistory(doc, undefined, mode);
export const hasHistory = (doc: Document) => hosts.has(doc);

/** A disabled host must still acknowledge a lesson's explicit observation action. */
export function connectUnavailableObservation(runtime: Pick<Runtime, 'on' | 'off'> | undefined,
    doc: Document, notify: Ports['notify'], search?: string) {
    const unavailable = () => {
        const locale = new URLSearchParams(search ?? doc.defaultView?.location.search).get('lang') ||
            doc.documentElement.lang || doc.defaultView?.navigator.language || 'en';
        const ja = /^ja/.test(locale);
        notify?.(ja ? 'このEditorでは観察機能を利用できません。対応するEditorで作品を開いてください。' :
            'Observation is unavailable in this editor. Open the project in an editor with the inspector enabled.', ja);
    };
    runtime?.on?.('TW_INSPECT_DATA', unavailable);
    return () => runtime?.off?.('TW_INSPECT_DATA', unavailable);
}

const thumbnails = new WeakMap<CostumeAsset, string>();

/** The costume or backdrop on show now, as the sprite tabs show it. */
function thumbnailOf(target: Target) {
    try {
        const asset = target.getCurrentCostume?.()?.asset;
        if (!asset?.encodeDataURI) return undefined;
        const image = thumbnails.get(asset) ?? asset.encodeDataURI();
        thumbnails.set(asset, image);
        return image;
    } catch {
        // An unavailable costume must not prevent choosing the target.
        return undefined;
    }
}

// Only inspect literal block inputs. Never invoke a reporter to discover names.
function namesOf(target?: Target) {
    if (!target) return [];
    const blocks = target.blocks;
    const todo = [...blocks.getScripts()];
    const seen = new Set<string>();
    const names = new Set<string>();
    while (todo.length) {
        const id = todo.pop();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const block = blocks.getBlock(id);
        if (!block) continue;
        const input = block.inputs.NAME?.block;
        if (input && block.opcode.startsWith(extensionId + '_')) {
            const literal = blocks.getBlock(input);
            const value = literal?.fields.TEXT?.value;
            if (literal?.opcode === 'text' && typeof value === 'string' && value.trim()) names.add(value.trim());
        }
        if (block.next) todo.push(block.next);
        for (const child of Object.values(block.inputs)) if (child.block) todo.push(child.block);
    }
    return [...names];
}

export function connectOperationHistory(vm: VM, doc: Document, ports: Ports) {
    const runtime = vm.runtime;
    const win = doc?.defaultView!;
    if (!win || !runtime?.on || !vm.on) return () => {};
    let provider: WeakRef<Observer> | undefined;
    let view: ReturnType<Ports['mountPlayback']> | undefined;
    let host: HTMLElement | undefined;
    let panel: ReturnType<NonNullable<Ports['panel']>> | undefined;
    let closed = false;
    let selected: Target | undefined;
    let history = ports.createHistory({limit: 0});
    let session: Session | undefined;
    // Template exercises reserve these local IDs. Snapshot only numeric limits,
    // synchronously with the access. Evicted events retain no extra references.
    const ranges = new WeakMap<object, Bounds>();
    function remember(event: unknown) {
        const vars = selected?.variables;
        if (!vars || !armed?.limit || !event || typeof event !== 'object' ||
            !('op' in event) || !['read','swap'].includes(String(event.op))) return;
        const index = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
        const low = vars.lab_lo?.value;
        const high = vars.lab_hi?.value;
        const mid = vars.lab_mid?.value;
        const end = vars.lab_end?.value;
        if (index(low) && index(mid) && index(high) && low <= mid && mid <= high) {
            ranges.set(event, {low, mid, high});
        } else if (index(end)) {
            ranges.set(event, {end});
        }
    }
    let detach: (() => void) | undefined;
    let armed: {name: string; limit: number} | undefined;
    let started = 0, elapsed = 0, run = 0, pending = 0;
    let marked: SVGElement | undefined;
    let unavailable = false;
    const lookup = () => {
        const manager = vm.extensionManager;
        if (!manager?.isExtensionLoaded(extensionId)) return;
        const service = manager._loadedExtensions?.get(extensionId);
        return (service && manager.getExtensionServicePort?.().get(service)) || provider?.deref();
    };
    const availableNames = (target?: Target) => {
        if (!target) return [];
        const names = new Set(namesOf(target));
        try {
            const items = lookup()?.listObservationCandidates?.(target);
            if (Array.isArray(items)) for (const item of items) {
                const ref = item?.reference;
                if (item?.observable === true && ref?.namespace === 'structured' && ref.kind === 'structured' &&
                    ref.scope === 'target' && typeof ref.name === 'string' && ref.name.trim()) names.add(ref.name);
            }
        } catch {
            // A missing or unloading extension must not prevent manual entry.
        }
        return [...names];
    };
    // Legacy unsandboxed extensions register on the VM's per-load Scratch API.
    // Preserve the register result and keep no strong reference to an old service.
    const capture = (api: API) => {
        const extensions = api.extensions;
        const register = extensions?.register;
        if (!register || Object.isFrozen(extensions)) return;
        const wrap = function (this: API['extensions'], extension: Observer) {
            const result = register.call(this, extension);
            try {
                if (typeof extension?.observe === 'function' && extension.getInfo().id === extensionId) {
                    provider = new WeakRef(extension);
                    unavailable = false;
                }
            } catch { /* The VM owns registration and validation. */ }
            return result;
        };
        try { extensions.register = wrap; } catch { /* A read-only API requires the service port. */ }
    };
    const highlight = (id?: string) => {
        const block = !closed && id && selected === vm.editingTarget && selected?.blocks.getBlock(id);
        const node = block && ports.workspace()?.getBlockById(id)?.getSvgRoot();
        if (marked !== node) {
            marked?.removeAttribute('data-tw-history');
            marked = node || undefined;
            marked?.setAttribute('data-tw-history', 'active');
        }
        return Boolean(marked);
    };
    const render = () => {
        if (!view || closed) return;
        view.update({history, active: Boolean(armed), waiting: Boolean(armed && !session), available: !unavailable && Boolean(lookup()?.observe), elapsed});
    };
    const schedule = () => {
        if (!view || pending) return;
        pending = win.requestAnimationFrame(() => {pending = 0; render();});
    };
    // An explicit lesson marker is independent of VM compiler optimizations.
    const compare = (event?: Comparison) => {
        if (!event || !armed || event.targetId !== selected?.id || event.name !== armed.name ||
            event.cloneId !== undefined || typeof event.threadId !== 'string') return;
        const {targetId, name, threadId, blockId} = event;
        session?.emit({op: 'compare', targetId, name, threadId, blockId});
    };
    const disconnect = () => {
        runtime.off('TW_ALGORITHM_COMPARE', compare);
        session?.stop();
        session = undefined;
        detach?.();
        detach = undefined;
    };
    function stop() {
        view?.suspend?.();
        armed = undefined;
        disconnect();
        render();
    }
    function clear() {
        history = ports.createHistory({limit: 0});
        elapsed = 0;
        stop();
    }
    function suspend() {
        closed = true;
        stop();
        highlight();
    }
    function close() {
        panel?.dispose();
        panel = undefined;
        view?.dispose();
        view = undefined;
        if (pending) win.cancelAnimationFrame(pending);
        pending = 0;
        selected = undefined;
        highlight();
        clear();
        host = undefined;
    }
    function select(id: string | undefined, name?: string) {
        host?.shadowRoot?.getElementById('lesson-focus')?.remove();
        clear();
        const targets = runtime.targets.filter(target => target.isOriginal !== false);
        selected = targets.find(target => target.id === id) || targets[0];
        const names = availableNames(selected);
        view?.configure(targets.map(t => ({id: t.id, label: t.getName(), icon: () => thumbnailOf(t)})), selected?.id || '', name ? [name, ...names.filter(n => n !== name)] : names);
        render();
    }
    function begin() {
        disconnect();
        if (!armed || !selected) return;
        history = ports.createHistory({limit: armed.limit});
        elapsed = 0;
        started = win.performance.now();
        const scope = {targetId: selected.id};
        const current = new ports.TraceSession('editor-' + ++run);
        session = current;
        current.subscribe({...scope, name: armed.name}, event => {
            elapsed = win.performance.now() - started;
            remember(event);
            history.append(event, elapsed);
            schedule();
        });
        try {
            const source = lookup();
            if (!source) throw Error();
            detach = source.observe(selected, scope, current);
            runtime.on('TW_ALGORITHM_COMPARE', compare);
        } catch {
            unavailable = true;
            stop();
        }
        schedule();
    }
    const start = (name: string, limit: number) => {
        if (!name || !selected) return;
        armed = {name, limit};
        begin();
        render();
    };
    const open = (id?: string, mode?: Mode, name?: string, report?: (result: Reveal) => void) => {
        closed = false;
        const targetId = id || vm.editingTarget?.id;
        if (!view) {
            host = doc.createElement('div');
            host.id = 'tw-operation-history';
            const locale = new URLSearchParams(win.location.search).get('lang') || doc.documentElement.lang || win.navigator.language;
            panel = ports.panel?.({id: 'data-inspector', content: host, title: historyTitle(locale),
                japanese: /^ja/.test(locale), avoidStage: true, onClose: suspend});
            view = ports.mountPlayback(host, /^ja/.test(locale), {start, stop, clear,
                ...(runtime.renderer?.addOverlay && runtime.renderer.removeOverlay ? {renderer: runtime.renderer} : {}),
                bounds: event => ranges.get(event),
                names: () => availableNames(selected),
                hosted: Boolean(panel), close: () => panel ? panel.close() : close(), select, highlight});
            if (!panel) doc.body.append(host);
            select(targetId, name);
        } else if ((id && id !== selected?.id) || (name && name !== host?.shadowRoot?.querySelector<HTMLInputElement>('#name')?.value)) {
            select(targetId, name);
        }
        const focus = () => host?.shadowRoot?.querySelector<HTMLElement>('#target')?.focus();
        if (panel) panel.show(mode, result => {focus(); report?.(result);});
        else {focus(); report?.({mode:'standalone'});}
        render();
    };
    // The lesson suggests a selection. Only the learner may replace a session.
    const inspect = (request: unknown) => {
        const ja = /^ja/.test(new URLSearchParams(win.location.search).get('lang') ||
            doc.documentElement.lang || win.navigator.language);
        const notify = (jp: string, en: string) => ports.notify?.(ja ? jp : en, ja);
        const invalid = () => notify('教材の観察指定を確認できませんでした。コードメニューから手動で開けます。',
            'The lesson observation request is invalid. Open the inspector manually from Code.');
        if (!request || typeof request !== 'object') return invalid();
        if (Object.keys(request).some(k => !['target', 'name', 'view', 'tab', 'focus'].includes(k))) return invalid();
        const {target, name, view: display, tab, focus} = request as Record<string, unknown>;
        if (typeof target !== 'string' || typeof name !== 'string' || !name.trim() ||
            (display !== 'auto' && display !== 'array') || (tab !== 'events' && tab !== 'values' && tab !== 'stats')) return invalid();
        const matches = runtime.targets.filter(t => t.isOriginal !== false &&
            (target === '@stage' ? t.isStage : !t.isStage && t.getName() === target));
        const item = matches[0];
        if (matches.length !== 1 || !item || !availableNames(item).includes(name)) {
            return notify('教材の観察対象が見つかりません。作品とデータ名を確認してください。',
                'The lesson observation target was not found. Check the project and data name.');
        }
        const ops = new Map([['read','読取'], ['write','書込'], ['swap','交換'], ['insert','挿入'],
            ['delete','削除'], ['compare','明示比較']]);
        let cue: string;
        if (typeof focus === 'string' && ops.has(focus)) cue = ja ? ops.get(focus)! : focus;
        else {
            if (!focus || typeof focus !== 'object') return invalid();
            const {from, to} = focus as {from: number; to: number};
            if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from) return invalid();
            cue = ja ? from + '〜' + to + '件目' : 'steps ' + from + '–' + to;
        }
        const old = host?.shadowRoot?.querySelector<HTMLInputElement>('#name')?.value;
        if (view && (selected !== item || old !== name) && !win.confirm(ja ?
            '観察対象を変更すると現在の記録が終了し、履歴が消えます。切り替えますか？' :
            'Switch targets? This stops recording and clears the current history.')) {
            return notify('観察対象の切り替えを取り消しました。既存の記録は保持されています。',
                'Observation target switch cancelled. The existing recording is unchanged.');
        }
        // First lesson launch uses the split tab, keeping the stage and code visible.
        // Respect a saved drawer/tab choice or reveal a live popup; never reopen a closed popup from a lesson.
        let mode: Mode | undefined;
        if (!host || closed) {
            mode = 'tab';
            try {
                if (win.localStorage.getItem('tw-plus.panel.data-inspector') === 'drawer') mode = 'drawer';
            } catch { /* storage unavailable */ }
        }
        const label = (item.isStage ? (ja ? 'ステージ' : 'Stage') : item.getName()) + ' / ' + name;
        const announced = (result: Reveal) => {
            const location = result.mode === 'tab' ? (ja ? 'Editorの分割タブ' : 'an editor split tab') :
                result.mode === 'window' ? (ja ? '別ウィンドウ' : 'a separate window') :
                result.mode === 'drawer' ? (result.besideStage ? (ja ? 'ステージ横の引き出し' : 'the drawer beside the stage') :
                    (ja ? '引き出し（会話と重なるときは「隠す」またはレイアウトを選択）' :
                        'the drawer (hide it or change the layout if it covers the lesson)')) :
                (ja ? '観察パネル' : 'the inspector');
            const prefix = result.fallback ? (ja ? '指定の表示先を開けなかったため、' : 'Requested layout unavailable; ') : '';
            const unavailableMessage = !lookup()?.observe || unavailable ? (ja ? ' 観察機能はまだ利用できません。' :
                ' The observation service is not available yet.') : '';
            ports.notify?.(prefix + (ja ? location + 'に「データ構造の観察」を開きました：' : 'Opened Data Structure Inspector in ' + location + ': ') +
                label + unavailableMessage, ja);
        };
        open(item.id, mode, name, announced);
        const root = host?.shadowRoot;
        const button = root?.getElementById('tab-' + tab);
        if (!root || !button) return;
        button.click();
        const hint = root.getElementById('lesson-focus') || doc.createElement('small');
        hint.id = 'lesson-focus';
        hint.setAttribute('role', 'status');
        hint.textContent = (ja ? '教材から開きました：' : 'Opened from the lesson: ') + label + ' · ' +
            (display === 'array' ? (ja ? '配列 · ' : 'Array · ') : '') +
            (ja ? '注目する操作　' : 'Look for ') + cue;
        button.parentElement?.before(hint);
    };
    const projectStart = () => {
        if (!view) return;
        if (armed) begin();
        else clear();
    };
    const targetsChanged = () => {
        if (selected && !runtime.targets.includes(selected)) close();
    };
    const listeners = {
        TW_INSPECT_DATA: inspect,
        PROJECT_START: projectStart, PROJECT_STOP_ALL: () => { disconnect(); schedule(); }, PROJECT_LOADED: close,
        TARGETS_UPDATE: () => { targetsChanged(); schedule(); }, EXTENSION_ADDED: schedule, RUNTIME_DISPOSED: close
    };
    const style = doc.createElement('style');
    style.textContent = '[data-tw-history="active"] > .blocklyPath{stroke:#ffad00!important;stroke-width:4px!important;filter:drop-shadow(0 0 3px #713d00)}';
    doc.head.append(style);
    vm.on('CREATE_UNSANDBOXED_EXTENSION_API', capture);
    for (const [event, handler] of Object.entries(listeners)) runtime.on(event, handler);
    hosts.set(doc, open);
    candidates.set(doc, id => {
        const target = runtime.targets.find(t => id ? t.id === id : t.isStage);
        if (!target || target.isOriginal === false) return;
        return {id: target.id, names: availableNames(target)};
    });
    win.addEventListener('pagehide', dispose);
    function dispose() {
        if (hosts.get(doc) === open) {
            hosts.delete(doc);
            candidates.delete(doc);
        }
        win.removeEventListener('pagehide', dispose);
        vm.off('CREATE_UNSANDBOXED_EXTENSION_API', capture);
        for (const [event, handler] of Object.entries(listeners)) runtime.off(event, handler);
        style.remove();
        close();
    }
    return dispose;
}
