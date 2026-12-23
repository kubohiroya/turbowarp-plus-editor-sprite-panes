import {HistoryButton} from './history-button.tsx';
import React from 'react';

export const spriteEditorSections = ['code', 'costumes', 'sounds', 'variables', 'messages', 'functions', 'calls'] as const;
export type SpriteEditorSection = typeof spriteEditorSections[number];

/**
 * The order the buttons appear in. `spriteEditorSections` numbers the sections, and saved layouts
 * keep those numbers, so new sections join it at the end while this order places them where they read best.
 */
export const spriteEditorSectionOrder: readonly SpriteEditorSection[] =
    ['code', 'functions', 'calls', 'costumes', 'sounds', 'variables', 'messages'];

/** The buttons gather in three groups, with a line between them: scripts, media, and data. */
const sectionGroups: Record<SpriteEditorSection, 'scripts' | 'media' | 'data'> = {
    code: 'scripts', functions: 'scripts', calls: 'scripts', costumes: 'media', sounds: 'media',
    variables: 'data', messages: 'data'
};

export interface SpriteSearchResult {
    id: string;
    label: string;
}

export interface SpriteEditorSearch {
    find(query: string, section: SpriteEditorSection): readonly SpriteSearchResult[];
    select(result: SpriteSearchResult, section: SpriteEditorSection): void;
    onFocus?(): void;
}

interface SpriteEditorToolbarProps {
    viewId: string;
    locale: string;
    section: SpriteEditorSection;
    onSectionChange(section: SpriteEditorSection): void;
    isStage?: boolean;
    activeGroup?: boolean;
    search?: SpriteEditorSearch;
    availableSections?: readonly SpriteEditorSection[];
    propertiesInVariables?: boolean;
    actions?: React.ReactNode;
    /** Section-specific controls at the bottom of the selection rail, outside its tab list. */
    sectionControls?: React.ReactNode;
}

const glyphs: Record<Exclude<SpriteEditorSection, 'costumes'> | 'search', string> = {
    code: 'm5.5 4-4 4 4 4m5-8 4 4-4 4',
    sounds: 'M2 6h3l4-3v10l-4-3H2Zm9.5 0a3 3 0 0 1 0 4m2-6a5.5 5.5 0 0 1 0 8',
    variables: 'M5 2H3v12h2m6-12h2v12h-2M6 6l4 4m0-4-4 4',
    messages: 'M4 3.5h8A1.5 1.5 0 0 1 13.5 5v4a1.5 1.5 0 0 1-1.5 1.5H7.5L5 13v-2.5H4A1.5 1.5 0 0 1 2.5 9V5A1.5 1.5 0 0 1 4 3.5Z',
    functions: 'M10.5 2.5c-1.7 0-2.3 1-2.6 2.6L6.7 11c-.3 1.6-.9 2.5-2.6 2.5M5 6.5h4.5M12 7c.9 1.1.9 3.4 0 4.5M2.5 7c-.9 1.1-.9 3.4 0 4.5',
    calls: 'M2.5 3h4v3h-4Zm7 7h4v3h-4ZM6.5 4.5h2a1 1 0 0 1 1 1v6M8 10l1.5 1.5L11 10',
    search: 'M10 10l3 3M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z'
};

const iconAttributes = {'aria-hidden': true, focusable: false, viewBox: '0 0 16 16', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round'} as const;

// Lucide image and cat icons (ISC), represented as paths for both React and native menus.
// See THIRD_PARTY_NOTICES for the original sources and license.
const imagePaths = [
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M11 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'
];
const catPaths = [
    'M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7s4.72.23 6.5 2.23A9 9 0 0 1 12 5',
    'M8 14v.5', 'M16 14v.5', 'M11.25 16.25h1.5L12 17z'
];

function sectionIcon(kind: SpriteEditorSection | 'search', isStage = false) {
    return kind === 'costumes' ? {paths: isStage ? imagePaths : catPaths, viewBox: '0 0 24 24', strokeWidth: 2.1} :
        {paths: [glyphs[kind]], viewBox: iconAttributes.viewBox, strokeWidth: iconAttributes.strokeWidth};
}

function Icon({kind, className, isStage = false}: {kind: SpriteEditorSection | 'search'; className?: string; isStage?: boolean}) {
    const {paths, viewBox, strokeWidth} = sectionIcon(kind, isStage);
    return <svg {...iconAttributes} viewBox={viewBox} className={className} style={{strokeWidth}}>
        {paths.map((d, index) => <path key={index} d={d} />)}</svg>;
}

export {Icon as SpriteEditorSectionIcon};

/** Native menus and the React section rail share the same glyph and drawing attributes. */
export function createSpriteEditorSectionIcon(document: Document, kind: SpriteEditorSection, isStage = false) {
    const {paths, viewBox, strokeWidth} = sectionIcon(kind, isStage);
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [name, value] of Object.entries({...iconAttributes, viewBox, strokeWidth})) icon.setAttribute(
        name === 'viewBox' ? name : name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), String(value));
    icon.style.strokeWidth = String(strokeWidth);
    for (const d of paths) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        icon.append(path);
    }
    return icon;
}

function SearchBox({viewId, section, japanese, search}: {
    viewId: string; section: SpriteEditorSection; japanese: boolean; search: SpriteEditorSearch;
}) {
    const [query, setQuery] = React.useState('');
    const [open, setOpen] = React.useState(false);
    const [index, setIndex] = React.useState(-1);
    const [focused, setFocused] = React.useState(false);
    const results = open && focused && query.trim() ? search.find(query.trim(), section) : [];
    const listId = viewId + '-search-results';
    const selected = results[index];
    const expanded = results.length > 0;
    const optionId = (position: number) => listId + '-' + position;

    function choose(result: SpriteSearchResult) {
        setOpen(false);
        setIndex(-1);
        search.select(result, section);
    }

    return <div className="tw-plus-sprite-search">
        <div className="tw-plus-sprite-search-field">
            <Icon kind="search" />
            <input type="search" role="combobox" autoComplete="off" aria-autocomplete="list"
                aria-label={japanese ? 'スプライト内を検索' : 'Search within this sprite'}
                aria-controls={expanded ? listId : undefined} aria-expanded={expanded}
                aria-activedescendant={selected ? optionId(index) : undefined}
                placeholder={japanese ? '検索' : 'Search'} value={query}
                onFocus={() => {setFocused(true); setOpen(true); search.onFocus?.();}}
                onBlur={() => {setFocused(false); setIndex(-1);}}
                onChange={event => {setQuery(event.currentTarget.value); setOpen(true); setIndex(-1);}}
                onKeyDown={event => {
                    if (event.key === 'Escape' && expanded) {
                        event.preventDefault();
                        event.stopPropagation();
                        setOpen(false);
                        setIndex(-1);
                    } else if (expanded && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                        event.preventDefault();
                        const offset = event.key === 'ArrowDown' ? 1 : -1;
                        setIndex(selected ? (index + offset + results.length) % results.length :
                            offset === 1 ? 0 : results.length - 1);
                    } else if (event.key === 'Enter' && selected) {
                        event.preventDefault();
                        choose(selected);
                    }
                }} />
        </div>
        {expanded && <ul role="listbox" id={listId} aria-label={japanese ? '検索結果' : 'Search results'}>
            {results.map((result, position) => <li key={result.id} id={optionId(position)} role="option"
                aria-selected={position === index} onPointerDown={event => event.preventDefault()}
                onClick={() => choose(result)}>{result.label}</li>)}
        </ul>}
    </div>;
}

export function SpriteEditorToolbar({viewId, locale, section, onSectionChange, isStage, activeGroup, search,
    availableSections: available = spriteEditorSections, propertiesInVariables = false, actions,
    sectionControls}: SpriteEditorToolbarProps) {
    const availableSections = spriteEditorSectionOrder.filter(id => available.includes(id));
    const [menuOpen, setMenuOpen] = React.useState(false);
    const [hovered, setHovered] = React.useState<SpriteEditorSection>();
    const sectionList = React.useRef<HTMLDivElement>(null);
    const labelMenu = React.useRef<HTMLDivElement>(null);
    const openTimer = React.useRef<ReturnType<typeof setTimeout>>();
    const closeTimer = React.useRef<ReturnType<typeof setTimeout>>();
    const touch = React.useRef(false);
    const japanese = /^ja(?:-|$)/i.test(locale);
    const labels = japanese ? {code: '自由配置', costumes: isStage ? '背景画像' : 'コスチューム画像', sounds: '音',
        variables: isStage ? 'グローバル変数' : propertiesInVariables ? '変数' : 'スプライト変数', messages: 'メッセージ',
        functions: 'ハット・関数一覧', calls: '呼び出し関係'} :
        {code: 'Free layout', costumes: isStage ? 'Backdrops' : 'Costumes', sounds: 'Sounds',
            variables: isStage ? 'Global Variables' : propertiesInVariables ? 'Variables' : 'Sprite Variables', messages: 'Messages',
            functions: 'Hats and functions', calls: 'Calls'};
    const variableHeading = !isStage && propertiesInVariables ?
        (japanese ? 'スプライトのプロパティと変数' : 'Sprite Properties and Variables') :
            labels.variables;
    const heading = section === 'code' ? undefined : section === 'variables' ? variableHeading : labels[section];
    const menuLabels = {...labels, variables: japanese && !isStage ? variableHeading : labels.variables};
    const menuId = viewId + '-section-labels';

    function cancelOpen() {
        clearTimeout(openTimer.current);
    }

    function keepOpen() {
        clearTimeout(closeTimer.current);
    }

    function closeMenu() {
        cancelOpen();
        keepOpen();
        setMenuOpen(false);
        setHovered(undefined);
    }

    function showMenu() {
        cancelOpen();
        keepOpen();
        setMenuOpen(true);
    }

    function leaveMenu() {
        cancelOpen();
        keepOpen();
        closeTimer.current = setTimeout(closeMenu, 150);
    }

    function focusSection(id: SpriteEditorSection) {
        sectionList.current?.querySelector<HTMLButtonElement>('[data-section="' + id + '"]')?.focus();
    }

    function chooseSection(id: SpriteEditorSection, returnFocus = false) {
        if (returnFocus) focusSection(id);
        onSectionChange(id);
        closeMenu();
    }

    function handleBlur(event: React.FocusEvent) {
        const next = event.relatedTarget as Node | null;
        if (!sectionList.current?.contains(next) && !labelMenu.current?.contains(next)) closeMenu();
    }

    function syncScroll(from: HTMLElement, to: HTMLElement | null) {
        if (to && Math.abs(to.scrollTop - from.scrollTop) > 0.5) to.scrollTop = from.scrollTop;
    }

    const availableKey = availableSections.join(',');
    React.useEffect(() => {
        closeMenu();
        return () => { cancelOpen(); keepOpen(); };
    }, [viewId, isStage, locale, availableKey, activeGroup]);

    React.useLayoutEffect(() => {
        if (!menuOpen) return;
        const list = sectionList.current;
        const menu = labelMenu.current;
        const measure = () => {
            menu.style.maxHeight = list.clientHeight + 'px';
            syncScroll(list, menu);
        };
        measure();
        const Observer = list.ownerDocument.defaultView?.ResizeObserver;
        if (!Observer) return;
        const observer = new Observer(measure);
        observer.observe(list);
        return () => observer.disconnect();
    }, [menuOpen, availableKey]);

    const groupStart = (index: number) => index > 0 &&
        sectionGroups[availableSections[index - 1]] !== sectionGroups[availableSections[index]] || undefined;
    const nextSection = (key: string, index: number) => {
        const next = {ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: availableSections.length - 1}[key];
        return next === undefined ? undefined : availableSections[(next + availableSections.length) % availableSections.length];
    };

    return <div className="tw-plus-sprite-toolbar" data-active-group={activeGroup}>
        <div className="tw-plus-sprite-toolbar-rail">
        <div ref={sectionList} className="tw-plus-sprite-toolbar-sections" role="tablist" aria-orientation="vertical"
            aria-label={japanese ? 'スプライトの編集内容' : 'Sprite editor sections'}
            onMouseEnter={keepOpen} onMouseLeave={leaveMenu} onBlur={handleBlur}
            onScroll={event => { cancelOpen(); syncScroll(event.currentTarget, labelMenu.current); }}>
            {availableSections.map((id, index) => <button key={id} type="button" role="tab"
                id={viewId + '-section-' + id} aria-label={labels[id]} aria-selected={section === id}
                data-section-group={sectionGroups[id]}
                data-section={id} data-group-start={groupStart(index)}
                tabIndex={section === id ? 0 : -1}
                aria-expanded={menuOpen} aria-haspopup="menu"
                onPointerDown={event => { touch.current = event.pointerType === 'touch'; }}
                onMouseEnter={() => {
                    cancelOpen();
                    keepOpen();
                    setHovered(id);
                    if (!menuOpen) openTimer.current = setTimeout(showMenu, 500);
                }}
                onMouseLeave={() => { cancelOpen(); setHovered(undefined); }}
                onFocus={event => {
                    if (event.currentTarget.matches(':focus-visible') && !touch.current) showMenu();
                }}
                aria-controls={viewId + '-content'} onClick={() => {
                    if (touch.current && !menuOpen) showMenu();
                    else chooseSection(id);
                    touch.current = false;
                }} onKeyDown={event => {
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        closeMenu();
                        return;
                    }
                    if (event.key === 'ArrowRight') {
                        event.preventDefault();
                        showMenu();
                        // Focus after the menu has mounted, without changing the section.
                        event.currentTarget.ownerDocument.defaultView.requestAnimationFrame(() => labelMenu.current?.querySelector<HTMLButtonElement>(
                            '[data-section="' + id + '"]')?.focus());
                        return;
                    }
                    const next = nextSection(event.key, index);
                    if (next === undefined) return;
                    event.preventDefault();
                    onSectionChange(next);
                    focusSection(next);
                }}>
                <Icon kind={id} isStage={isStage} />
            </button>)}
        </div>
        {availableSections.includes('variables') && <HistoryButton locale={locale} />}
        {sectionControls && <div className="tw-plus-sprite-toolbar-section-controls">{sectionControls}</div>}
        </div>
        {menuOpen && <div ref={labelMenu} id={menuId} className="tw-plus-sprite-toolbar-label-menu" role="menu"
            aria-label={japanese ? '編集内容を選択' : 'Choose editor section'}
            onMouseEnter={keepOpen} onMouseLeave={leaveMenu} onBlur={handleBlur}
            onScroll={event => syncScroll(event.currentTarget, sectionList.current)}>
            {availableSections.map((id, index) => <button key={id} type="button" role="menuitemradio"
                aria-checked={section === id} data-section={id} data-group-start={groupStart(index)}
                data-highlighted={hovered === id || undefined} tabIndex={section === id ? 0 : -1}
                onClick={() => chooseSection(id, true)} onKeyDown={event => {
                    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
                        event.preventDefault();
                        event.stopPropagation();
                        focusSection(id);
                        closeMenu();
                        return;
                    }
                    const next = nextSection(event.key, index);
                    if (next === undefined) return;
                    event.preventDefault();
                    labelMenu.current?.querySelector<HTMLButtonElement>('[data-section="' + next + '"]')?.focus();
                }}>{menuLabels[id]}</button>)}
        </div>}
        {(heading || search || actions) && <div className="tw-plus-sprite-toolbar-tools">
            {heading && <h2 className="tw-plus-sprite-toolbar-heading">{heading}</h2>}
            {actions}
            {search && <SearchBox {...{viewId, section, japanese, search}} />}
        </div>}
    </div>;
}
