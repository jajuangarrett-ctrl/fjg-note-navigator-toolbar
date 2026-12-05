import { test } from 'node:test';
import { deepEqual } from 'node:assert/strict';
import { rankNavigatorResults } from '../src/navigator-relevance.ts';

const folder = (path: string) => ({ path, title: path.split('/').at(-1)!, isFolder: true });
const note = (path: string) => ({ path, title: path.split('/').at(-1)!.slice(0, -3), isFolder: false });

test('exact ABC names win even when late in a large list of descendants', () => {
    const exact = [folder('02 Programs/ABC'), note('08 Tasks/ABC.md')];
    const items = [
        ...Array.from({length: 2200}, (_, i) => note(`02 Programs/ABC/Meeting ${i}.md`)),
        note('00 Inbox/Meeting ABC Planning.md'), ...exact,
    ];
    const ranked = rankNavigatorResults(items, '  aBC   ');
    deepEqual(ranked.slice(0, 2), exact);
    deepEqual(ranked.length, items.length);
});

test('whole words beat partial title matches, acronyms beat path-only matches', () => {
    const items = [
        folder('02 Programs/ABC/About'),
        folder('02 Programs/Annual Budget Check'),
        note('02 Programs/ABCraft.md'),
        note('00 Inbox/Meeting ABC planning.md'),
        folder('02 Programs/ABC Tasks'),
    ];
    deepEqual(rankNavigatorResults(items, 'abc'), [...items].reverse());
});

test('accents, literal filenames and path qualifiers work; duplicate paths are removed', () => {
    const file = note('02 Programs/Café–Lead.md');
    deepEqual(rankNavigatorResults([file, file], 'cafe lead'), [file]);
    deepEqual(rankNavigatorResults([file], 'Café–Lead.md'), [file]);
    deepEqual(rankNavigatorResults([file], '02 Programs/Café–Lead.md'), [file]);
    deepEqual(rankNavigatorResults([file], '  '), []);
});
