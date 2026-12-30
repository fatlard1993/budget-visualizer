import { describe, expect, test } from 'bun:test';

import { backVersion, targetFor, targetsOver, versionFor } from './budgetVersions';

const lines = [
	{ id: 'food', name: 'Groceries', amount: 1800, match: ['groceries'] },
	{ id: 'ai', name: 'Voice app', amount: 20, match: ['voiceco'] },
];
const versions = [
	{ name: '2024', from: '2024-01', to: '2024-12', targets: { food: 1400 } },
	{ name: '2025', from: '2025-01', to: '2025-12', targets: { food: 1600, ai: 100 } },
];

describe('budget versions', () => {
	test('a month is judged by the version that held then, or the live budget after them', () => {
		expect(versionFor('2024-06', versions).name).toBe('2024');
		expect(versionFor('2026-03', versions)).toBeNull();
		expect([targetFor(lines[0], '2024-06', versions), targetFor(lines[1], '2024-06', versions)]).toEqual([1400, 0]);
		expect(targetFor(lines[1], '2025-02', versions)).toBe(100);
		expect(targetFor(lines[0], '2026-03', versions)).toBe(1800);
	});

	test('averages a line\'s targets across a span that crosses versions', () => {
		expect(targetsOver(lines, ['2024-12', '2025-01'], versions).food).toEqual({ values: [1400, 1600], average: 1500 });
	});

	test('draws a rough past version from what was spent, rounded to $5, one-time projects left out', () => {
		const version = backVersion(
			lines,
			[
				{ id: 'a', date: '2024-01-04', payee: 'Grocer', category: 'Groceries', amount: -1002 },
				{ id: 'b', date: '2024-02-04', payee: 'Grocer', category: 'Groceries', amount: -1398 },
				{ id: 'c', date: '2024-02-09', payee: 'Grocer', category: 'Groceries', amount: -900, once: 'yes' },
			],
			'2024-01',
			'2024-02',
		);

		expect(version).toEqual({ from: '2024-01', to: '2024-02', targets: { food: 1200 } });
	});
});
