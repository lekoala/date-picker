export declare const DEFAULT_MESSAGES: {
    chooseDate: string;
    changeDate: string;
    previousMonth: string;
    nextMonth: string;
    month: string;
    year: string;
    calendar: string;
    unavailable: string;
    invalidDate: string;
    outOfRangeDate: string;
    unavailableDate: string;
    checkingDate: string;
    formatHint: string;
    week: string;
    rangeStart: string;
    rangeInRange: string;
    rangeEnd: string;
    rangeSingle: string;
    rangeOrderStart: string;
    rangeOrderEnd: string;
};
export declare function getDefaultMessages(): {
    chooseDate: string;
    changeDate: string;
    previousMonth: string;
    nextMonth: string;
    month: string;
    year: string;
    calendar: string;
    unavailable: string;
    invalidDate: string;
    outOfRangeDate: string;
    unavailableDate: string;
    checkingDate: string;
    formatHint: string;
    week: string;
    rangeStart: string;
    rangeInRange: string;
    rangeEnd: string;
    rangeSingle: string;
    rangeOrderStart: string;
    rangeOrderEnd: string;
};
/** @param {Partial<typeof DEFAULT_MESSAGES>} messages */
export declare function setDefaultMessages(messages: Partial<typeof DEFAULT_MESSAGES>): void;
/** @param {() => void} listener */
export declare function subscribeDefaultMessages(listener: () => void): () => void;
//# sourceMappingURL=messages.d.ts.map