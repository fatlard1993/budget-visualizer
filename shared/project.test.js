import { describe, expect, it } from 'bun:test';

import { debtFreeDate, fastestOrder, project } from './project';

const start = new Date(2026, 10, 1);
const car = { name: 'Car', balance: 10000, rate: 6, payment: 400 };

describe('project', () => {
	it('lands the leftover in the destination and grows accounts at their rate', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 1200, rate: 12 }],
			debts: [],
			saved: 100,
			years: 1,
			start,
		});

		expect(result.months).toHaveLength(13);
		expect(result.months[1].accounts.Savings).toBeCloseTo(1200 * 1.01 + 100);
		expect(result.months.at(-1).month).toBe('2027-11');
	});

	it('adds contributions and the employer match', () => {
		const { months } = project({
			accounts: [{ name: '401k', balance: 0, contribution: 300, match: 150 }],
			debts: [],
			saved: 0,
			destination: 'Nowhere',
			years: 1,
			start,
		});

		expect(months.at(-1).accounts['401k']).toBe(12 * 450);
	});

	it('pays debts down and hands their payment on once paid off', () => {
		const { debtFree, months } = project({ accounts: [], debts: [car], saved: 0, years: 4, start });

		expect(debtFree.Car).toMatch(/^2029-/);
		expect(months.at(-1).debts.Car).toBe(0);
		expect(months.at(-1).accounts.Savings).toBeGreaterThan(0);
	});

	it('pays off sooner, and pays less interest, with extra each month', () => {
		const base = project({ accounts: [], debts: [car], saved: 500, years: 4, start });
		const extra = project({
			accounts: [],
			debts: [car],
			saved: 500,
			years: 4,
			start,
			levers: { extraDebt: { Car: 200 } },
		});

		expect(extra.debtFree.Car < base.debtFree.Car).toBe(true);
		expect(extra.interestPaid).toBeLessThan(base.interestPaid);
		expect(extra.netWorth).toBeGreaterThan(base.netWorth);
	});

	it('keeps escrow out of what a paid-off debt frees', () => {
		const { months } = project({
			accounts: [],
			debts: [{ name: 'House', balance: 0, rate: 5, payment: 1500, escrow: 500 }],
			saved: 0,
			years: 1,
			start,
		});

		expect(months[1].accounts.Savings).toBe(1000);
	});

	it('turns trimmed spending into savings', () => {
		const { months } = project({
			accounts: [],
			debts: [],
			saved: 0,
			years: 1,
			start,
			levers: { cuts: { Groceries: 100, Gas: 50 } },
		});

		expect(months.at(-1).accounts.Savings).toBe(1800);
	});
});

describe('project, paying debts down', () => {
	const card = { name: 'Card', balance: 3000, rate: 24, revolving: true };
	const loan = { name: 'Loan', balance: 3000, rate: 5, payment: 200 };

	it('holds a card still: the budget pays its interest, nothing more', () => {
		const { months } = project({ accounts: [], debts: [card], saved: 0, years: 1, start });

		expect(months.at(-1).debts.Card).toBeCloseTo(3000);
	});

	it('puts the extra on the highest rate first, and rolls a paid-off payment onto the next', () => {
		const levers = { debtExtra: 500, rollover: true };
		const result = project({ accounts: [], debts: [loan, card], saved: 500, years: 3, start, levers });

		expect(result.debtFree.Card < result.debtFree.Loan).toBe(true);

		const smallest = project({
			accounts: [],
			debts: [loan, { ...card, balance: 6000 }],
			saved: 500,
			years: 3,
			start,
			levers: { ...levers, order: 'balance' },
		});

		expect(smallest.debtFree.Loan < smallest.debtFree.Card).toBe(true);

		const rolled = project({ accounts: [], debts: [loan, card], saved: 500, years: 3, start, levers });
		const kept = project({
			accounts: [],
			debts: [loan, card],
			saved: 500,
			years: 3,
			start,
			levers: { debtExtra: 500 },
		});

		expect(rolled.interestPaid).toBeLessThan(kept.interestPaid);
	});

	it('borrows a short month on the cheapest card', () => {
		const { months } = project({
			accounts: [{ name: 'Savings', balance: 1000 }],
			debts: [card, { ...card, name: 'Cheap card', rate: 10 }],
			saved: -300,
			years: 1,
			start,
		});

		expect(months[1].debts['Cheap card']).toBeCloseTo(3300);
		expect(months.at(-1).debts.Card).toBeCloseTo(3000);
		expect(months.at(-1).accounts.Savings).toBe(1000);
	});

	it('draws a short month from savings when there is no card', () => {
		const { months } = project({
			accounts: [{ name: 'Savings', balance: 1000 }],
			debts: [],
			saved: -100,
			years: 1,
			start,
		});

		expect(months.at(-1).accounts.Savings).toBe(-200);
	});
});

describe('project with a payroll pause', () => {
	it('puts the paused contribution back once the debts other than the house are paid', () => {
		const result = project({
			accounts: [{ name: '401k', balance: 0, rate: 0, contribution: 0 }],
			debts: [{ name: 'Card', balance: 1000, rate: 0, payment: 0, revolving: true }],
			saved: 0,
			years: 1,
			levers: {
				cuts: { 'Less through work': 500 },
				debtExtra: 500,
				resume: { '401k': { contribution: 600, takeHome: 500 } },
			},
		});

		expect(result.debtFree.Card).toBe(result.months[2].month);
		// Two months paying the card, then ten of the contribution back, the freed take-home no longer landing anywhere
		expect(result.months.at(-1).accounts['401k']).toBeCloseTo(6000);
	});
});

describe('fastestOrder', () => {
	it('tries every order and keeps the one that ends every debt soonest', () => {
		const plan = {
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Big card', balance: 5000, rate: 18, payment: 0, revolving: true },
				{ name: 'Small loan', balance: 600, rate: 5, payment: 200 },
			],
			saved: 0,
			years: 5,
			levers: { debtExtra: 300, rollover: true },
		};
		const { order, result } = fastestOrder(plan);
		const byRate = project({ ...plan, levers: { ...plan.levers, order: 'rate' } });

		expect(order).toHaveLength(2);
		expect(debtFreeDate(result) <= debtFreeDate(byRate)).toBe(true);
	});

	it('reads the date every named debt is gone', () => {
		expect(debtFreeDate({ debtFree: { a: '2027-01', b: 'already' } })).toBe('2027-01');
		expect(debtFreeDate({ debtFree: { a: '2027-01', b: null } })).toBeNull();
		expect(debtFreeDate({ debtFree: { a: 'already' } })).toBe('already');
	});
});

describe('project with life events', () => {
	it('takes a one-time cost in its month and a monthly change for as long as it lasts', () => {
		const plan = {
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [],
			saved: 1000,
			years: 1,
			start: new Date(2026, 0, 15),
		};
		const plain = project(plan);
		const withEvents = project({
			...plan,
			levers: {
				events: [
					{ month: '2026-03', cost: 2000 },
					{ month: '2026-06', monthly: 100, months: 3 },
				],
			},
		});

		expect(plain.months.at(-1).accounts.Savings - withEvents.months.at(-1).accounts.Savings).toBe(2300);
	});
});

describe('project with a month that comes up a little short', () => {
	it('covers it from the extra payments, so a paid-off card stays paid off', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Card', balance: 1000, rate: 20, revolving: true },
				{ name: 'Loan', balance: 50000, rate: 5, payment: 500 },
			],
			saved: 500,
			years: 2,
			start: new Date(2026, 0, 15),
			levers: { debtExtra: 500, poolToDebt: true, rollover: true, order: 'rate', events: [{ month: '2026-06', monthly: 5 }] },
		});

		expect(result.debtFree.Card).toBe('2026-03');
		expect(result.months.at(-1).debts.Card).toBe(0);
	});
});

describe('project with upkeep that comes back', () => {
	it('takes the cost again each `every` months', () => {
		const plan = { accounts: [{ name: 'Savings', balance: 0 }], debts: [], saved: 0, years: 2, start: new Date(2026, 0, 15) };
		const result = project({ ...plan, levers: { events: [{ month: '2026-02', cost: 100, every: 6 }] } });

		// Feb and Aug 2026, Feb and Aug 2027
		expect(result.months.at(-1).accounts.Savings).toBe(-400);
	});
});

describe('project with raises and inflation', () => {
	it('grows income and spending a step each year from the start', () => {
		const plan = { accounts: [{ name: 'Savings', balance: 0 }], debts: [], saved: 0, years: 2 };
		const result = project({ ...plan, drift: { income: 1000, raise: 10, spending: 500, inflation: 20 } });

		// Year one as it is; year two, income up $100 a month and spending up $100: no change
		expect(result.months.at(-1).accounts.Savings).toBeCloseTo(0);

		const raised = project({ ...plan, drift: { income: 1000, raise: 10 } });

		expect(raised.months.at(-1).accounts.Savings).toBeCloseTo(1200);
	});
});

describe('fastestOrder ties', () => {
	it('keeps highest rate first when no order is sooner', () => {
		const { order } = fastestOrder({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Low', balance: 1000, rate: 3, payment: 0, revolving: true },
				{ name: 'High', balance: 1000, rate: 20, payment: 0, revolving: true },
			],
			saved: 0,
			years: 2,
		});

		expect(order).toEqual(['High', 'Low']);
	});
});

describe('project with money aimed at one debt', () => {
	it('pays the named debt with what an event frees, and passes on what is left once it is paid', () => {
		const plan = {
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Card', balance: 500, rate: 0, payment: 0, revolving: true },
				{ name: 'Loan', balance: 5000, rate: 0, payment: 0 },
			],
			saved: 0,
			years: 1,
			start: new Date(2026, 10, 15),
			levers: { rollover: true, events: [{ month: '2026-12', monthly: -300, months: 3, debt: 'Card' }] },
		};
		const result = project(plan);

		expect(result.debtFree.Card).toBe('2027-01');
		// 900 freed: 500 to the card, the other 400 rolls onto the loan
		expect(result.months.at(-1).debts.Loan).toBe(4600);
	});
});

describe('project with a loan that changes', () => {
	const plan = {
		accounts: [{ name: 'Savings', balance: 0 }],
		debts: [{ name: 'Home', balance: 100000, rate: 6, payment: 600 }],
		saved: 0,
		years: 1,
		start: new Date(2026, 0, 15),
	};

	it('re-amortizes at a new rate, the higher payment coming out of the month', () => {
		const result = project({ ...plan, levers: { events: [{ month: '2026-07', loan: 'Home', rate: 8, term: 20 }] } });
		// About $99k at 8% over 20 years is about $830 a month against $600: about $232 more, July through January
		expect(result.months.at(-1).accounts.Savings).toBeLessThan(-1550);
		expect(result.months.at(-1).accounts.Savings).toBeGreaterThan(-1700);
	});

	it('keeps a refinanced loan at its new rate when the old loan was due to reset after', () => {
		const refinance = { month: '2026-06', loan: 'Home', rate: 5, term: 30, cost: 3000, rolled: true };
		const reset = { month: '2026-07', loan: 'Home', rate: 9, term: 23 };
		const both = project({ ...plan, levers: { events: [refinance, reset] } });
		const alone = project({ ...plan, levers: { events: [refinance] } });

		expect(both.months.at(-1).debts.Home).toBeCloseTo(alone.months.at(-1).debts.Home, 2);
		expect(both.months.at(-1).accounts.Savings).toBeCloseTo(alone.months.at(-1).accounts.Savings, 2);
	});

	it('rolls closing costs into the balance instead of paying them', () => {
		const paid = project({ ...plan, levers: { events: [{ month: '2026-07', loan: 'Home', rate: 6, term: 30, cost: 5000 }] } });
		const rolled = project({ ...plan, levers: { events: [{ month: '2026-07', loan: 'Home', rate: 6, term: 30, cost: 5000, rolled: true }] } });

		expect(rolled.months.at(-1).debts.Home - paid.months.at(-1).debts.Home).toBeGreaterThan(4900);
		// Paying them costs the $5,000 at once; rolling them in costs a little more each month instead
		expect(paid.months.at(-1).accounts.Savings).toBeLessThan(rolled.months.at(-1).accounts.Savings - 4500);
	});
});

describe('project with debts moved into a new loan', () => {
	const plan = {
		accounts: [{ name: 'Savings', balance: 0 }],
		debts: [{ name: 'Card', balance: 10000, rate: 20, revolving: true }],
		saved: 100,
		years: 1,
		start: new Date(2026, 0, 15),
	};

	it('pays the card off with a home equity loan, whose payment is new spending and whose payoff is the card\'s', () => {
		const result = project({
			...plan,
			levers: { events: [{ month: '2026-02', consolidate: { from: ['Card'], name: 'Home equity loan', rate: 8.5, term: 5 } }] },
		});
		const end = result.months.at(-1);

		expect(end.debts.Card).toBe(0);
		expect(end.debts['Home equity loan']).toBeLessThan(10000);
		expect(end.debts['Home equity loan']).toBeGreaterThan(7500);
		// About $205 a month to the loan against the $167 of card interest it ends: $100 a month spare becomes about $62
		expect(end.accounts.Savings).toBeLessThan(1200);
		expect(end.accounts.Savings).toBeGreaterThan(600);
		expect(result.debtFree.Card).toBe(result.debtFree['Home equity loan']);
	});

	it('charges nothing during a 0% promotion, its fee added, then the rate after', () => {
		const transfer = rateAfter =>
			project({
				...plan,
				levers: { events: [{ month: '2026-02', consolidate: { from: ['Card'], name: 'Transfer card', revolving: true, rate: 0, fee: 4, promoMonths: 6, rateAfter } }] },
			});
		const free = transfer(0);
		const after = transfer(24);

		expect(free.months[1].debts['Transfer card']).toBeCloseTo(10400, 0);
		expect(after.interestPaid).toBeGreaterThan(free.interestPaid + 900);
	});
});

describe('project with a promotion that ends', () => {
	it('moves the card ahead of cheaper debts once its rate jumps', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Loan', balance: 20000, rate: 7, payment: 300 },
				{ name: 'Card', balance: 3000, rate: 20, revolving: true },
			],
			saved: 600,
			years: 3,
			start: new Date(2026, 0, 15),
			levers: {
				debtExtra: 600,
				poolToDebt: true,
				rollover: true,
				order: ['Loan', 'Card'],
				events: [{ month: '2026-02', consolidate: { from: ['Card'], name: 'Transfer card', revolving: true, rate: 0, promoMonths: 3, rateAfter: 24 } }],
			},
		});

		// While it's 0% the loan comes first; at 24% the card does, and it's gone long before the loan
		expect(result.months[2].debts['Transfer card']).toBeCloseTo(3000, 0);
		expect(result.debtFree['Transfer card'] < result.debtFree.Loan).toBe(true);
	});
});

describe('project with a loan smaller than the debts', () => {
	it('pays the first debt in full and the next in part, up to what was approved', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Visa', balance: 20000, rate: 17, revolving: true },
				{ name: 'Line', balance: 16000, rate: 13, revolving: true },
			],
			saved: 1000,
			years: 1,
			start: new Date(2026, 0, 15),
			levers: { events: [{ month: '2026-02', consolidate: { from: ['Visa', 'Line'], name: 'HELOC', rate: 7, term: 5, limit: 27000 } }] },
		});

		expect(result.months[1].debts.Visa).toBe(0);
		expect(result.moved).toEqual({ Visa: { into: 'HELOC', month: '2026-02' } });
		expect(result.added).toEqual([{ name: 'HELOC', rate: 7 }]);
		expect(result.months[1].debts.Line).toBeLessThanOrEqual(9000);
		expect(result.months[1].debts.Line).toBeGreaterThan(8500);
		expect(result.months[1].debts.HELOC).toBeLessThanOrEqual(27000);
		expect(result.months[1].debts.HELOC).toBeGreaterThan(26500);
	});
});

describe('project with a month that comes up short', () => {
	it('borrows on the cheapest card, not the costliest', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Visa', balance: 0, rate: 17, revolving: true },
				{ name: 'Line', balance: 0, rate: 13, revolving: true },
			],
			saved: 0,
			years: 1,
			start: new Date(2026, 0, 15),
			levers: { events: [{ month: '2026-03', cost: 500 }] },
		});

		expect(result.months.at(-1).debts.Visa).toBe(0);
		expect(result.months.at(-1).debts.Line).toBeGreaterThan(500);
	});
});

describe('project with a cushion to fill', () => {
	it('fills savings to the target once the card is gone, then goes back to the house', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Card', balance: 1000, rate: 20, revolving: true },
				{ name: 'Home', balance: 100000, rate: 6, payment: 700, escrow: 100 },
			],
			saved: 1000,
			years: 1,
			start: new Date(2026, 0, 15),
			levers: { debtExtra: 1000, poolToDebt: true, rollover: true, order: 'rate', cushion: { account: 'Savings', target: 3000 } },
		});
		const end = result.months.at(-1);

		expect(end.accounts.Savings).toBeCloseTo(3000, 0);
		// The rest of the year's extra goes at the house: 12 × $1,000 less the card and the cushion
		expect(100000 - end.debts.Home).toBeGreaterThan(12000 - 1000 - 3000);
	});
});

describe('project with a cushion and a card refilled later', () => {
	it('pays the card back before filling the cushion again', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Card', balance: 0, rate: 20, revolving: true },
				{ name: 'Home', balance: 100000, rate: 6, payment: 700, escrow: 100 },
			],
			saved: 500,
			years: 1,
			start: new Date(2026, 0, 15),
			levers: {
				debtExtra: 500,
				poolToDebt: true,
				rollover: true,
				order: 'rate',
				cushion: { account: 'Savings', target: 100000 },
				events: [{ month: '2026-06', cost: 1500 }],
			},
		});

		expect(result.months.at(-1).debts.Card).toBe(0);
		expect(result.debtFree.Card).not.toBeNull();
	});
});

describe('project with a cushion to draw on', () => {
	it('covers a short month from the cushion above its floor before any card', () => {
		const result = project({
			accounts: [{ name: 'Savings', balance: 8000 }],
			debts: [{ name: 'Card', balance: 0, rate: 13, revolving: true }],
			saved: 0,
			years: 1,
			start: new Date(2026, 0, 15),
			levers: { cushion: { account: 'Savings', target: 8000, floor: 3000 }, events: [{ month: '2026-03', cost: 6000 }] },
		});

		// $5,000 from savings down to the $3,000 floor, the last $1,000 on the card
		expect(result.months[2].accounts.Savings).toBeCloseTo(3000, 0);
		expect(result.months[2].debts.Card).toBeCloseTo(1000, 0);
	});
});

describe('project counting what goes on cards', () => {
	it('tallies short months borrowed, and a cushion filled now keeps them off the card', () => {
		const plan = {
			accounts: [{ name: 'Savings', balance: 0 }],
			debts: [
				{ name: 'Card', balance: 5000, rate: 13, revolving: true },
				{ name: 'Home', balance: 100000, rate: 6, payment: 700, escrow: 100 },
			],
			saved: 500,
			years: 1,
			start: new Date(2026, 0, 15),
		};
		const levers = { debtExtra: 500, poolToDebt: true, rollover: true, order: 'rate', events: [{ month: '2026-09', cost: 2000 }] };
		const without = project({ ...plan, levers });
		const now = project({ ...plan, levers: { ...levers, cushion: { account: 'Savings', target: 3000, floor: 0, now: true } } });

		expect(without.borrowed).toBeGreaterThan(1000);
		expect(now.borrowed).toBe(0);
	});
});
