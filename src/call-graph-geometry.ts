import type {ScriptRelation} from '@kubohiroya/turbowarp-plus-editor-project-model/script-relations';
import type {CallGraphDirection, SpriteFunction, GraphNodePositions} from './sprite-function-pane.tsx';
import {callGraphNodeSize, layoutCallGraph, graphPadding, type CallGraphNode, type CallGraphLayout,
    type CallGraphEdge} from './call-graph-layout.ts';

export function edgePath(from: CallGraphNode, to: CallGraphNode, kind: CallGraphEdge['kind'], direction: CallGraphDirection, lane = 0) {
    const {width} = callGraphNodeSize;
    const height = from.height ?? callGraphNodeSize.height;
    const targetHeight = to.height ?? callGraphNodeSize.height;
    if (kind === 'self') {
        const x = from.x + (lane < 0 ? 24 : width - 24);
        const y = from.y;
        // Stay within the graph padding above the first row.
        return `M${x} ${y} C${x} ${y - 20}, ${x + 32} ${y - 20}, ${x + 20} ${y}`;
    }
    if (from.manual || to.manual) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const horizontal = Math.abs(dx) >= width + 24 || Math.abs(dy) < height + 24 &&
            (direction === 'LR' || Math.abs(dx) / width >= Math.abs(dy) / height);
        if (horizontal) {
            const sign = dx >= 0 ? 1 : -1;
            const sx = from.x + (sign > 0 ? width : 0);
            const sy = from.y + height / 2 + lane;
            const tx = to.x + (sign > 0 ? 0 : width);
            const ty = to.y + targetHeight / 2 + lane;
            const bend = Math.max(24, Math.abs(tx - sx) / 2);
            return `M${sx} ${sy} C${sx + bend * sign} ${sy}, ${tx - bend * sign} ${ty}, ${tx} ${ty}`;
        }
        const sign = dy >= 0 ? 1 : -1;
        const sx = from.x + width / 2 + lane;
        const sy = from.y + (sign > 0 ? height : 0);
        const tx = to.x + width / 2 + lane;
        const ty = to.y + (sign > 0 ? 0 : targetHeight);
        const bend = Math.max(24, Math.abs(ty - sy) / 2);
        return `M${sx} ${sy} C${sx} ${sy + bend * sign}, ${tx} ${ty - bend * sign}, ${tx} ${ty}`;
    }
    if (direction === 'LR') {
        if (kind === 'back') {
            const sx = from.x + width / 2 + lane;
            const sy = from.y + height;
            const tx = to.x + width / 2 + lane;
            const ty = to.y + targetHeight;
            const bend = Math.max(sy, ty) + 36 + Math.abs(lane) + (lane < 0 ? 12 : 0);
            return `M${sx} ${sy} C${sx} ${bend}, ${tx} ${bend}, ${tx} ${ty}`;
        }
        const sx = from.x + width;
        const sy = from.y + height / 2 + lane;
        const tx = to.x;
        const ty = to.y + targetHeight / 2 + lane;
        const middle = (sx + tx) / 2;
        return `M${sx} ${sy} C${middle} ${sy}, ${middle} ${ty}, ${tx} ${ty}`;
    }
    if (kind === 'back') {
        const sx = from.x + width;
        const sy = from.y + height / 2 + lane;
        const tx = to.x + width;
        const ty = to.y + targetHeight / 2 + lane;
        const bend = Math.max(sx, tx) + 36 + Math.abs(lane) + (lane < 0 ? 12 : 0);
        return `M${sx} ${sy} C${bend} ${sy}, ${bend} ${ty}, ${tx} ${ty}`;
    }
    const sx = from.x + width / 2 + lane;
    const sy = from.y + height;
    const tx = to.x + width / 2 + lane;
    const ty = to.y;
    const middle = (sy + ty) / 2;
    return `M${sx} ${sy} C${sx} ${middle}, ${tx} ${middle}, ${tx} ${ty}`;
}

export interface EdgeLabel {
    kind: ScriptRelation['kind'];
    rows: {name: string; lines: string[]; wait: boolean; ordinary: boolean}[];
    width: number;
    height: number;
}

/** Relation kinds between the same nodes take lanes 32px apart around the direct path. */
export const variantLane = (index: number, count: number) => (index - (count - 1) / 2) * 32;
const labelCharWidth = (char: string) => char.charCodeAt(0) > 255 ? 12 : 8;
const labelTextWidth = (value: string) => [...value].reduce((width, char) => width + labelCharWidth(char), 0);
const labelLines = (value: string) => wrapTextLines(value, 208, labelCharWidth);

export function graphEdgeLabels(relations: Map<string, ScriptRelation[]>, targetId: string) {
    const result = new Map<string, EdgeLabel[]>();
    for (const [key, values] of relations) {
        const kinds: EdgeLabel[] = [];
        for (const kind of ['function', 'message', 'reference'] as const) {
            const matching = values.filter(value => value.kind === kind);
            if (!matching.length) continue;
            const names = new Map<string, {wait: boolean; ordinary: boolean}>();
            for (const value of matching) {
                const modes = names.get(value.label) ?? {wait: false, ordinary: false};
                if (kind === 'message' && value.wait) modes.wait = true;
                else modes.ordinary = true;
                names.set(value.label, modes);
            }
            const foreign = matching[0].destination.targetId !== targetId ? matching[0].destination :
                matching[0].source.targetId !== targetId ? matching[0].source : undefined;
            const rows = kind === 'function' && !foreign ? [] : [...names].map(([name, modes]) =>
                ({name, ...modes, lines: labelLines(`${kind === 'message' ? '💬 ' : ''}${name}`)}));
            const width = rows.length ? Math.max(56, ...rows.flatMap(row => row.lines.map(line => labelTextWidth(line) + 12)))
                : 0;
            const height = rows.length ? 12 + rows.reduce((height, row) => height + row.lines.length * 24, 0) : 0;
            kinds.push({kind, rows, width, height});
        }
        result.set(key, kinds);
    }
    return result;
}

function edgeLabelBox(edge: CallGraphEdge, from: CallGraphNode, to: CallGraphNode, label: EdgeLabel,
    direction: CallGraphDirection, index: number, count: number) {
    const side = count > 1 ? index === 0 ? -1 : 1 : direction === 'LR' ? -1 : 1;
    const lane = variantLane(index, count);
    const path = edgePath(from, to, edge.kind, direction, lane);
    const values = path.match(/-?(?:\d*\.?\d+)(?:e[+-]?\d+)?/gi).map(Number);
    const tx = values[6];
    const ty = values[7];
    if (edge.kind !== 'self' && (from.manual || to.manual)) {
        const bx = values[4];
        const by = values[5];
        return Math.abs(tx - bx) >= Math.abs(ty - by) ?
            {x: tx >= bx ? tx - 12 - label.width : tx + 12,
                y: ty + (side < 0 ? -12 - label.height : 12), width: label.width, height: label.height} :
            {x: tx + (side < 0 ? -12 - label.width : 12),
                y: ty >= by ? ty - 12 - label.height : ty + 12, width: label.width, height: label.height};
    }
    if (edge.kind === 'self') return {x: to.x + callGraphNodeSize.width + 24,
        y: to.y + index * (label.height + 12), width: label.width, height: label.height};
    if (edge.kind === 'back') return direction === 'LR' ?
        {x: tx + (side < 0 ? -12 - label.width : 12), y: ty + 12, width: label.width, height: label.height} :
        {x: tx + 12, y: ty + (side < 0 ? -12 - label.height : 12), width: label.width, height: label.height};
    return direction === 'LR' ?
        {x: tx - 12 - label.width, y: ty + (side < 0 ? -12 - label.height : 12), width: label.width, height: label.height} :
        {x: tx + (side < 0 ? -12 - label.width : 12), y: ty - 12 - label.height, width: label.width, height: label.height};
}

/** A moved node must not hide another edge's receiving label. Both drawing and bounds use this choice. */
export function graphLabelBoxes(nodes: readonly CallGraphNode[], edges: readonly CallGraphEdge[], direction: CallGraphDirection,
    labels: Map<string, EdgeLabel[]>) {
    const byId = new Map(nodes.map(node => [node.fn.id, node]));
    const result = new Map<string, {x: number; y: number; width: number; height: number}>();
    const manual = nodes.some(node => node.manual);
    const overlap = (a: {x: number; y: number; width: number; height: number}, b: {x: number; y: number; width: number; height: number}) =>
        Math.max(0, Math.min(a.x + a.width, b.x + b.width + 6) - Math.max(a.x, b.x - 6)) *
        Math.max(0, Math.min(a.y + a.height, b.y + b.height + 6) - Math.max(a.y, b.y - 6));
    for (const edge of edges) {
        const key = `${edge.from}>${edge.to}`;
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        const variants = labels.get(key) ?? [];
        variants.forEach((label, index) => {
            if (!label.width) return;
            const preferred = edgeLabelBox(edge, from, to, label, direction, index, variants.length);
            let chosen = preferred;
            if (manual) {
                const lane = variantLane(index, variants.length);
                const coordinates = edgePath(from, to, edge.kind, direction, lane).match(/-?(?:\d*\.?\d+)(?:e[+-]?\d+)?/gi).map(Number);
                const tx = coordinates[6];
                const ty = coordinates[7];
                const left = to.x - label.width - 12;
                const right = to.x + callGraphNodeSize.width + 12;
                const above = to.y - label.height - 12;
                const below = to.y + (to.height ?? callGraphNodeSize.height) + 12;
                const candidates = [preferred,
                    {x: left, y: ty - label.height / 2}, {x: right, y: ty - label.height / 2},
                    {x: tx - label.width / 2, y: above}, {x: tx - label.width / 2, y: below},
                    {x: left, y: above}, {x: right, y: above}, {x: left, y: below}, {x: right, y: below}
                ].map(point => ({...point, width: label.width, height: label.height}));
                const samples = Array.from({length: 25}, (_, sample) => {
                    const t = sample / 24;
                    const u = 1 - t;
                    return {x: u ** 3 * coordinates[0] + 3 * u * u * t * coordinates[2] +
                        3 * u * t * t * coordinates[4] + t ** 3 * tx,
                    y: u ** 3 * coordinates[1] + 3 * u * u * t * coordinates[3] +
                        3 * u * t * t * coordinates[5] + t ** 3 * ty};
                });
                const score = (box: typeof preferred) => {
                    const blocked = nodes.reduce((sum, node) => sum + overlap(box, {...node, width: callGraphNodeSize.width, height: node.height ?? callGraphNodeSize.height}), 0);
                    const labels = [...result.values()].reduce((sum, other) => sum + overlap(box, other), 0);
                    const line = samples.filter(point => point.x >= box.x - 3 && point.x <= box.x + box.width + 3 &&
                        point.y >= box.y - 3 && point.y <= box.y + box.height + 3).length;
                    return blocked * 100000 + labels * 1000 + line * 500 +
                        Math.hypot(box.x + box.width / 2 - tx, box.y + box.height / 2 - ty);
                };
                let best = score(preferred);
                for (const candidate of candidates) {
                    const value = score(candidate);
                    if (value < best) { best = value; chosen = candidate; }
                }
            }
            result.set(`${key}:${label.kind}`, chosen);
        });
    }
    return result;
}

/** Reserve room for concrete edge labels in both the graph's fitting bounds and its node spacing. */
export function labelledGraph(functions: readonly SpriteFunction[], direction: CallGraphDirection, labels: Map<string, EdgeLabel[]>, nodeHeight: number) {
    const entries = [...labels.values()].flat().filter(label => label.width);
    if (!entries.length) return layoutCallGraph(functions, direction, 'name', 'en', {nodeHeight});
    const maxWidth = Math.max(...entries.map(label => label.width));
    const maxHeight = Math.max(...entries.map(label => label.height));
    const layout = layoutCallGraph(functions, direction, 'name', 'en', {
        nodeHeight,
        layerGap: Math.max(64, (direction === 'LR' ? maxWidth : maxHeight) + 48),
        siblingGap: Math.max(18, 2 * (direction === 'LR' ? maxHeight : maxWidth) + 32)
    });
    const byId = new Map(layout.nodes.map(node => [node.fn.id, node]));
    const boxes = layout.edges.flatMap(edge => (labels.get(`${edge.from}>${edge.to}`) ?? []).flatMap((label, index, variants) =>
        label.width ? [edgeLabelBox(edge, byId.get(edge.from), byId.get(edge.to), label, direction, index, variants.length)] : []));
    const shiftX = Math.max(0, 24 - Math.min(24, ...boxes.map(box => box.x)));
    const shiftY = Math.max(0, 24 - Math.min(24, ...boxes.map(box => box.y)));
    return {...layout, nodes: layout.nodes.map(node => ({...node, x: node.x + shiftX, y: node.y + shiftY})),
        width: Math.max(layout.width, ...boxes.map(box => box.x + box.width + 24)) + shiftX,
        height: Math.max(layout.height, ...boxes.map(box => box.y + box.height + 24)) + shiftY};
}

/** Preserve both message modes when the same scripts exchange ordinary and waiting sends. */
export function relationLanes(label: EdgeLabel, lane: number) {
    const modes: (boolean | undefined)[] = label.kind === 'message' ?
        [false, true].filter(wait => label.rows.some(row => wait ? row.wait : row.ordinary)) : [undefined];
    return modes.map(wait => ({wait, lane: lane + (modes.length > 1 ? wait ? 6 : -6 : 0)}));
}

/** A hand-placed node may cross the origin; include its paths and labels in navigation bounds. */
export function positionedGraph(base: CallGraphLayout, positions: GraphNodePositions, direction: CallGraphDirection,
    labels: Map<string, EdgeLabel[]>): CallGraphLayout {
    const nodes = base.nodes.map(node => {
        const point = Object.hasOwn(positions, node.fn.id) && positions[node.fn.id];
        return point && Number.isFinite(point.x) && Number.isFinite(point.y) ? {...node, ...point, manual: true} : node;
    });
    if (!nodes.some(node => node.manual)) return base;
    const byId = new Map(nodes.map(node => [node.fn.id, node]));
    const boxes = nodes.map(node => ({x: node.x, y: node.y, width: callGraphNodeSize.width, height: node.height ?? callGraphNodeSize.height}));
    boxes.push(...graphLabelBoxes(nodes, base.edges, direction, labels).values());
    for (const edge of base.edges) {
        const variants = labels.get(`${edge.from}>${edge.to}`) ?? [];
        const lanes = variants.length ? variants.flatMap((label, index) =>
            relationLanes(label, variantLane(index, variants.length)).map(item => item.lane)) : [0];
        for (const lane of lanes) {
            const coordinates = edgePath(byId.get(edge.from), byId.get(edge.to), edge.kind, direction, lane)
                .match(/-?(?:\d*\.?\d+)(?:e[+-]?\d+)?/gi).map(Number);
            const x = coordinates.filter((_, index) => index % 2 === 0);
            const y = coordinates.filter((_, index) => index % 2 === 1);
            boxes.push({x: Math.min(...x), y: Math.min(...y), width: Math.max(...x) - Math.min(...x), height: Math.max(...y) - Math.min(...y)});
        }
    }
    const left = Math.min(0, ...boxes.map(box => box.x - graphPadding));
    const top = Math.min(0, ...boxes.map(box => box.y - graphPadding));
    return {...base, nodes, left, top, width: Math.max(...boxes.map(box => box.x + box.width + graphPadding)) - left,
        height: Math.max(...boxes.map(box => box.y + box.height + graphPadding)) - top};
}

/** How an edge or a node relates to the function under the pointer. */
export interface CallGraphHighlight {
    /** `in` calls the function, `out` is called by it, `self` is its recursion. */
    edges: Map<string, 'in' | 'out' | 'self'>;
    /** `self` is the function; `caller` calls it, `callee` is called by it, `both` does both. */
    nodes: Map<string, 'self' | 'caller' | 'callee' | 'both'>;
}

/** The links into and out of one function, and the functions at their other ends. */
export function callGraphHighlight(edges: readonly CallGraphEdge[], id: string): CallGraphHighlight {
    const result: CallGraphHighlight = {edges: new Map(), nodes: new Map([[id, 'self']])};
    const meet = (other: string, role: 'caller' | 'callee') => {
        const current = result.nodes.get(other);
        if (current === 'self' || current === role) return;
        result.nodes.set(other, current ? 'both' : role);
    };
    for (const edge of edges) {
        const pair = `${edge.from}>${edge.to}`;
        const key = edge.relation === 'message' ? `${pair}:message:${JSON.stringify([edge.messageKey, edge.wait])}` : pair;
        if (edge.from === id && edge.to === id) result.edges.set(key, 'self');
        else if (edge.to === id) {
            result.edges.set(key, 'in');
            meet(edge.from, 'caller');
        } else if (edge.from === id) {
            result.edges.set(key, 'out');
            meet(edge.to, 'callee');
        }
    }
    return result;
}

/**
 * Lines of `value` that each fit in `width`. Text in scripts written with spaces, such as English, breaks between words;
 * a word wider than a line, and text without spaces such as Japanese, breaks between characters. A line break in
 * `value` always starts a new line.
 */
export function wrapTextLines(value: string, width: number, advance: (char: string) => number) {
    const lines: string[] = [];
    let line = '';
    let used = 0;
    const measure = (text: string) => [...text].reduce((sum, char) => sum + advance(char), 0);
    const flush = () => {
        lines.push(line.trimEnd());
        line = '';
        used = 0;
    };
    // Words of single-byte text keep their spaces; each wide character, such as a kana or kanji, is a word by itself.
    for (const part of value.split('\n').map((text, index) => [index, text] as const)) {
        if (part[0] > 0) flush();
        for (const word of part[1].match(/[^\s\u0100-\uffff]+\s*|\s+|[\u0100-\uffff]\s*/gu) ?? []) {
            const size = measure(word);
            const visible = measure(word.trimEnd());
            if (line && used + visible > width) flush();
            if (!line && word.trim() === '') continue;
            if (visible <= width) {
                line += word;
                used += size;
                continue;
            }
            for (const char of word) {
                const step = advance(char);
                if (line && used + step > width) flush();
                if (!line && char.trim() === '') continue;
                line += char;
                used += step;
            }
        }
    }
    lines.push(line.trimEnd());
    return lines;
}
