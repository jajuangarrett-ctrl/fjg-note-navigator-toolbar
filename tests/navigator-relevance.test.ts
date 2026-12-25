import { test } from 'node:test';
import { deepEqual } from 'node:assert/strict';
import { rankNavigatorResults, groupNavigatorFolders } from '../src/navigator-relevance.ts';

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


test('same-name groups preserve exact paths, alphabetize own names and prioritize primary numbered locations', () => {
    const paths = ['Users/franklingarrett/FJG Vault/02 Programs/Basic-Needs',
        '08 Tasks/Inbox/Files/Event/Basic Needs', '02 Programs/Basic-Needs',
        '02 Programs/Basic-Needs/Basic Needs Tasks', '02 Programs/Basic-Needs/Basic Needs Form',
        '02 Programs/Basic-Needs ', '02 Programs/Other/Basic Needs', '02 Programs/Other/BASIC.NEEDS'];
    const result = groupNavigatorFolders([...paths.map(folder), folder(paths[2])]);
    deepEqual(result.map(g => g.title), ['Basic-Needs', 'Basic Needs Form', 'Basic Needs Tasks']);
    deepEqual(result[0].entries[0].path, '02 Programs/Basic-Needs');
    deepEqual(new Set(result.flatMap(g => g.entries.map(e => e.path))), new Set(paths));
    deepEqual(result.flatMap(g => g.entries).length, paths.length);
});

test('every numbered root precedes nested namesakes without hiding nested physical paths', () => {
    for (const name of ['00 Inbox', '01 Projects', '02 Programs', '03 Areas', '09 Thoughts']) {
        const items = ['Copy/' + name, '02 Programs/Archive/' + name, name].map(folder);
        const group = groupNavigatorFolders(items)[0];
        deepEqual(group.entries[0].path, name);
        deepEqual(group.entries.length, 3);
    }
});
