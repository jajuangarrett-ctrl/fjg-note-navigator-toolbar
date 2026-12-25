export interface NavigatorCandidate {
    path: string;
    title: string;
    isFolder: boolean;
}

export function navigatorWords(value: string): string {
    return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function rankNavigatorResults<T extends NavigatorCandidate>(candidates: Iterable<T>, rawQuery: string): T[] {
    const query = navigatorWords(rawQuery);
    const literal = rawQuery.trim().toLowerCase();
    if (!literal) return [];
    const tokens = query ? query.split(' ') : [];
    const isInitialism = /^[a-z]{3,8}$/.test(query);
    const seen = new Set<string>();
    const ranked: { item: T; tier: number; title: string }[] = [];
    for (const item of candidates) {
        if (seen.has(item.path)) continue;
        seen.add(item.path);
        const title = navigatorWords(item.title);
        const fullPath = item.path.toLowerCase();
        let tier: number;
        if (item.title.toLowerCase() === literal || (!item.isFolder && fullPath.split('/').pop() === literal)) tier = 0;
        else if (query && title === query) tier = 1;
        else if (fullPath === literal || (!item.isFolder && fullPath.slice(0, -3) === literal)) tier = 2;
        else if (query && title.startsWith(query + ' ')) tier = 3;
        else if (query && (` ${title} `).includes(` ${query} `)) tier = 4;
        else if (tokens.length > 1 && tokens.every(token => title.split(' ').includes(token))) tier = 5;
        else if (query && title.startsWith(query)) tier = 6;
        else if (query && title.includes(query)) tier = 7;
        else if (isInitialism && title.split(' ').filter(word => !['of', 'and', 'the', 'for'].includes(word))
            .map(word => word[0]).join('') === query) tier = 8;
        else if (fullPath.includes(literal) || (query && navigatorWords(item.path).includes(query))) tier = 9;
        else continue;
        ranked.push({ item, tier, title });
    }
    ranked.sort((a, b) => a.tier - b.tier || a.title.length - b.title.length ||
        a.title.localeCompare(b.title) || Number(b.item.isFolder) - Number(a.item.isFolder) ||
        a.item.path.localeCompare(b.item.path));
    return ranked.map(result => result.item);
}

/** Group labels only: paths remain exact, including punctuation and whitespace. */
export function groupNavigatorFolders<T extends NavigatorCandidate>(items: Iterable<T>): { title: string; entries: T[] }[] {
    const groups = new Map<string, T[]>(), seen = new Set<string>();
    for (const item of items) {
        if (!item.isFolder || seen.has(item.path)) continue;
        seen.add(item.path);
        const key = navigatorWords(item.title);
        const group = groups.get(key) ?? [];
        group.push(item);
        groups.set(key, group);
    }
    const compareLocation = (a: T, b: T) => {
        const ap = a.path.split('/'), bp = b.path.split('/');
        // Actual numbered roots and their direct children precede nested lookalikes.
        const tier = (parts: string[]) => /^\d{2}(?:\s|$)/.test(parts[0]) && parts.length <= 2 ? parts.length - 1 : 2;
        return tier(ap) - tier(bp) || ap.length - bp.length || a.path.localeCompare(b.path);
    };
    const mainTier = (entries: T[]) => Math.min(...entries.map(item => {
        const parts = item.path.split('/');
        return /^\d{2}(?:\s|$)/.test(parts[0]) && parts.length <= 3 ? parts.length - 1 : 3;
    }));
    return [...groups.entries()].sort(([a, aa], [b, bb]) => mainTier(aa) - mainTier(bb) || a.localeCompare(b, undefined, { numeric: true }))
        .map(([, entries]) => {
            entries.sort(compareLocation);
            return { title: entries[0].title, entries };
        });
}
