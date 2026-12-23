import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {observationCandidates, connectOperationHistory, connectUnavailableObservation, hasHistory, openHistory} from '../dist/operation-history.js';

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

test('a hosted close suspends playback and preserves only the current project history', () => {
    const {window} = new JSDOM('<body/>', {pretendToBeVisual: true});
    const doc = window.document;
    const target = {id: 'a', getName: () => 'A', blocks: {getScripts: () => []}};
    const runtime = Object.assign(new EventEmitter(), {targets: [target]});
    const vm = Object.assign(new EventEmitter(), {runtime, editingTarget: target});
    let state, close, suspended = 0, mounts = 0;
    const dispose = connectOperationHistory(vm, doc, {
        createHistory: () => ({}), workspace: () => null,
        panel({onClose}) {
            close = onClose;
            return {show() {}, close, dispose() {}};
        },
        mountPlayback() {
            mounts++;
            return {configure() {}, update(s) {state = s;}, suspend() {suspended++;}, dispose() {}};
        }
    });
    openHistory(doc, 'a', 'drawer');
    const original = state.history;
    const before = suspended;
    openHistory(doc, 'a', 'window');
    assert.equal(suspended, before);
    close();
    openHistory(doc, 'a', 'tab');
    assert.equal(mounts, 1);
    assert.equal(suspended, before + 1);
    assert.equal(state.active, false);
    assert.equal(state.history, original);
    runtime.emit('PROJECT_LOADED');
    openHistory(doc);
    assert.equal(mounts, 2);
    assert.notEqual(state.history, original);
    dispose();
    window.close();
});

test('refresh target-local metadata without starting a recording or evaluating reporters', () => {
    const {window} = new JSDOM('<body/>', {pretendToBeVisual: true});
    const doc = window.document;
    const targets = ['a','b'].map(id => ({id, getName: () => id, blocks: {getScripts: () => []}}));
    const runtime = Object.assign(new EventEmitter(), {targets});
    let ui, names, watches = 0;
    const candidate = name => ({observable: true, reference: {name, namespace: 'structured', kind: 'structured', scope: 'target'}});
    const observer = {observe() { watches++; }, listObservationCandidates: t => [
        candidate(t.id), candidate('shared'), candidate('shared'), {...candidate('hidden'), observable: false},
        null, {observable: true, reference: {name: 'other', scope: 'project'}}
    ]};
    const vm = Object.assign(new EventEmitter(), {runtime, editingTarget: targets[0],
        extensionManager: {isExtensionLoaded: () => true, _loadedExtensions: new Map([['kubohiroyastructureddata','svc']]),
            getExtensionServicePort: () => new Map([['svc', observer]])}});
    const dispose = connectOperationHistory(vm, doc, {
        createHistory: () => ({}), workspace: () => null,
        mountPlayback(host, ja, actions) {
            ui = actions;
            return {configure(items, id, ns) { names = ns; }, update() {}, dispose() { host.remove(); }};
        }
    });
    openHistory(doc, 'a');
    assert.deepEqual(names, ['a','shared']);
    assert.deepEqual(observationCandidates(doc, 'b').names, ['b','shared']);
    ui.select('b');
    assert.deepEqual(names, ['b','shared']);
    observer.listObservationCandidates = () => [candidate('new')];
    assert.deepEqual(ui.names(), ['new']);
    observer.listObservationCandidates = () => { throw Error('unloaded'); };
    assert.deepEqual(ui.names(), []);
    assert.equal(watches, 0);
    dispose();
    window.close();
});

test('lesson activation is scoped, optional and never silently replaces a recording', () => {
    const {window} = new JSDOM('<body/>', {url:'https://example.org/?lang=en',pretendToBeVisual:true});
    const doc=window.document;
    const targets=['Practice','Other'].map(id=>({id,getName:()=>id,blocks:{getScripts:()=>[]}}));
    const runtime=Object.assign(new EventEmitter(),{targets});
    const calls=[];
    let ui, state, root;
    const ext={
        listObservationCandidates:()=>[{observable:true,reference:{name:'numbers',namespace:'structured',kind:'structured',scope:'target'}}],
        observe(t){calls.push(t.id);return ()=>calls.push('off')}
    };
    const vm=Object.assign(new EventEmitter(),{runtime,editingTarget:targets[1],
        extensionManager:{isExtensionLoaded:()=>true,_loadedExtensions:new Map([['kubohiroyastructureddata','svc']]),
            getExtensionServicePort:()=>new Map([['svc',ext]])}});
    const modes=[], notices=[];
    window.localStorage.setItem('tw-plus.panel.data-inspector','window');
    const dispose=connectOperationHistory(vm,doc,{
        createHistory:()=>({}),workspace:()=>null,TraceSession:class{subscribe(){}stop(){}},
        notify(text){notices.push(text)},
        panel({content}){doc.body.append(content);return {show(mode,report){modes.push(mode);report?.({mode:mode??'tab'})},dispose(){}}},
        mountPlayback(host,ja,actions){
            ui=actions;
            root=host.attachShadow({mode:'open'});
            root.innerHTML='<input id="name"><nav><button id="tab-events"></button></nav>';
            return {configure(items,id,names){root.querySelector('input').value=names[0]},
                update(next){state=next},dispose(){host.remove()}};
        }
    });
    const request=extra=>runtime.emit('TW_INSPECT_DATA',{target:'Practice',name:'numbers',view:'array',
        tab:'events',focus:{from:2,to:4},...extra});
    for(const extra of [{target:'Missing'},{name:'unknown'},{tab:'bogus'},{focus:{from:5,to:1}},{record:true}])request(extra);
    assert.deepEqual(modes,[]);
    request();
    assert.deepEqual(modes,['tab']);
    assert.match(notices[0],/not found/);
    assert.match(notices.at(-1),/editor split tab.*Practice \/ numbers/);
    assert.equal(root.getElementById('name').value,'numbers');
    assert.match(root.getElementById('lesson-focus').textContent,/Opened from the lesson: Practice \/ numbers.*2–4/);
    assert.deepEqual(calls,[]);
    ui.start('numbers',100);
    const original=state.history;
    request({focus:'read'});
    window.confirm=()=>false;
    request({target:'Other'});
    assert.equal(state.history,original);
    assert.equal(state.active,true);
    assert.deepEqual(calls,['Practice']);
    assert.match(notices.at(-1),/cancelled.*unchanged/);
    window.confirm=()=>true;
    request({target:'Other'});
    assert.deepEqual(calls,['Practice','off']);
    assert.equal(state.active,false);
    dispose();
    assert.equal(runtime.listenerCount('TW_INSPECT_DATA'),0);
    window.close();
});

test('the stage reads bounds at access time and closes with its project', () => {
    const {window} = new JSDOM('<body/>', {pretendToBeVisual: true});
    const target = {id: 'a', getName: () => 'A', blocks: {getScripts: () => []},
        variables: {lab_lo:{value:0},lab_mid:{value:3},lab_hi:{value:7}}};
    const renderer = {addOverlay() {}, removeOverlay() {}};
    const runtime = Object.assign(new EventEmitter(), {targets:[target],renderer});
    const vm = Object.assign(new EventEmitter(), {runtime, editingTarget:target,
        extensionManager: {isExtensionLoaded: () => true}});
    let ui, send, disposed = false;
    const dispose = connectOperationHistory(vm, window.document, {
        createHistory: () => ({append(){}}), workspace: () => null,
        TraceSession: class {
            subscribe(scope, listener) {send = listener;}
            stop() {}
        },
        mountPlayback(host, ja, actions) {
            ui = actions;
            return {configure(){}, update(){}, dispose(){disposed = true;host.remove();}};
        }
    });
    const api = {extensions:{register(){}}};
    vm.emit('CREATE_UNSANDBOXED_EXTENSION_API',api);
    api.extensions.register({getInfo:()=>({id:'kubohiroyastructureddata'}),observe:()=>()=>{}});
    openHistory(window.document,'a');
    assert.equal(ui.renderer,renderer);
    ui.start('numbers',100);
    const event = {op:'read'};
    send(event);
    target.variables.lab_lo.value=4;
    assert.deepEqual(ui.bounds(event),{low:0,mid:3,high:7});
    assert.equal(ui.bounds({op:'read'}),undefined);
    runtime.emit('PROJECT_LOADED');
    assert.equal(disposed,true);
    dispose();
});

test('a valid lesson opens the inspector even before its observer is available', () => {
    const {window} = new JSDOM('<body/>', {url:'https://example.org/?lang=ja',pretendToBeVisual:true});
    const doc=window.document;
    const blocks = {
        a: {id:'a',opcode:'kubohiroyastructureddata_parseJson',inputs:{NAME:{block:'n'}},fields:{}},
        n: {id:'n',opcode:'text',inputs:{},fields:{TEXT:{value:'数列'}}}
    };
    const target={id:'practice',getName:()=> '実習',blocks:{
        getScripts:()=>['a'],getBlock:id=>blocks[id]}};
    const runtime=Object.assign(new EventEmitter(),{targets:[target]});
    const vm=Object.assign(new EventEmitter(),{runtime,editingTarget:target,
        extensionManager:{isExtensionLoaded:()=>false}});
    let configuration,state,root;
    const modes=[],notices=[];
    // An existing explicit drawer preference is respected.
    window.localStorage.setItem('tw-plus.panel.data-inspector','drawer');
    const dispose=connectOperationHistory(vm,doc,{
        createHistory:()=>({}),workspace:()=>null,notify(text){notices.push(text)},
        panel({content,avoidStage}){assert.equal(avoidStage,true);doc.body.append(content);return {show(mode,report){modes.push(mode);report?.({mode,besideStage:true})},dispose(){}}},
        mountPlayback(host){
            root=host.attachShadow({mode:'open'});
            root.innerHTML='<input id="name"><nav><button id="tab-values"></button></nav>';
            return {configure(items,id,names){configuration={id,names}},update(next){state=next},dispose(){host.remove()}};
        }
    });
    runtime.emit('TW_INSPECT_DATA',{target:'実習',name:'数列',view:'array',tab:'values',focus:'read'});
    assert.deepEqual(modes,['drawer']);
    assert.deepEqual(configuration,{id:'practice',names:['数列']});
    assert.equal(state.available,false);
    assert.match(notices.at(-1),/ステージ横の引き出し.*実習 \/ 数列.*利用できません/);
    assert.equal(state.active,false);
    assert.match(root.getElementById('lesson-focus').textContent,/教材から開きました：実習 \/ 数列/);
    dispose();
    window.close();
});


test('disabled inspector acknowledges explicit lesson actions in both languages and disconnects cleanly', () => {
    for (const lang of ['ja', 'en']) {
        const {window} = new JSDOM('<body/>');
        const runtime = new EventEmitter(), notices = [];
        const dispose = connectUnavailableObservation(runtime, window.document,
            (message, japanese) => notices.push({message, japanese}), '?lang=' + lang + '&twPlusHistory=0');
        assert.equal(notices.length, 0);
        runtime.emit('TW_INSPECT_DATA');
        assert.equal(notices.length, 1);
        assert.equal(notices[0].japanese, lang === 'ja');
        assert.match(notices[0].message, lang === 'ja' ? /観察機能を利用できません/ : /Observation is unavailable/);
        assert.equal(hasHistory(window.document), false);
        dispose();
        runtime.emit('TW_INSPECT_DATA');
        assert.equal(notices.length, 1);
        window.close();
    }
});

test('the target list offers the costume or backdrop on show, read again on each use', () => {
    const {window} = new JSDOM('<body/>', {pretendToBeVisual: true});
    const doc = window.document;
    let encoded = 0, current = 'red';
    const assets = Object.fromEntries(['red', 'green'].map(name => [name, {encodeDataURI: () => {encoded++; return 'data:' + name;}}]));
    const target = (id, extra) => ({id, getName: () => id, blocks: {getScripts: () => []}, ...extra});
    const targets = [target('stage', {isStage: true, getCurrentCostume: () => ({asset: {encodeDataURI: () => 'data:backdrop'}})}),
        target('pura', {getCurrentCostume: () => ({asset: assets[current]})}),
        target('broken', {getCurrentCostume() {throw new Error('not loaded');}}), target('plain', {})];
    const runtime = Object.assign(new EventEmitter(), {targets});
    const vm = Object.assign(new EventEmitter(), {runtime, editingTarget: targets[1]});
    let items;
    const dispose = connectOperationHistory(vm, doc, {
        createHistory: () => ({}), workspace: () => null, TraceSession: class {},
        mountPlayback: host => ({configure(next) {items = next;}, update() {}, dispose() {host.remove();}})
    });
    openHistory(doc);
    const icons = () => items.map(item => item.icon());
    assert.deepEqual(items.map(item => item.label), ['stage', 'pura', 'broken', 'plain']);
    assert.deepEqual(icons(), ['data:backdrop', 'data:red', undefined, undefined]);
    current = 'green';
    assert.equal(icons()[1], 'data:green');
    icons();
    assert.equal(encoded, 2);
    dispose();
    window.close();
});
