import { describe, expect, it, test } from 'bun:test';

import { actuals, assignIncome, assignSpending, assignTransactions, isLumpy, monthPace, monthsEnding, periodMonths, recentMonths } from './actuals';

const t = (date, payee, amount, category, parentCategory) => ({ date, payee, amount, category, parentCategory });

const transactions = [
	t('2026-08-03', 'Acme Mortgage', -3000.4, 'Mortgage & Rent', 'Home'),
	t('2026-09-01', 'Acme Mortgage', -3000.4, 'Mortgage & Rent', 'Home'),
	t('2026-10-01', 'Acme Mortgage', -3500.04, 'Mortgage & Rent', 'Home'),
	t('2026-09-21', 'Netflix', -28.99, 'Streaming Services', 'Entertainment'),
	t('2026-09-22', 'YouTube Premium', -28.99, 'Streaming Services', 'Entertainment'),
	t('2026-10-02', 'Corner Sushi', -96, 'Restaurants', 'Food & Dining'),
	t('2026-10-03', 'Taco Time', -12, 'Fast Food', 'Food & Dining'),
	t('2026-10-04', 'Cloud Shop', -43, 'Uncategorized', 'Uncategorized'),
	t('2026-10-15', 'Acme', 5600, 'Paycheck', 'Income'),
	t('2026-10-20', 'Visa Payment', -500, 'Credit Card Payment', 'Transfer'),
	t('2026-11-02', 'Acme Mortgage', -3500.04, 'Mortgage & Rent', 'Home'),
];

const lines = [
	{ id: 'mortgage', name: 'Mortgage' },
	{ id: 'netflix', name: 'Netflix' },
	{ id: 'fun', name: 'Entertainment', match: ['Streaming Services'] },
	{ id: 'out', name: 'Eating Out', match: ['Restaurants', 'Fast Food'] },
];

describe('recentMonths', () => {
	it('is the whole months before the current one', () => {
		expect(recentMonths(new Date(2026, 10, 11))).toEqual(['2026-08', '2026-09', '2026-10']);
		expect(recentMonths(new Date(2026, 0, 5), 2)).toEqual(['2025-11', '2025-12']);
	});
});

describe('assignTransactions', () => {
	const assigned = assignTransactions(
		transactions.filter(each => each.amount < 0),
		lines,
	);

	it('lets a payee word win over a category, so Netflix is Netflix and other streaming is Entertainment', () => {
		expect(assigned.get('netflix').map(each => each.payee)).toEqual(['Netflix']);
		expect(assigned.get('fun').map(each => each.payee)).toEqual(['YouTube Premium']);
	});

	it('gives a Venmo payment marked as a purchase to the line for what it bought', () => {
		const peerLines = [
			{ id: 'peer', name: 'Venmo, Zelle & Cash', match: ['venmo', 'zelle'] },
			{ id: 'kids', name: 'Kids', match: ['Kids'] },
		];
		const bought = { payee: 'Venmo: Kim Doe', amount: -45, category: 'Kids', kind: 'purchase', label: 'x', note: 'Soccer photos' };
		const sent = { payee: 'Venmo: Kim Doe', amount: -45, category: 'Transfer' };
		const result = assignTransactions([bought, sent], peerLines);

		expect(result.get('kids')).toEqual([bought]);
		expect(result.get('peer')).toEqual([sent]);
	});

	it('matches a line by its own name in the payee, and by categories it names', () => {
		expect(assigned.get('mortgage')).toHaveLength(4);
		expect(assigned.get('out').map(each => each.payee)).toEqual(['Corner Sushi', 'Taco Time']);
	});
});

describe('actuals', () => {
	const result = actuals(
		{ transactions, lines, income: [{ id: 'job', name: 'Old Employer' }] },
		{ today: new Date(2026, 10, 11) },
	);

	it('averages each line over the last three whole months', () => {
		expect(result.months).toEqual(['2026-08', '2026-09', '2026-10']);
		expect(result.lines.mortgage.monthly).toBeCloseTo((3000.4 * 2 + 3500.04) / 3);
		expect(result.lines.mortgage.months.map(Math.round)).toEqual([3000, 3000, 3500]);
		expect(result.lines.out).toMatchObject({ monthly: 36, count: 2, payees: ['Corner Sushi', 'Taco Time'] });
	});

	it('shows what no line plans for, leaving transfers out', () => {
		expect(result.unplanned.map(({ category, monthly }) => [category, Math.round(monthly * 100) / 100])).toEqual([
			['Uncategorized', 14.33],
		]);
	});

	it('leaves a one-time project out of what a month goes on', () => {
		const built = actuals(
			{
				transactions: [...transactions, { ...t('2026-09-10', 'Corner Sushi', -900, 'Restaurants'), once: true }],
				lines,
				income: [],
			},
			{ today: new Date(2026, 10, 11) },
		);

		expect(built.lines.out.monthly).toBe(36);
	});

	it('shows income a stale line no longer catches', () => {
		expect(result.income.job.monthly).toBe(0);
		expect(result.unplannedIncome).toMatchObject({ count: 1, payees: ['Acme'] });
	});
});

describe('lumpy lines', () => {
	it('knows a line that does not land every month', () => {
		expect(isLumpy({ name: 'Car Insurance', when: 'Last (Every 6m Dec/May)' })).toBe(true);
		expect(isLumpy({ name: 'Yearly Podcast', when: 'Oct 12' })).toBe(true);
		expect(isLumpy({ name: 'Power', when: '19th (650-800 w) (240 s)' })).toBe(true);
		expect(isLumpy({ name: 'Vet', chargeEvery: 12 })).toBe(true);
		expect(isLumpy({ name: 'Netflix', when: '23rd' })).toBe(false);
	});

	it('measures a lumpy line over a year, and calls Venmo, Zelle and cash what they are', () => {
		const result = actuals(
			{
				transactions: [
					t('2025-12-01', 'Acme Insurance', -700, 'Home Insurance', 'Home'),
					t('2026-06-01', 'Acme Insurance', -710, 'Home Insurance', 'Home'),
					t('2026-10-05', 'Transfer to Venmo', -60, 'Transfer', 'Transfer'),
				],
				lines: [{ id: 'home', name: 'Home Insurance', chargeEvery: 6 }],
				income: [],
			},
			{ today: new Date(2026, 10, 11) },
		);

		expect(result.lines.home).toMatchObject({ lumpy: true, count: 2 });
		expect(result.lines.home.monthly).toBeCloseTo((700 + 710) / 12);
		expect(result.unplanned).toMatchObject([{ category: 'Venmo, Zelle & cash', monthly: 20 }]);
	});
});

describe('periods', () => {
	const today = new Date(2026, 10, 11);

	it('names one month, a year so far, or the last three months', () => {
		expect(periodMonths('2026-03', today)).toEqual(['2026-03']);
		expect(periodMonths('2025', today)).toHaveLength(12);
		expect(periodMonths('2026', today).at(-1)).toBe('2026-10');
		expect(periodMonths(undefined, today)).toEqual(['2026-08', '2026-09', '2026-10']);
		expect(monthsEnding('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
	});

	it('measures a past month', () => {
		const result = actuals({ transactions, lines, income: [] }, { today, period: '2026-09' });

		expect(result.months).toEqual(['2026-09']);
		expect(result.lines.mortgage.monthly).toBeCloseTo(3000.4);
		expect(result.lines.netflix.monthly).toBeCloseTo(28.99);
	});
});

describe('assignTransactions, the longest term', () => {
	it('gives a person their Venmo before a line that takes all of Venmo', () => {
		const lines = [
			{ id: 'v', name: 'Venmo', match: ['venmo'] },
			{ id: 'f', name: 'Family', match: ['jo smith'] },
		];
		const assigned = assignTransactions([{ id: '1', payee: 'Venmo: Jo Smith 🏠', amount: -50 }], lines);

		expect(assigned.get('f')).toHaveLength(1);
	});
});

describe('monthPace', () => {
	it("puts this month so far against where an even pace would be, everyday lines only", () => {
		const lines = [
			{ id: 'food', name: 'Groceries', amount: 1800, group: 'Regular Costs' },
			{ id: 'cash', name: 'Cash', amount: 0, group: 'Regular Costs' },
			{ id: 'vet', name: 'Vet', amount: 80, group: 'Regular Costs', chargeEvery: 12 },
			{ id: 'house', name: 'Mortgage', amount: 3700, group: 'Bills' },
		];
		const history = { months: ['2026-10', '2026-11'], lines: { food: [2000, 1200], cash: [900, 150], vet: [0, 0], house: [0, 0] } };
		const rows = monthPace(lines, history, { today: new Date(2026, 10, 15) });

		expect(rows.map(row => row.name)).toEqual(['Groceries', 'Cash']);
		expect(rows[0]).toMatchObject({ spent: 1200, pace: 900, left: 600, ahead: 300 });
		expect(rows[1]).toMatchObject({ spent: 150, target: 0, ahead: 150 });
	});
});

describe('assignIncome', () => {
	it('gives a rent line only rent, the rest of a tenant\'s money to no line', () => {
		const income = [{ id: 'rent', name: 'Rent: Kim', amount: 800, match: ['kim doe'] }];
		const rent = { payee: 'Venmo: Kim Doe', amount: 800, venmo: { note: '🏠' } };
		const gas = { payee: 'Venmo: Kim Doe', amount: 40, venmo: { note: '⛽' } };
		const result = assignIncome([rent, gas], income);

		expect(result.get('rent')).toEqual([rent]);
		expect(result.get(null)).toEqual([gas]);
	});
});

describe('assignSpending', () => {
	test('a refund from a line\'s payee takes away from that line; a paycheck or a Venmo never does', () => {
		const lines = [{ id: 'phone', name: 'Phone', match: ['verizon'] }];
		const assigned = assignSpending(
			[
				{ id: 'bill', date: '2026-03-02', payee: 'Verizon', amount: -96 },
				{ id: 'back', date: '2026-04-08', payee: 'Verizon', amount: 96, category: 'Utilities' },
				{ id: 'pay', date: '2026-04-15', payee: 'Verizon payroll', amount: 3000, category: 'Paycheck' },
				{ id: 'ven', date: '2026-04-20', payee: 'Venmo: Kim Doe verizon', amount: 40, venmo: { person: 'Kim Doe', note: 'verizon' } },
			],
			lines,
		);

		expect(assigned.get('phone').map(transaction => transaction.id)).toEqual(['bill', 'back']);
		expect(assigned.get(null)).toEqual([]);
	});
});

describe('assignTransactions, a relabeled category', () => {
	it('goes to the line naming the category you gave it before one naming the bank\'s', () => {
		const lines = [
			{ id: 'shop', name: 'Shopping', match: ['Shopping'] },
			{ id: 'farm', name: 'Farm', match: ['Farm & Fence'] },
		];
		const assigned = assignTransactions([{ id: 'x', date: '2024-03-09', payee: 'eBay', amount: -174, category: 'Farm & Fence', bankCategory: 'Shopping' }], lines);

		expect(assigned.get('farm').map(each => each.id)).toEqual(['x']);
	});
});

describe('assignTransactions, a split charge', () => {
	it('sends each part to the line for its category, even when a line names the store', () => {
		const lines = [
			{ id: 'farm', name: 'Farm', match: ['Farm & Fence', 'harbor freight'] },
			{ id: 'home', name: 'Home upkeep', match: ['Home repair'] },
		];
		const parts = [
			{ id: 'h~0', splitOf: 'h', date: '2026-02-21', payee: 'Harbor Freight Tools', amount: -40, category: 'Farm & Fence' },
			{ id: 'h~1', splitOf: 'h', date: '2026-02-21', payee: 'Harbor Freight Tools', amount: -40, category: 'Home repair' },
		];
		const assigned = assignTransactions(parts, lines);

		expect([assigned.get('farm').map(each => each.id), assigned.get('home').map(each => each.id)]).toEqual([['h~0'], ['h~1']]);
	});
});
