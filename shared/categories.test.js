import { describe, expect, test } from 'bun:test';

import {
	categoryTree,
	parseSplit,
	splitText,
	suspectLabels,
	tidyOf,
	uncategorizedPlaces,
	withSplits,
	withTidyCategories,
} from './categories';

describe('tidy categories', () => {
	test('fold near-duplicates, keep the rest, and let a choice win', () => {
		expect(tidyOf('Fast Food')).toBe('Eating out');
		expect(tidyOf('Groceries')).toBe('Groceries');
		expect(tidyOf('Transfer')).toBe('Transfer');
		expect(tidyOf('Fast Food', { 'Fast Food': 'Treats' })).toBe('Treats');
	});

	test("keep the bank's word beside each and count what feeds each", () => {
		const tidied = withTidyCategories(
			[{ category: 'Fast Food' }, { category: 'Restaurants' }, { category: 'Fast Food' }, { category: 'Groceries' }],
			[{ name: 'Groceries', into: 'Food at home' }],
		);

		expect(tidied[0]).toEqual({ category: 'Eating out', bankCategory: 'Fast Food' });
		expect(categoryTree(tidied)).toEqual([
			{ name: 'Eating out', count: 3, from: [{ name: 'Fast Food', count: 2 }, { name: 'Restaurants', count: 1 }] },
			{ name: 'Food at home', count: 1, from: [{ name: 'Groceries', count: 1 }] },
		]);
	});
});

describe('uncategorized places', () => {
	const transactions = [
		{ date: '2026-01-02', amount: -40, payee: 'VALLEY FEED 0100 ANYTOWN WA', category: 'Uncategorized' },
		{ date: '2026-02-02', amount: -60, payee: 'Valley Feed 0100 Anytown WA', category: 'Uncategorized' },
		{ date: '2026-02-03', amount: -25, payee: 'PayPal Purchase', category: 'Uncategorized' },
		{ date: '2026-02-04', amount: -30, payee: 'Venmo', category: 'Uncategorized' },
		{ date: '2026-02-05', amount: -10, payee: 'Valley Feed', category: 'Groceries' },
	];

	test('groups them by place, the most money first, marking places that sell all sorts', () => {
		expect(uncategorizedPlaces(transactions)).toEqual([
			expect.objectContaining({ count: 2, total: 100, last: '2026-02-02', mixed: false }),
			expect.objectContaining({ name: 'PayPal Purchase', count: 1, mixed: true }),
		]);
	});

	test('a filed place moves every charge from it', () => {
		const [place] = uncategorizedPlaces(transactions);
		const tidied = withTidyCategories(transactions, [], [{ name: place.key, category: 'Farm & Fence' }]);

		expect(tidied.map(each => each.category)).toEqual([
			'Farm & Fence',
			'Farm & Fence',
			'Uncategorized',
			'Uncategorized',
			'Groceries',
		]);
	});
});

describe('splits', () => {
	test('read forgivingly and add up to one', () => {
		expect(parseSplit('Groceries 70, Home: 20, Kids=10%')).toEqual([
			{ category: 'Groceries', share: 0.7 },
			{ category: 'Home', share: 0.2 },
			{ category: 'Kids', share: 0.1 },
		]);
		expect(parseSplit('Groceries')).toEqual([]);
		expect(splitText(parseSplit('A 1, B 3'))).toBe('A 25, B 75');
	});

	test("share a charge across categories, its own split over its place's", () => {
		const parts = withSplits(
			[
				{ id: 'a', amount: -100, payee: 'Big Box 0100 Anytown WA', category: 'Shopping' },
				{ id: 'b', amount: -50, payee: 'Big Box 0100 Anytown WA', category: 'Shopping', split: 'Kids 80, Home 20' },
				{ id: 'c', amount: -10, payee: 'Elsewhere', category: 'Gas' },
			],
			[{ name: 'big box anytown', split: 'Groceries 60, Home 40' }],
		);

		expect(parts.map(part => [part.id, part.category, part.amount, part.splitOf])).toEqual([
			['a~0', 'Groceries', -60, 'a'],
			['a~1', 'Home', -40, 'a'],
			['b~0', 'Kids', -40, 'b'],
			['b~1', 'Home', -10, 'b'],
			['c', 'Gas', -10, undefined],
		]);
	});
});

describe('suspectLabels', () => {
	test('finds a charge filed apart from the rest of its place, not what you filed yourself', () => {
		const at = (id, category, extra = {}) => ({ id, amount: -20, payee: 'Main Street Grocer', category, ...extra });
		const suspects = suspectLabels([
			at('1', 'Groceries'),
			at('2', 'Groceries'),
			at('3', 'Groceries'),
			at('4', 'Groceries'),
			at('4b', 'Groceries'),
			at('4c', 'Groceries'),
			at('5', 'Shopping'),
			at('6', 'Kids', { label: 'l', bank: { category: 'Groceries' } }),
		]);

		expect(suspects.map(each => [each.transaction.id, each.majority, each.count, each.of])).toEqual([['5', 'Groceries', 6, 8]]);
	});
});

describe('a place going by another name', () => {
	test('reads as that name everywhere, the bank\'s words kept underneath', () => {
		const [old, current] = withTidyCategories(
			[
				{ payee: 'Oldname Web Oldnameweb', category: 'Uncategorized', amount: -120 },
				{ payee: 'Tractor Credit Ser Payments', category: 'Home', amount: -120 },
			],
			[],
			[
				{ name: 'oldname web oldnameweb', rename: 'Tractor Financial', category: 'Home' },
				{ name: 'tractor credit ser', rename: 'Tractor Financial' },
			],
		);

		expect(old).toMatchObject({ payee: 'Tractor Financial', category: 'Home', bank: { payee: 'Oldname Web Oldnameweb' } });
		expect(current).toMatchObject({ payee: 'Tractor Financial', category: 'Home' });
	});
});
