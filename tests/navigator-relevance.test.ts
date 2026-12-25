import { test } from 'node:test';
import { deepEqual } from 'node:assert/strict';
import { rankNavigatorResults, sortNavigatorFolders } from '../src/navigator-relevance.ts';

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


test('flat folder rows preserve exact paths and put primary namesakes first', () => {
    const paths = ['Users/franklingarrett/FJG Vault/02 Programs/Basic-Needs',
        '08 Tasks/Inbox/Files/Event/Basic Needs', '02 Programs/Basic-Needs',
        '02 Programs/Basic-Needs/Basic Needs Tasks', '02 Programs/Basic-Needs/Basic Needs Form',
        '02 Programs/Basic-Needs ', '02 Programs/Other/Basic Needs', '02 Programs/Other/BASIC.NEEDS'];
    const result = sortNavigatorFolders([...paths.map(folder), folder(paths[2])]);
    deepEqual(result[0].path, '02 Programs/Basic-Needs');
    deepEqual(result.slice(-2).map(g => g.title), ['Basic Needs Form', 'Basic Needs Tasks']);
    deepEqual(new Set(result.map(e => e.path)), new Set(paths));
    deepEqual(result.length, paths.length);
});

test('every numbered root precedes nested namesakes without hiding nested physical paths', () => {
    for (const name of ['00 Inbox', '01 Projects', '02 Programs', '03 Areas', '09 Thoughts']) {
        const items = ['Copy/' + name, '02 Programs/Archive/' + name, name].map(folder);
        const rows = sortNavigatorFolders(items);
        deepEqual(rows[0].path, name);
        deepEqual(rows.length, 3);
    }
});

test('live folder names sort numbered first, then alphabetically, without a root whitelist', () => {
    const names = ['Wiki', '10 Misc', '2 Programs', '1 Daily Notes', 'Atlas', 'Calendar', 'New Root', '+'];
    deepEqual(sortNavigatorFolders(names.map(folder)).map(f=>f.path), ['1 Daily Notes', '2 Programs', '10 Misc', 'Atlas', 'Calendar', 'New Root', 'Wiki', '+']);
});
