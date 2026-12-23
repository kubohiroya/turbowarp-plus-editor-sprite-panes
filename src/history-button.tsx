import React from 'react';
import {hasHistory, historyTitle, openHistory} from './operation-history.ts';

export function HistoryButton({locale, targetId}: {locale: string; targetId?: string}) {
    if (typeof document === 'undefined' || !hasHistory(document)) return null;
    return <button type="button" className="tw-operation-launcher"
        onClick={() => openHistory(document, targetId)}>{historyTitle(locale)}</button>;
}
