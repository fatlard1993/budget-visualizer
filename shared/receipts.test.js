import { describe, expect, test } from 'bun:test';

import { guessCategory, receiptItemTree, receiptSplits, withFiledItems, withReceipts } from './receipts';

describe('guessCategory', () => {
	test('reads what an item is from its name', () => {
		expect(guessCategory('Huggies Little Snugglers Diapers, Size 1')).toBe('Kids');
		expect(guessCategory('Tidy Cats Clumping Litter 35 lb')).toBe('Pets');
		expect(guessCategory('Folgers Classic Roast Coffee')).toBe('Groceries');
		expect(guessCategory('USB-C Cable 6ft')).toBe('Shopping');
	});
});

describe('receiptSplits', () => {
	const items = [
		{ order: '111', date: '2026-03-01', item: 'Diapers Size 2', total: 30 },
		{ order: '111', date: '2026-03-01', item: 'Ground Coffee', total: 10 },
		{ order: '222', date: '2026-03-05', item: 'USB-C Cable', total: 12 },
	];
	const transactions = [
		{ id: 'a', date: '2026-03-03', amount: -40, payee: 'Amazon' },
		{ id: 'b', date: '2026-03-06', amount: -12, payee: 'Amazon' },
		{ id: 'c', date: '2026-03-03', amount: -40, payee: 'Corner Market' },
	];

	test("splits a charge by what its order's items cost, when they span categories", () => {
		expect(receiptSplits(transactions, items).map(each => [each.transaction.id, each.order, each.text])).toEqual([
			['a', '111', 'Kids 75, Groceries 25'],
			['b', '222', ''],
		]);
	});

	test('applies them to the ledger on their own, leaving what you labeled yourself', () => {
		const litter = [...items, { order: '333', date: '2026-03-08', item: 'Clumping Cat Litter', total: 20 }];
		const ledger = withReceipts(
			[
				...transactions,
				{ id: 'd', date: '2026-03-09', amount: -20, payee: 'Amazon', category: 'Shopping' },
			],
			litter,
		);

		expect(ledger.map(each => [each.id, each.split ?? '', each.category ?? ''])).toEqual([
			['a', 'Kids 75, Groceries 25', ''],
			['b', '', ''],
			['c', '', ''],
			['d', '', 'Pets'],
		]);

		const labeled = withReceipts(
			[{ id: 'a', date: '2026-03-03', amount: -40, payee: 'Amazon', category: 'Home', label: 'l', bank: { category: 'Shopping' } }],
			items,
		);

		expect(labeled[0].split).toBeUndefined();
	});
});

describe('learned splits', () => {
	test("share a store's charges without a receipt the way its receipts usually are", () => {
		const items = [];
		const transactions = [];

		for (const [index, day] of ['01', '08', '15'].entries()) {
			items.push(
				{ order: `o${index}`, date: `2026-04-${day}`, item: 'Diapers', total: 25 },
				{ order: `o${index}`, date: `2026-04-${day}`, item: 'Coffee', total: 75 },
			);
			transactions.push({ id: `t${index}`, date: `2026-04-${day}`, amount: -100, payee: 'Costco 0100 Springfield WA' });
		}

		transactions.push(
			{ id: 'plain', date: '2026-05-02', amount: -60, payee: 'Costco 0100 Springfield WA' },
			{ id: 'fuel', date: '2026-05-03', amount: -40, payee: 'Costco 0100 Springfield WA', category: 'Gas' },
		);

		const ledger = withReceipts(transactions, items);

		expect(ledger.find(each => each.id === 'plain')).toMatchObject({ split: 'Kids 25, Groceries 75', receipt: { learned: 3 } });
		expect(ledger.find(each => each.id === 'fuel').split).toBeUndefined();
	});
});

describe('filed receipt items', () => {
	test('win over the guess on every receipt, and gather by name', () => {
		const items = [
			{ order: '1', date: '2026-01-01', item: 'KS TOWEL', total: 20 },
			{ order: '2', date: '2026-02-01', item: 'ks towel ', total: 21 },
			{ order: '2', date: '2026-02-01', item: 'COFFEE', total: 9 },
		];
		const filed = withFiledItems(items, [{ name: 'KS TOWEL', category: 'Home' }]);

		expect(filed.map(item => item.category)).toEqual(['Home', 'Home', undefined]);
		expect(receiptItemTree(filed)).toEqual([
			{ name: 'KS TOWEL', category: 'Home', count: 2, total: 41, store: '', first: '2026-01-01', last: '2026-02-01', lastPrice: 21 },
			{ name: 'COFFEE', category: 'Groceries', count: 1, total: 9, store: '', first: '2026-02-01', last: '2026-02-01', lastPrice: 9 },
		]);
	});
});
