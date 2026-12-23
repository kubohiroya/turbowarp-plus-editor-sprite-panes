import React from 'react';
import {hasHistory, historyTitle, openHistory} from './operation-history.ts';

export function HistoryButton({locale, targetId, name}: {locale: string; targetId?: string; name?: string}) {
    if (typeof document === 'undefined' || !hasHistory(document)) return null;
    return <button type="button" className="tw-data-inspector"
        title={historyTitle(locale)} aria-label={name ? historyTitle(locale) + ' · ' + name : historyTitle(locale)}
        onClick={() => openHistory(document, targetId, undefined, name)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" aria-hidden="true">
            <path d="M2 3h9M2 7h3M2 11h2m8 1 3 3" /><circle cx="10" cy="9.5" r="3.5" />
        </svg>
    </button>;
}
