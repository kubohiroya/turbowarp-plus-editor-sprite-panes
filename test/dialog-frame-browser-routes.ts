// SPDX-License-Identifier: MPL-2.0
// Serves the shared dialog frame (`@kubohiroya/turbowarp-plus-editor-windows`) to the browser test pages,
// which load React and ReactDOM as UMD scripts and the packages as native modules through an import map.
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const windowsDist = path.dirname(require.resolve('@kubohiroya/turbowarp-plus-editor-windows'));

/** Import map entries to add beside `"react":"/react.js"`. */
export const dialogFrameImports = '"@kubohiroya/turbowarp-plus-editor-windows":"/windows/index.js","react-dom":"/react-dom.js"';

const reactModule = 'export default window.React; export const {Children, Fragment, createContext, createElement, ' +
    'forwardRef, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState} = window.React;';
const reactDomModule = 'export default window.ReactDOM; export const {createPortal, flushSync} = window.ReactDOM;';

/**
 * The response for a module path of the frame or of React, or undefined for any other path. React is
 * served at `react.js` and `react-dom.js` in any folder, and the frame at `/windows/` or, for the
 * examples, at its place in `node_modules`.
 */
export async function dialogFrameRoute(pathname: string) {
    const script = (body: string | Buffer) => ({contentType: 'application/javascript', body});
    if (pathname.endsWith('/react.js')) return script(reactModule);
    if (pathname.endsWith('/react-dom.js')) return script(reactDomModule);
    const match = /^\/(?:windows|node_modules\/@kubohiroya\/turbowarp-plus-editor-windows\/dist)\/([a-z0-9-]+\.js)$/i.exec(pathname);
    return match ? script(await readFile(path.join(windowsDist, match[1]))) : undefined;
}
