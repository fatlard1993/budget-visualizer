import { describe, expect, it } from 'bun:test';

import {
	filterTransactions,
	groupTransactions,
	householdNames,
	householdTransfers,
	isTransfer,
	rangeFor,
	sortTransactions,
	totalsOf,
} from './ledger';

const ledger = [
	{
		date: '2026-09-03',
		payee: 'Costco',
		amount: -212.4,
		account: 'Checking',
		category: 'Groceries',
		parentCategory: 'Food & Dining',
	},
	{
		date: '2026-09-15',
		payee: 'Payroll',
		amount: 3470,
		account: 'Checking',
		category: 'Paycheck',
		parentCategory: 'Income',
	},
	{
		date: '2026-10-06',
		payee: 'YouTube Premium',
		amount: -25,
		account: 'Visa',
		category: 'Music',
		parentCategory: 'Entertainment',
	},
	{
		date: '2026-10-09',
		payee: 'Costco',
		amount: -98.1,
		account: 'Visa',
		category: 'Groceries',
		parentCategory: 'Food & Dining',
	},
	{
		date: '2026-10-20',
		payee: 'Visa Payment',
		amount: -500,
		account: 'Checking',
		category: 'Credit Card Payment',
		parentCategory: 'Transfer',
	},
	{
		date: '2026-12-01',
		payee: 'Coffee',
		amount: -6.6,
		account: 'Checking',
		category: 'Coffee Shops',
		parentCategory: 'Food & Dining',
	},
];

describe('filterTransactions', () => {
	it('leaves transfers out unless asked', () => {
		expect(isTransfer(ledger[4])).toBe(true);
		expect(filterTransactions(ledger)).toHaveLength(5);
		expect(filterTransactions(ledger, { transfers: true })).toHaveLength(6);
	});

	it('counts Venmo, Zelle and cash as spending, though the bank files them as transfers', () => {
		expect(
			isTransfer({ payee: 'Transfer to Venmo', amount: -60, category: 'Transfer', parentCategory: 'Transfer' }),
		).toBe(false);
		expect(
			isTransfer({ payee: 'Zelle Transfer', amount: -100, category: 'Transfer', parentCategory: 'Transfer' }),
		).toBe(false);
		expect(
			isTransfer({
				payee: 'Overdraft Protection Withdrawal',
				amount: -400,
				category: 'Transfer',
				parentCategory: 'Transfer',
			}),
		).toBe(true);
	});

	it('leaves out a Venmo payment marked as money passing through', () => {
		expect(isTransfer({ payee: 'Venmo: Kim Doe', peer: 'Kim Doe', amount: -500, category: 'Transfer', kind: 'transfer' })).toBe(true);
	});

	it('counts a Venmo payment relabeled as a purchase as spending', () => {
		expect(
			isTransfer({
				payee: 'Venmo: Kim Doe',
				peer: 'Kim Doe',
				amount: -1200,
				category: 'Farm & Fence',
				parentCategory: 'Transfer',
				kind: 'purchase',
			}),
		).toBe(false);
	});

	it('searches words anywhere, and exact amounts', () => {
		expect(filterTransactions(ledger, { search: 'costco' }).map(t => t.amount)).toEqual([-212.4, -98.1]);
		expect(filterTransactions(ledger, { search: 'food visa' }).map(t => t.payee)).toEqual(['Costco']);
		expect(filterTransactions(ledger, { search: '$25' }).map(t => t.payee)).toEqual(['YouTube Premium']);
	});

	it('filters by direction, dates, account and category or whole group', () => {
		expect(filterTransactions(ledger, { direction: 'in' }).map(t => t.payee)).toEqual(['Payroll']);
		expect(filterTransactions(ledger, { from: '2026-10-01', to: '2026-10-31' })).toHaveLength(2);
		expect(filterTransactions(ledger, { account: 'Visa' })).toHaveLength(2);
		expect(filterTransactions(ledger, { category: 'parent:Food & Dining' })).toHaveLength(3);
		expect(filterTransactions(ledger, { category: 'Groceries' })).toHaveLength(2);
	});
});

describe('groupTransactions', () => {
	const out = filterTransactions(ledger, { direction: 'out' });

	it('adds up months in order, filling the empty ones', () => {
		expect(groupTransactions(out, 'month').map(({ key, total }) => [key, Math.round(total * 10) / 10])).toEqual([
			['2026-09', 212.4],
			['2026-10', 123.1],
			['2026-11', 0],
			['2026-12', 6.6],
		]);
	});

	it('ranks payees and folds the rest past the limit', () => {
		const payees = groupTransactions(out, 'payee', { limit: 1 });

		expect(payees.map(({ key, count, other }) => [key, count, Boolean(other)])).toEqual([
			['Costco', 2, false],
			['2 more', 2, true],
		]);
	});

	it('keeps weekdays in week order', () => {
		expect(groupTransactions(out, 'weekday').map(group => group.key)).toEqual(['Tuesday', 'Thursday', 'Friday']);
	});
});

describe('sortTransactions and totalsOf', () => {
	it('sorts by a column, newest first by default', () => {
		expect(sortTransactions(ledger).at(0).payee).toBe('Coffee');
		expect(sortTransactions(ledger, 'amount', 'asc').at(0).payee).toBe('Visa Payment');
	});

	it('averages over the months a set spans', () => {
		const totals = totalsOf(filterTransactions(ledger, { direction: 'out' }), 'out');

		expect(totals).toMatchObject({ count: 4, months: 4 });
		expect(totals.perMonth).toBeCloseTo(342.1 / 4);
	});
});

describe('rangeFor', () => {
	it('names ranges as days', () => {
		const today = new Date(2026, 10, 11);

		expect(rangeFor('month', today)).toEqual({ from: '2026-11-01', to: '2026-11-11' });
		expect(rangeFor('12m', today)).toEqual({ from: '2025-12-01', to: '2026-11-11' });
		expect(rangeFor('lastYear', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
		expect(rangeFor('all', today)).toEqual({});
	});
});

describe('householdTransfers', () => {
	const zelle = (id, date, account, amount, payee = 'Zelle Transfer') => ({ id, date, account, amount, payee });

	it('pairs money sent from one household account with what lands in another', () => {
		const pairs = householdTransfers([
			zelle('a', '2026-10-18', 'Checking', -100),
			zelle('b', '2026-10-18', 'Her Checking', 100),
			zelle('c', '2026-11-06', 'Checking', -200, 'Transfer to Venmo'),
			zelle('d', '2026-11-06', 'Her Checking', 196.5, 'Transfer from Venmo'),
			zelle('e', '2026-10-01', 'Checking', -40),
			zelle('f', '2026-10-09', 'Her Checking', 40),
		]);

		expect([...pairs].sort()).toEqual(['a', 'b', 'c', 'd']);
	});

	it('makes a paired payment a transfer, not spending', () => {
		expect(isTransfer({ payee: 'Zelle Transfer', amount: -100, household: true })).toBe(true);
		expect(isTransfer({ payee: 'Zelle Transfer', amount: -100 })).toBe(false);
	});
});

describe('householdNames', () => {
	it('reads the names off paired Zelle', () => {
		const transactions = [
			{ id: 'a', original: 'Transfer Withdrawal - Zelle Kim Doe (800)233-2328' },
			{ id: 'b', original: 'Transfer Deposit - Zelle Pat Doe (800)233-2328' },
			{ id: 'c', original: 'Transfer Withdrawal - Zelle Someone Else (800)233-2328' },
		];

		expect(householdNames(transactions, new Set(['a', 'b']))).toEqual(['Kim Doe', 'Pat Doe']);
	});
});
