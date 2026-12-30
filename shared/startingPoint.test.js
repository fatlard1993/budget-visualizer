import { describe, expect, it, test } from 'bun:test';

import { startingPoint } from './startingPoint';

const summary = {
	income: 9000,
	outgoing: 8000,
	net: 1000,
	plan: {
		accounts: [
			{ id: 'a', name: 'Savings', balance: 5000, rate: 4 },
			{ id: 'b', name: 'HSA', rate: 2 },
			{ id: 'c', name: 'Checking', balance: '', rate: '' },
		],
	},
	retirement: [
		{ plan: 'HSA', balance: 12000, stopped: false, monthly: { you: 300, employer: 50 } },
		{ plan: 'ACMECORP 12345', net: 40000, stopped: true, monthly: { you: 700, employer: 300 } },
	],
	debts: {
		debts: [
			{ id: 'm', name: 'Mortgage', balanceNow: 400000, rate: 6.5, payment: 4000, escrow: 600 },
			{ id: 'v', name: 'Visa 1234', payment: 2000, missing: ['balance', 'rate'] },
		],
	},
	lines: { groups: [{ items: [{ id: 'g', name: 'Groceries', amount: 1000 }] }] },
	actuals: {
		months: ['2026-08', '2026-09', '2026-10'],
		lines: { g: { monthly: 1500 } },
		income: { i: { monthly: 9500 } },
		unplannedIncome: { monthly: 100 },
		unplanned: [{ category: 'Gifts', monthly: 400 }],
	},
};

describe('startingPoint', () => {
	it('takes imported balances and pace, letting a typed number win', () => {
		const { accounts } = startingPoint(summary);
		const hsa = accounts.find(account => account.name === 'HSA');
		const acme = accounts.find(account => account.name === 'Acmecorp');

		expect(hsa).toMatchObject({ balance: 12000, rate: 2, contribution: 300, match: 50, id: 'b', kind: 'retirement' });
		expect(acme).toMatchObject({ balance: 40000, estimated: true, rate: 6, contribution: 0, saveAs: 'ACMECORP 12345' });
		expect(accounts.filter(account => account.name === 'HSA')).toHaveLength(1);
		expect(accounts.find(account => account.name === 'Checking')).toMatchObject({
			balance: 0,
			unset: true,
			kind: 'cash',
		});
	});

	it('tells cards from loans', () => {
		const { debts } = startingPoint(summary);

		expect(debts.map(debt => debt.revolving)).toEqual([false, true]);
		expect(debts[1].missing).toEqual(['balance', 'rate']);
	});

	it('leaves over what really happened, or what the budget plans', () => {
		expect(startingPoint(summary)).toMatchObject({ income: 9600, spending: 1900, leftover: 7700, unplanned: 400 });
		expect(startingPoint(summary, { from: 'plan' })).toMatchObject({ income: 9000, spending: 8000, leftover: 1000 });
	});
});

describe('startingPoint with a paystub', () => {
	const pay = {
		employer: 'Corner Market',
		perYear: 24,
		items: [
			{ name: '401K', kind: 'saving', you: 300, company: 0 },
			{ name: 'HSA', kind: 'saving', you: 100, company: 50 },
			{ name: 'Medical', kind: 'benefit', you: 80, company: 500 },
		],
	};
	const retirement = [
		{ plan: 'Old Job 401k', stopped: true, balance: 9000, monthly: { you: 500, employer: 200 } },
		{ plan: 'Corner Market 401(k)', balance: 1000, monthly: { you: 650, employer: 0 } },
		{ plan: 'Corner Market HSA', balance: 500, monthly: { you: 300, employer: 0 } },
	];

	test("takes each live plan's monthly contribution from the paystub, the employer's share apart", () => {
		const { accounts } = startingPoint({ pay, retirement, plan: { accounts: [] } });
		const by = Object.fromEntries(accounts.map(account => [account.name, account]));

		expect(by['Corner Market 401(k)']).toMatchObject({ contribution: 600, match: 0, paystub: true });
		expect(by['Corner Market HSA']).toMatchObject({ contribution: 200, match: 100, paystub: true });
		expect(by['Old Job 401k']).toMatchObject({ contribution: 0, match: 0, paystub: false });
	});

	test('a contribution typed into the database still wins', () => {
		const { accounts } = startingPoint({
			pay,
			retirement,
			plan: { accounts: [{ id: 'a', name: 'Corner Market HSA', contribution: 250 }] },
		});

		expect(accounts.find(account => account.id === 'a')).toMatchObject({ contribution: 250, paystub: false });
	});
});

describe('startingPoint kinds', () => {
	it('reads a brokerage as an investment that grows, apart from cash', () => {
		const { accounts } = startingPoint(
			{ plan: { accounts: [{ id: 'b', name: 'Robinhood', balance: 1700 }, { id: 'c', name: 'Checking', balance: 900 }] } },
			{ growth: 6 },
		);

		expect(accounts.map(account => [account.name, account.kind, account.rate])).toEqual([
			['Robinhood', 'investment', 6],
			['Checking', 'cash', 0],
		]);
	});
});

describe('startingPoint with contributions changed since the paystub', () => {
	it('counts the take-home they free until a paystub shows them', () => {
		const pay = {
			employer: 'Corner Market',
			perYear: 24,
			items: [
				{ name: '401K', kind: 'saving', you: 350, company: 0 },
				{ name: 'HSA', kind: 'saving', you: 200, company: 150 },
			],
		};
		const retirement = [
			{ plan: 'Corner Market 401(k)', balance: 1000, monthly: { you: 700, employer: 0 } },
			{ plan: 'Corner Market HSA', balance: 500, monthly: { you: 400, employer: 0 } },
		];
		const { payrollChanges, leftover, accounts } = startingPoint({
			pay,
			retirement,
			plan: {
				accounts: [
					{ id: 'k', name: '401k', contribution: 150 },
					{ id: 'h', name: 'Corner Market HSA', contribution: 200 },
				],
			},
			net: 0,
		}, { from: 'plan' });

		expect(payrollChanges.map(change => [change.name, change.from, change.to, Math.round(change.takeHome)])).toEqual([
			['Corner Market 401(k)', 700, 150, 429],
			['Corner Market HSA', 400, 200, 141],
		]);
		expect(Math.round(leftover)).toBe(570);
		expect(accounts.find(account => account.id === 'k').contribution).toBe(150);
	});
});

describe('startingPoint with a loan payment changed', () => {
	it("counts the difference from what its line shows until the line's months catch up", () => {
		const start = startingPoint({
			plan: { accounts: [] },
			debts: { debts: [{ id: 'm', name: 'Mortgage', balance: 400000, rate: 6, payment: 3700, escrow: 600 }] },
			lines: { groups: [{ items: [{ id: 'l', name: 'Mortgage', amount: 3800 }] }] },
			actuals: { lines: { l: { monthly: 4000 } }, income: {}, unplanned: [], unplannedIncome: { monthly: 0 } },
		});

		expect(start.debtChanges).toEqual([{ name: 'Mortgage', from: 4000, to: 3700, freed: 300 }]);
		expect(start.leftover).toBe(-4000 + 300);
	});
});

describe('startingPoint with a kid\'s savings', () => {
	it('leaves money held for someone else out of what the plan can use', () => {
		const start = startingPoint({
			...summary,
			plan: { ...summary.plan, accounts: [...summary.plan.accounts, { id: 'k', name: 'Kim Savings', balance: 900, owner: 'Kim' }] },
		});

		expect(start.accounts.map(account => account.name)).not.toContain('Kim Savings');
	});
});

describe('startingPoint with upkeep every few years', () => {
	it('counts its planned share a month, though the last year saw none of it', () => {
		const start = startingPoint({
			...summary,
			lines: {
				groups: [
					{
						items: [
							{ id: 'g', name: 'Groceries', amount: 1000 },
							{ id: 's', name: 'Septic', amount: 17, charge: { amount: 600, every: 36 } },
						],
					},
				],
			},
			actuals: { ...summary.actuals, lines: { g: { monthly: 1500 }, s: { monthly: 0 } } },
		});

		expect(start.spending).toBe(1500 + 400 + 17);
	});
});

describe('startingPoint, the match work is seen to add', () => {
	const pay = company => ({ employer: 'Corner Market', perYear: 24, items: [{ name: '401K', kind: 'saving', you: 350, company }] });
	const plan = { plan: 'Corner Market 401(k)', balance: 1000, monthly: { you: 700, employer: 0 } };
	const old = { plan: 'Old Job 401k', balance: 9000, stopped: true, monthly: { you: 500, employer: 200 } };
	const seen = summary => startingPoint(summary).accounts.map(account => account.matchSeen);

	it("is the paystub's, 0 too, even when the contribution is typed", () => {
		const accounts = [{ id: 'k', name: 'Corner Market 401k', contribution: 150 }];

		expect(seen({ pay: pay(0), retirement: [old, plan], plan: { accounts } })).toEqual([undefined, 0]);
	});

	it('is the typed one before that, and nothing when nothing says', () => {
		expect(seen({ pay: pay(100), retirement: [plan], plan: { accounts: [{ id: 'k', name: '401k', match: 0 }] } })).toEqual([0]);
		expect(seen({ retirement: [plan] })).toEqual([undefined]);
		expect(seen({ plan: { accounts: [{ id: 'k', name: '401k', match: '' }] } })).toEqual([undefined]);
	});
});

describe('startingPoint with a plan whose export is behind', () => {
	const today = new Date(2026, 11, 30);
	const pay = {
		employer: 'Corner Market',
		date: '2026-10-30',
		perYear: 24,
		items: [{ name: '401K', kind: 'saving', you: 350, company: 50 }],
	};
	const behind = { plan: 'Corner Market 401(k)', balance: 1000, stopped: true, lastContribution: '2026-11-04', monthly: { you: 700, employer: 0 } };
	const old = { plan: 'Old Job 401k', balance: 9000, stopped: true, lastContribution: '2026-07-14', monthly: { you: 500, employer: 200 } };
	const from = (extra, options) => startingPoint({ pay, retirement: [old, behind], net: 0, ...extra }, { from: 'plan', today, ...options });

	it('trusts a recent paystub that still pays into it, and leaves an old job stopped', () => {
		expect(from().accounts.map(account => [account.contribution, account.match])).toEqual([[0, 0], [700, 100]]);
	});

	it('counts the take-home of a contribution typed since', () => {
		const { leftover, payrollChanges } = from({ plan: { accounts: [{ id: 'k', name: 'Corner Market 401k', contribution: 150 }] } });

		expect(payrollChanges.map(change => [change.from, change.to])).toEqual([[700, 150]]);
		expect(Math.round(leftover)).toBe(429);
	});

	it('is stopped again when the paystub is old too, or came after the plan ended', () => {
		expect(from({}, { today: new Date(2027, 3, 30) }).accounts.map(account => account.contribution)).toEqual([0, 0]);
		expect(from({ retirement: [old] }).accounts[0].contribution).toBe(0);
	});
});
