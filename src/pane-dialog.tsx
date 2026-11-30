import React from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';

/**
 * The modal dialog the sprite editor panes share: the TurboWarp Plus Editor dialog frame, shaped like
 * Scratch's “New Variable” prompt. The variable pane creates, renames and deletes variables in it, and
 * the message pane renames messages. The frame owns the header, the ×, Esc and the backdrop; this adds
 * what a name prompt needs on top: the initial input starts with its text selected, and Esc stays in
 * the dialog instead of reaching the GUI's own shortcuts.
 */

let nextDialogId = 0;

/**
 * IDs for one dialog's input. React's own ID hook arrived in React 18, but the package supports
 * React 16.14 (see peerDependencies), and the Editor mounts this pane in the GUI's React 16.
 */
export function useDialogIds() {
    const [ids] = React.useState(() => {
        const id = 'tw-sprite-variables-dialog-' + ++nextDialogId;
        return {titleId: id + '-title', inputId: id + '-input'};
    });
    return ids;
}

export function PaneDialog({title, closeLabel, onClose, children, list}: React.PropsWithChildren<{
    title: string;
    closeLabel: string;
    onClose(): void;
    list?: boolean;
}>) {
    const heading = React.useRef<HTMLSpanElement>(null);
    // Runs after the frame's own effect, which opens the dialog and focuses the initial control.
    React.useLayoutEffect(() => {
        const node = heading.current?.closest('dialog');
        if (!node) return;
        const initial = node.querySelector<HTMLElement>('[data-initial-focus]');
        // The check works across windows, unlike instanceof.
        if (initial && 'select' in initial && typeof initial.select === 'function') initial.select();
        const keepEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') event.stopPropagation();
        };
        node.addEventListener('keydown', keepEscape);
        return () => node.removeEventListener('keydown', keepEscape);
    }, []);
    return <PlusDialogFrame title={<span ref={heading}>{title}</span>} closeLabel={closeLabel} onRequestClose={onClose}
        size={list ? 'medium' : 'small'}
        className={list ? 'tw-sprite-variables__dialog tw-sprite-variables__dialog--list' : 'tw-sprite-variables__dialog'}>
        {children}
    </PlusDialogFrame>;
}

export function PaneDialogActions({cancelLabel, confirmLabel, onClose, deleting = false}: {
    cancelLabel: string;
    confirmLabel: string;
    onClose(): void;
    deleting?: boolean;
}) {
    return <PlusDialogActions>
        <button type="button" onClick={onClose}
            data-dialog-action="cancel" data-initial-focus={deleting ? '' : undefined}>{cancelLabel}</button>
        <button type="submit" data-dialog-action={deleting ? 'delete' : 'confirm'}>{confirmLabel}</button>
    </PlusDialogActions>;
}
