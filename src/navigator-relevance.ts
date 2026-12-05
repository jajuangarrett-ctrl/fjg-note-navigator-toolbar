export interface NavigatorCandidate {
    path: string;
    title: string;
    isFolder: boolean;
}

function words(value: string): string {
    return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function rankNavigatorResults<T extends NavigatorCandidate>(candidates: Iterable<T>, rawQuery: string): T[] {
    const query = words(rawQuery);
    const literal = rawQuery.trim().toLowerCase();
    if (!literal) return [];
    const tokens = query ? query.split(' ') : [];
    const isInitialism = /^[a-z]{3,8}$/.test(query);
    const seen = new Set<string>();
    const ranked: { item: T; tier: number; title: string }[] = [];
    for (const item of candidates) {
        if (seen.has(item.path)) continue;
        seen.add(item.path);
        const title = words(item.title);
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
        else if (fullPath.includes(literal) || (query && words(item.path).includes(query))) tier = 9;
        else continue;
        ranked.push({ item, tier, title });
    }
    ranked.sort((a, b) => a.tier - b.tier || a.title.length - b.title.length ||
        a.title.localeCompare(b.title) || Number(b.item.isFolder) - Number(a.item.isFolder) ||
        a.item.path.localeCompare(b.item.path));
    return ranked.map(result => result.item);
}
