import type {CallGraphLayout} from './call-graph-layout.ts';

/** Where the graph sits in its viewport: drawn at `scale`, its top left corner at (`x`, `y`). */
export interface GraphView {
    scale: number;
    x: number;
    y: number;
    /** A node drag keeps its viewport until the next explicit pan, zoom or reset. */
    preserve?: boolean;
}
export interface Size {
    width: number;
    height: number;
}

// The same steps and corner layout as the code area's zoom buttons and minimap.
export const zoomStep = 1.2;
export const minZoom = 0.3;
export const maxZoom = 3;
export const dragThreshold = 3;
export const minimapMax = {width: 164 * 0.8, height: 104 * 0.8};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function startView(size: Size, layout: CallGraphLayout): GraphView {
    // Center a graph that fits, as the code area does; otherwise start from its first function.
    return {
        scale: 1,
        x: Math.max(0, (size.width - layout.width) / 2) - (layout.left ?? 0),
        y: Math.max(0, (size.height - layout.height) / 2) - (layout.top ?? 0)
    };
}

/** Keep part of the graph in view, so it cannot be dragged or scrolled away. */
export function fitView(view: GraphView, size: Size, layout: CallGraphLayout): GraphView {
    const scale = clamp(view.scale, minZoom, maxZoom);
    const width = layout.width * scale;
    const height = layout.height * scale;
    const keepX = Math.min(width, size.width / 2);
    const keepY = Math.min(height, size.height / 2);
    return {
        scale,
        x: clamp(view.x, keepX - width - (layout.left ?? 0) * scale, size.width - keepX - (layout.left ?? 0) * scale),
        y: clamp(view.y, keepY - height - (layout.top ?? 0) * scale, size.height - keepY - (layout.top ?? 0) * scale)
    };
}

/** Everything the view can show at its scale, as the code area's minimap shows the scrollable area. */
export function scrollArea(view: GraphView, size: Size, layout: CallGraphLayout) {
    const padX = (size.width - Math.min(layout.width * view.scale, size.width / 2)) / view.scale;
    const padY = (size.height - Math.min(layout.height * view.scale, size.height / 2)) / view.scale;
    return {x: (layout.left ?? 0) - padX, y: (layout.top ?? 0) - padY,
        width: layout.width + 2 * padX, height: layout.height + 2 * padY};
}

export function zoomAround(view: GraphView, factor: number, x: number, y: number): GraphView {
    const scale = clamp(view.scale * factor, minZoom, maxZoom);
    const ratio = scale / view.scale;
    return {scale, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio};
}
