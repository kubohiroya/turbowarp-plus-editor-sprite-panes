import type {CallGraphDirection, FunctionOrder, SpriteFunction} from './sprite-function-pane.tsx';
import type {MessageCallGraphScript} from './message-call-graph.ts';

/** Spell a function the way its block reads: `jump %s times` with `height` becomes `jump (height) times`. */
export function functionLabel({proccode, argumentNames}: Pick<SpriteFunction, 'proccode' | 'argumentNames'>) {
    let index = 0;
    return proccode.replace(/%([snb])/g, (_match, type: string) => {
        const name = argumentNames[index++] ?? '';
        return type === 'b' ? `<${name}>` : `(${name})`;
    }).replace(/\s+/g, ' ').trim();
}

// Use the same tolerance as the script layout view, so the orders match its Z and N layouts.
const alignmentTolerance = 24;

/**
 * Order functions by name, or by where their definitions sit: Z reads rows from left to right,
 * N reads columns from top to bottom.
 */
export function orderFunctions<T extends Pick<SpriteFunction, 'id' | 'proccode' | 'argumentNames' | 'x' | 'y'>>(
    functions: readonly T[], order: FunctionOrder, locale = 'en'): T[] {
    if (order === 'name') {
        const collator = new Intl.Collator(locale, {numeric: true, sensitivity: 'base'});
        return [...functions].sort((a, b) =>
            collator.compare(functionLabel(a), functionLabel(b)) || (a.id < b.id ? -1 : Number(a.id > b.id)));
    }
    const band = order === 'z' ? 'y' : 'x';
    const scan = order === 'z' ? 'x' : 'y';
    const compare = (a: T, b: T, first: 'x' | 'y', second: 'x' | 'y') =>
        a[first] - b[first] || a[second] - b[second] || (a.id < b.id ? -1 : Number(a.id > b.id));
    const bands: T[][] = [];
    for (const item of [...functions].sort((a, b) => compare(a, b, band, scan))) {
        const current = bands.at(-1);
        // Measure each band from its first script so small offsets cannot chain across rows or columns.
        if (current && item[band] - current[0][band] <= alignmentTolerance) current.push(item);
        else bands.push([item]);
    }
    return bands.flatMap(items => items.sort((a, b) => compare(a, b, scan, band)));
}

interface CallGraphScript extends Omit<SpriteFunction, 'kind'> {
    kind: 'script';
    script: MessageCallGraphScript;
}
export type CallGraphItem = SpriteFunction | CallGraphScript;

export interface CallGraphNode {
    fn: CallGraphItem;
    layer: number;
    /** A function that calls no function and that no function calls, set apart below the others. */
    isolated?: boolean;
    /** This node was placed in the diagram by hand. */
    manual?: boolean;
    /** The diagram can grow to fit complete multi-line node labels. */
    height?: number;
    x: number;
    y: number;
}

export interface CallGraphEdge {
    from: string;
    to: string;
    /** `back` points to the same or an earlier layer, as recursion through other functions does. */
    kind: 'forward' | 'back' | 'self';
    relation?: 'call' | 'message';
    messageKey?: string;
    messageName?: string;
    wait?: boolean;
}

export interface CallGraphLayout {
    nodes: CallGraphNode[];
    edges: CallGraphEdge[];
    width: number;
    height: number;
    left?: number;
    top?: number;
}

export const callGraphNodeSize = {width: 176, height: 44};
export const graphPadding = 24;
// Wider than the bend of a back edge under the lowest row, so the isolated functions stand apart.
const isolatedGap = 72;
const isolatedMinColumns = 4;

/**
 * Lay out who calls whom: callers come before the functions they call, from left to right (LR)
 * or from top to bottom (TD). Calls that close a cycle are kept as back edges so every function
 * gets one place. Within a layer, functions follow their callers and then the chosen order.
 * Functions that call no function and that no function calls go in rows of their own below,
 * apart from the rest, whichever the direction.
 */
export function layoutCallGraph(all: readonly CallGraphItem[], direction: CallGraphDirection,
    order: FunctionOrder = 'name', locale = 'en', spacing: {layerGap?: number; siblingGap?: number; nodeHeight?: number} = {}): CallGraphLayout {
    const layerGap = spacing.layerGap ?? 64;
    const siblingGap = spacing.siblingGap ?? 18;
    const known = new Set(all.map(fn => fn.id));
    const linked = new Set(all.flatMap(fn => {
        const callees = fn.callees.filter(id => known.has(id));
        return callees.length ? [fn.id, ...callees] : [];
    }));
    const functions = all.filter(fn => linked.has(fn.id));
    const isolated = orderFunctions(all.filter(fn => !linked.has(fn.id)), order, locale);
    const ordered = orderFunctions(functions, order, locale);
    const rank = new Map(ordered.map((fn, index) => [fn.id, index]));
    const byId = new Map(functions.map(fn => [fn.id, fn]));
    const callees = (fn: CallGraphItem) => fn.callees.filter(id => byId.has(id))
        .sort((a, b) => rank.get(a) - rank.get(b));
    const called = new Set(functions.flatMap(fn => fn.callees.filter(id => id !== fn.id)));

    // Depth-first from the functions nothing else calls, then from whatever a cycle left unvisited.
    const state = new Map<string, 'open' | 'done'>();
    const finished: string[] = [];
    const back = new Set<string>();
    function visit(id: string) {
        state.set(id, 'open');
        for (const next of callees(byId.get(id))) {
            if (next === id) continue;
            if (state.get(next) === 'open') back.add(`${id}>${next}`);
            else if (!state.has(next)) visit(next);
        }
        state.set(id, 'done');
        finished.push(id);
    }
    for (const fn of ordered) if (!called.has(fn.id) && !state.has(fn.id)) visit(fn.id);
    for (const fn of ordered) if (!state.has(fn.id)) visit(fn.id);

    const layers = new Map<string, number>();
    for (const id of [...finished].reverse()) {
        if (!layers.has(id)) layers.set(id, 0);
        for (const next of callees(byId.get(id))) {
            if (next === id || back.has(`${id}>${next}`)) continue;
            layers.set(next, Math.max(layers.get(next) ?? 0, layers.get(id) + 1));
        }
    }

    const columns: CallGraphItem[][] = [];
    for (const fn of ordered) (columns[layers.get(fn.id)] ??= []).push(fn);
    const slot = new Map<string, number>();
    const callers = new Map<string, string[]>();
    for (const fn of functions) {
        for (const next of fn.callees) if (next !== fn.id) callers.set(next, [...callers.get(next) ?? [], fn.id]);
    }
    columns.forEach((column, layer) => {
        // Sit each function near the callers already placed, so edges cross less.
        const weight = (fn: CallGraphItem) => {
            const placed = (callers.get(fn.id) ?? []).filter(id => layers.get(id) < layer && slot.has(id));
            return placed.length ? placed.reduce((sum, id) => sum + slot.get(id), 0) / placed.length : Infinity;
        };
        column.sort((a, b) => {
            const difference = weight(a) - weight(b);
            return Number.isNaN(difference) || difference === 0 ? rank.get(a.id) - rank.get(b.id) : difference;
        });
        column.forEach((fn, index) => slot.set(fn.id, index));
    });

    const {width} = callGraphNodeSize;
    const height = spacing.nodeHeight ?? callGraphNodeSize.height;
    const across = direction === 'LR' ? height + siblingGap : width + siblingGap;
    const along = direction === 'LR' ? width + layerGap : height + layerGap;
    const nodes: CallGraphNode[] = ordered.map(fn => {
        const layer = layers.get(fn.id);
        const main = graphPadding + layer * along;
        const cross = graphPadding + slot.get(fn.id) * across;
        return {fn, layer, height, x: direction === 'LR' ? main : cross, y: direction === 'LR' ? cross : main};
    });
    const edges = functions.flatMap(fn => fn.callees.filter(id => byId.has(id)).map((to): CallGraphEdge => ({
        from: fn.id, to,
        kind: to === fn.id ? 'self' : back.has(`${fn.id}>${to}`) || layers.get(to) <= layers.get(fn.id) ? 'back' : 'forward'
    })));
    const longest = Math.max(0, ...columns.map(column => column?.length ?? 0));
    const depth = columns.length;
    const mainSize = graphPadding * 2 + Math.max(0, depth * along - layerGap);
    const crossSize = graphPadding * 2 + Math.max(0, longest * across - siblingGap);
    let graphWidth = direction === 'LR' ? mainSize : crossSize;
    let graphHeight = direction === 'LR' ? crossSize : mainSize;
    if (!isolated.length) return {nodes, edges, width: graphWidth, height: graphHeight};

    // As wide as the graph above, and at least a few functions to a row.
    const step = width + siblingGap;
    const perRow = Math.max(isolatedMinColumns, Math.floor((graphWidth - graphPadding * 2 + siblingGap) / step));
    const top = nodes.length ? graphHeight - graphPadding + isolatedGap : graphPadding;
    isolated.forEach((fn, index) => nodes.push({
        fn, layer: depth, isolated: true, height,
        x: graphPadding + (index % perRow) * step,
        y: top + Math.floor(index / perRow) * (height + siblingGap)
    }));
    const rows = Math.ceil(isolated.length / perRow);
    graphWidth = Math.max(nodes.length > isolated.length ? graphWidth : 0,
        graphPadding * 2 + Math.min(perRow, isolated.length) * step - siblingGap);
    graphHeight = top + rows * (height + siblingGap) - siblingGap + graphPadding;
    return {nodes, edges, width: graphWidth, height: graphHeight};
}
