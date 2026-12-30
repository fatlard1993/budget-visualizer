import { describe, expect, test } from 'bun:test';

import { payrollShift, takeHomeCost, throughWorkOrDebt, workMatch } from './payroll';

describe('takeHomeCost', () => {
	test('a 401k dollar skips income tax; an HSA dollar skips payroll tax too', () => {
		expect(takeHomeCost('Corner Market 401(k)', 22)).toBeCloseTo(0.78);
		expect(takeHomeCost('Corner Market HSA', 22)).toBeCloseTo(0.7035);
	});
});

describe('payrollShift', () => {
	const accounts = [
		{ name: 'Corner Market 401(k)', contribution: 750, match: 0, paystub: true },
		{ name: 'Corner Market HSA', contribution: 400, match: 300, paystub: true },
		{ name: 'Old 401k', contribution: 0, match: 0 },
	];

	test('frees take-home, less tax, for what goes in less', () => {
		const shift = payrollShift(accounts, { 'Corner Market 401(k)': 0 }, 22);

		expect(shift.map(plan => [plan.name, plan.now, Math.round(plan.takeHome)])).toEqual([
			['Corner Market 401(k)', 0, 585],
			['Corner Market HSA', 400, 0],
		]);
	});

	test('more in costs take-home', () => {
		expect(payrollShift(accounts, { 'Corner Market HSA': 500 }, 22)[1].takeHome).toBeCloseTo(-70.35);
	});
});

describe('throughWorkOrDebt', () => {
	test('a 401k without a match loses to a debt costing more than growth', () => {
		expect(throughWorkOrDebt({ name: '401k', debtRate: 16.74, growth: 6, bracket: 22 }).better).toBe('debt');
		expect(throughWorkOrDebt({ name: '401k', debtRate: 4, growth: 6, bracket: 22 }).better).toBe('work');
	});

	test('a match keeps a 401k', () => {
		expect(throughWorkOrDebt({ name: '401k', match: 100, debtRate: 20, growth: 6, bracket: 22 })).toMatchObject({
			better: 'work',
			why: 'match',
		});
	});

	test("an HSA's head start lasts until the debt's rate overtakes it", () => {
		const invested = throughWorkOrDebt({ name: 'HSA', debtRate: 16.74, growth: 6, bracket: 22 });
		const cash = throughWorkOrDebt({ name: 'HSA', debtRate: 16.74, growth: 0, bracket: 22 });

		expect(invested.headStart).toBeCloseTo(42.1, 0);
		expect(invested).toMatchObject({ better: 'spend' });
		expect(invested.breakEven).toBeCloseTo(3.66, 1);
		expect(cash.breakEven).toBeCloseTo(2.27, 1);
		expect(throughWorkOrDebt({ name: 'HSA', debtRate: 3, growth: 6, bracket: 22 }).better).toBe('work');
	});
});

describe('workMatch', () => {
	const plan = (name, extra) => ({ name, kind: 'retirement', ...extra });

	test('finds a match on an account no paystub pays into', () => {
		expect(workMatch([plan('HSA', { matchSeen: 300 }), plan('401k', { matchSeen: 225 })])).toEqual({
			answer: 'match',
			name: '401k',
			match: 225,
		});
	});

	test('says none only when something says so, whatever an old plan leaves out', () => {
		expect(workMatch([plan('Old 401k'), plan('401k', { matchSeen: 0 })])).toEqual({ answer: 'none', name: '401k' });
		expect(workMatch([plan('401k')])).toEqual({ answer: 'unknown', name: '401k' });
	});

	test('expects none of an HSA or an IRA', () => {
		expect(workMatch([plan('HSA'), plan('Roth IRA'), { name: 'Savings', kind: 'cash' }])).toEqual({ answer: 'no plan' });
	});
});
