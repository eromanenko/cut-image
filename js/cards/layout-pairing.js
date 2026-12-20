/**
 * Pure helper utilities for Front / Back layout pairing and paired batch export naming.
 */

/**
 * Returns the number of saved cards in a coordsDatabase record.
 * @param {object|null|undefined} record
 * @returns {number}
 */
export function getRecordCardCount(record) {
    if (!record) return 0;
    if (record.editMode === 'freeform') {
        return Array.isArray(record.cards) ? record.cards.length : 0;
    }
    return Array.isArray(record.rectCards) ? record.rectCards.length : 0;
}

/**
 * Natural string comparator for filenames (handles numeric sequences naturally).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function naturalCompareNames(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Normalizes a prefix for appending after the `<num><side>` tag.
 * Strips leading/trailing whitespace, dashes, and underscores.
 * @param {string} rawPrefix
 * @returns {string}
 */
export function normalizeExportPrefix(rawPrefix) {
    return String(rawPrefix || '').trim().replace(/^[-_\s]+|[-_\s]+$/g, '');
}

/**
 * Syncs existing Front/Back pairs with the current database records.
 * - Drops keys that no longer exist or have 0 cards.
 * - Deduplicates keys so each key appears at most once across both columns.
 * - Drops rows that become completely empty (`front === null && back === null`).
 * - Appends any newly discovered valid keys in the Front column (natural sort).
 *
 * @param {object} db - coordsDatabase mapping filename -> record
 * @param {Array<{front: string|null, back: string|null}>} [existingPairs]
 * @returns {Array<{front: string|null, back: string|null}>}
 */
export function syncLayoutPairs(db, existingPairs = []) {
    const validKeys = new Set();
    if (db && typeof db === 'object') {
        for (const [key, record] of Object.entries(db)) {
            if (getRecordCardCount(record) > 0) {
                validKeys.add(key);
            }
        }
    }

    const seen = new Set();
    const result = [];

    if (Array.isArray(existingPairs)) {
        for (const pair of existingPairs) {
            if (!pair || typeof pair !== 'object') continue;
            let front = pair.front && validKeys.has(pair.front) && !seen.has(pair.front)
                ? pair.front
                : null;
            if (front) seen.add(front);

            let back = pair.back && validKeys.has(pair.back) && !seen.has(pair.back)
                ? pair.back
                : null;
            if (back) seen.add(back);

            if (front !== null || back !== null) {
                result.push({ front, back });
            }
        }
    }

    const unplaced = [];
    for (const key of validKeys) {
        if (!seen.has(key)) {
            unplaced.push(key);
        }
    }
    unplaced.sort(naturalCompareNames);

    for (const key of unplaced) {
        result.push({ front: key, back: null });
    }

    return result;
}

/**
 * Pairs all valid layouts in natural sort order: odd items -> Front, even items -> Back.
 * @param {object} db
 * @returns {Array<{front: string|null, back: string|null}>}
 */
export function autoPairLayouts(db) {
    const keys = [];
    if (db && typeof db === 'object') {
        for (const [key, record] of Object.entries(db)) {
            if (getRecordCardCount(record) > 0) {
                keys.push(key);
            }
        }
    }
    keys.sort(naturalCompareNames);

    const pairs = [];
    for (let i = 0; i < keys.length; i += 2) {
        pairs.push({
            front: keys[i],
            back: i + 1 < keys.length ? keys[i + 1] : null,
        });
    }
    return pairs;
}

/**
 * Resets pairing so all valid layouts sit in the Front column (Back empty).
 * @param {object} db
 * @returns {Array<{front: string|null, back: string|null}>}
 */
export function unpairLayouts(db) {
    const keys = [];
    if (db && typeof db === 'object') {
        for (const [key, record] of Object.entries(db)) {
            if (getRecordCardCount(record) > 0) {
                keys.push(key);
            }
        }
    }
    keys.sort(naturalCompareNames);
    return keys.map(key => ({ front: key, back: null }));
}

/**
 * Moves or swaps a layout item between any two slots in the 2-column pair grid.
 * Preserves row alignment: dropping into a Back slot leaves empty Back slots above untouched.
 * Only rows where BOTH front and back become null are removed.
 *
 * @param {Array<{front: string|null, back: string|null}>} pairs
 * @param {number} srcRow
 * @param {'front'|'back'} srcSide
 * @param {number} dstRow
 * @param {'front'|'back'} dstSide
 * @returns {Array<{front: string|null, back: string|null}>}
 */
export function moveLayoutPairSlot(pairs, srcRow, srcSide, dstRow, dstSide) {
    if (!Array.isArray(pairs)) return [];
    const next = pairs.map(p => ({ front: p?.front ?? null, back: p?.back ?? null }));

    if (srcSide !== 'front' && srcSide !== 'back') return next;
    if (dstSide !== 'front' && dstSide !== 'back') return next;
    if (srcRow < 0 || srcRow >= next.length) return next;
    if (dstRow < 0 || dstRow > next.length) return next;
    if (srcRow === dstRow && srcSide === dstSide) return next;

    const srcKey = next[srcRow][srcSide];
    if (!srcKey) return next;

    if (dstRow === next.length) {
        next.push({ front: null, back: null });
    }

    const dstKey = next[dstRow][dstSide];
    next[dstRow][dstSide] = srcKey;
    next[srcRow][srcSide] = dstKey;

    return next.filter(p => p.front !== null || p.back !== null);
}

/**
 * Computes sequential 1-based (or custom startNumber) card number ranges per row,
 * adaptive zero-padding width, and card count mismatch info.
 *
 * @param {Array<{front: string|null, back: string|null}>} pairs
 * @param {object} db
 * @param {number} [startNumber=1]
 * @returns {{
 *   padWidth: number,
 *   totalSlots: number,
 *   rows: Array<{
 *     rowIndex: number,
 *     front: string|null,
 *     back: string|null,
 *     frontCount: number,
 *     backCount: number,
 *     slots: number,
 *     startNum: number,
 *     endNum: number,
 *     hasMismatch: boolean,
 *   }>
 * }}
 */
export function getRowCardRanges(pairs, db, startNumber = 1) {
    const start = Math.max(0, Math.floor(Number.isFinite(Number(startNumber)) ? Number(startNumber) : 1));
    let cursor = start;
    const rows = [];

    if (Array.isArray(pairs)) {
        for (let i = 0; i < pairs.length; i++) {
            const pair = pairs[i] || {};
            const front = pair.front || null;
            const back = pair.back || null;
            const frontCount = front && db ? getRecordCardCount(db[front]) : 0;
            const backCount = back && db ? getRecordCardCount(db[back]) : 0;
            const slots = Math.max(frontCount, backCount);
            const rowStart = cursor;
            const rowEnd = slots > 0 ? cursor + slots - 1 : cursor;
            const hasMismatch = Boolean(front && back && frontCount !== backCount);

            rows.push({
                rowIndex: i,
                front,
                back,
                frontCount,
                backCount,
                slots,
                startNum: rowStart,
                endNum: rowEnd,
                hasMismatch,
            });

            cursor += slots;
        }
    }

    const totalSlots = cursor - start;
    const maxCardNum = totalSlots > 0 ? cursor - 1 : start;
    const padWidth = Math.max(2, String(Math.max(0, maxCardNum)).length);

    return { padWidth, totalSlots, rows };
}

/**
 * Formats an exported card filename for paired Front/Back export.
 * Example: `001a.png`, `001b.png`, `001a-deck.png`
 *
 * @param {{cardNum: number, padWidth: number, side: 'a'|'b', prefix?: string, ext: string}} opts
 * @returns {string}
 */
export function formatPairedCardName({ cardNum, padWidth, side, prefix = '', ext }) {
    const numStr = String(cardNum).padStart(padWidth, '0');
    const cleanPrefix = normalizeExportPrefix(prefix);
    const suffix = cleanPrefix ? `-${cleanPrefix}` : '';
    return `${numStr}${side}${suffix}.${ext}`;
}

/**
 * Matches a File's name to a key in coordsDatabase (exact match, then basename prefix up to dot).
 * @param {string} fileName
 * @param {object} db
 * @returns {string|null}
 */
export function matchFileToDbKey(fileName, db) {
    if (!fileName || !db || typeof db !== 'object') return null;
    if (Object.prototype.hasOwnProperty.call(db, fileName)) {
        return fileName;
    }
    if (fileName.includes('#page_')) {
        return null;
    }
    const lastDotIndex = fileName.lastIndexOf('.');
    if (lastDotIndex !== -1) {
        const prefix = fileName.substring(0, lastDotIndex + 1);
        for (const key of Object.keys(db)) {
            if (key.includes('#page_')) continue;
            if (key.startsWith(prefix)) {
                return key;
            }
        }
    }
    return null;
}

/**
 * Builds an ordered batch export plan following the Front/Back pairing table.
 *
 * @param {{
 *   files: Array<{name: string}>,
 *   db: object,
 *   pairs?: Array<{front: string|null, back: string|null}>,
 *   startNumber?: number,
 *   rawPrefix?: string,
 *   ext?: string,
 * }} opts
 * @returns {{
 *   tasks: Array<{
 *     file: object,
 *     dbKey: string,
 *     record: object,
 *     side: 'a'|'b',
 *     rowIndex: number,
 *     startCardNum: number,
 *     padWidth: number,
 *     cleanPrefix: string,
 *   }>,
 *   notFound: string[],
 *   padWidth: number,
 *   totalCardsToExport: number,
 * }}
 */
export function buildPairedExportPlan({
    files,
    db,
    pairs = [],
    startNumber = 1,
    rawPrefix = '',
    ext = 'png',
}) {
    const start = Math.max(0, Math.floor(Number.isFinite(Number(startNumber)) ? Number(startNumber) : 1));
    const cleanPrefix = normalizeExportPrefix(rawPrefix);
    const fileByDbKey = new Map();
    const notFound = [];

    for (const file of (files || [])) {
        const dbKey = matchFileToDbKey(file.name, db);
        const record = dbKey ? db[dbKey] : null;
        const count = getRecordCardCount(record);
        if (!dbKey || !record || count === 0) {
            notFound.push(file.name);
            continue;
        }
        if (!fileByDbKey.has(dbKey)) {
            fileByDbKey.set(dbKey, { file, dbKey, record, count });
        }
    }

    const syncedPairs = syncLayoutPairs(db, pairs);
    const activeRows = [];
    for (let i = 0; i < syncedPairs.length; i++) {
        const row = syncedPairs[i];
        const hasFrontFile = Boolean(row.front && fileByDbKey.has(row.front));
        const hasBackFile = Boolean(row.back && fileByDbKey.has(row.back));
        if (!hasFrontFile && !hasBackFile) continue;

        const frontCount = row.front ? getRecordCardCount(db[row.front]) : 0;
        const backCount = row.back ? getRecordCardCount(db[row.back]) : 0;
        const slots = Math.max(frontCount, backCount);
        activeRows.push({ rowIndex: i, row, hasFrontFile, hasBackFile, slots });
    }

    let cursor = start;
    const rawTasks = [];
    let totalCardsToExport = 0;

    for (const item of activeRows) {
        const { rowIndex, row, hasFrontFile, hasBackFile, slots } = item;
        if (hasFrontFile) {
            const entry = fileByDbKey.get(row.front);
            rawTasks.push({
                file: entry.file,
                dbKey: entry.dbKey,
                record: entry.record,
                side: 'a',
                rowIndex,
                startCardNum: cursor,
            });
            totalCardsToExport += entry.count;
        }
        if (hasBackFile) {
            const entry = fileByDbKey.get(row.back);
            rawTasks.push({
                file: entry.file,
                dbKey: entry.dbKey,
                record: entry.record,
                side: 'b',
                rowIndex,
                startCardNum: cursor,
            });
            totalCardsToExport += entry.count;
        }
        cursor += slots;
    }

    const totalSlots = cursor - start;
    const maxCardNum = totalSlots > 0 ? cursor - 1 : start;
    const padWidth = Math.max(2, String(Math.max(0, maxCardNum)).length);

    const tasks = rawTasks.map(task => ({
        ...task,
        padWidth,
        cleanPrefix,
        ext,
    }));

    return {
        tasks,
        notFound,
        padWidth,
        totalCardsToExport,
    };
}
