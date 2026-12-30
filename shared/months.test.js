import { describe, expect, it } from 'bun:test';

import { daysIn, monthDetail, monthRange, trendsOf } from './months';

const lines = [
	{ id: 'g', name: 'Groceries', monthly: 500, match: ['safeway'] },
	{ id: 'n', name: 'Netflix', monthly: 20 },
];
const income = [{ id: 'p', name: 'Paycheck', match: ['acme'] }];
const transactions = [
	{ id: '1', date: '2026-09-02', payee: 'Safeway', amount: -120 },
	{ id: '2', date: '2026-09-15', payee: 'Netflix', amount: -20 },
	{ id: '3', date: '2026-09-15', payee: 'Acme Payroll', amount: 3000 },
	{ id: '4', date: '2026-09-20', payee: 'Venmo', amount: -60 },
	{ id: '5', date: '2026-09-21', payee: 'Transfer to savings', amount: -500, category: 'Transfer' },
	{ id: '6', date: '2026-10-03', payee: 'Safeway', amount: -300 },
	{ id: '7', date: '2026-10-08', payee: 'Refund', amount: 25 },
];

describe('monthRange and daysIn', () => {
	it('walks months across a year end', () => {
		expect(monthRange('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
		expect(daysIn('2028-02')).toBe(29);
	});
});

describe('monthDetail', () => {
	const detail = monthDetail({ transactions, lines, income }, '2026-09');

	it('totals the month without transfers', () => {
		expect(detail).toMatchObject({ in: 3000, out: 200, net: 2800, count: 4 });
	});

	it('gives each line its actual and plan, and puts the rest by category', () => {
		expect(detail.lines.map(line => [line.name, line.actual, line.planned])).toEqual([
			['Groceries', 120, 500],
			['Netflix', 20, 20],
		]);
		expect(detail.unplanned.map(entry => [entry.category, entry.actual])).toEqual([['Venmo, Zelle & cash', 60]]);
		expect(detail.income).toEqual([{ id: 'p', name: 'Paycheck', actual: 3000 }]);
	});

	it('spreads the month over its days, biggest charge first', () => {
		expect(detail.days).toHaveLength(30);
		expect(detail.days[14]).toEqual({ day: 15, in: 3000, out: 20 });
		expect(detail.biggest[0].payee).toBe('Safeway');
	});
});

describe('trendsOf', () => {
	const trends = trendsOf({ transactions, lines }, ['2026-08', '2026-09', '2026-10']);

	it('flows month by month, empty months included', () => {
		expect(trends.months.map(month => month.net)).toEqual([0, 2800, -275]);
	});

	it('reads each line across the window, with the unbudgeted as a row of its own', () => {
		const groceries = trends.lines.find(line => line.name === 'Groceries');

		expect(groceries.values).toEqual([0, 120, 300]);
		expect(groceries.average).toBe(140);
		expect(trends.lines.at(-1)).toMatchObject({ id: null, values: [0, 60, 0] });
	});
});
