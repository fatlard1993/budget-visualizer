import { describe, expect, it } from 'bun:test';

import { parseCell, parseMarkdown } from './parseMarkdown';
import { amortize, summarizeDebts } from './debts';
import { parseMonth, parseSeasons, parseWhen, readBudget } from './readBudget';
import { monthFlow, summarize } from './summarize';

const example = await Bun.file(new URL('../../data/budget.example.md', import.meta.url)).text();

describe('parseCell', () => {
	it('reads a formula cell as its value and formula', () => {
		expect(parseCell('[11060](#SUM(B1:B9))')).toEqual({ value: 11060, formula: 'SUM(B1:B9)' });
		expect(parseCell('[-7165](#B1-B4)')).toEqual({ value: -7165, formula: 'B1-B4' });
	});

	it('reads a note after the number', () => {
		expect(parseCell('900 (6m)')).toEqual({ value: 900, note: '6m' });
	});

	it('has no value for words or nothing', () => {
		expect(parseCell('').value).toBeNull();
		expect(parseCell('soon').value).toBeNull();
	});
});

describe('parseMarkdown', () => {
	it('names a section by its comment, or by its heading', () => {
		const sections = parseMarkdown(
			'## Bills\n<!-- bills -->\n| A | B |\n| - | - |\n| x | 1 |\n\n## Totals\n| A | B |\n|-|-|\n| y | 2 |',
		);

		expect(sections.map(section => section.id)).toEqual(['bills', 'totals']);
		expect(sections[0].rows).toEqual([{ A: 'x', B: '1' }]);
	});

	it('keeps an escaped asterisk as an asterisk', () => {
		const [section] = parseMarkdown('## Costs\n| Cost | Notes |\n|-|-|\n| Rats | ~15 \\* 2 |');

		expect(section.rows[0].Notes).toBe('~15 * 2');
	});
});

describe('parseWhen', () => {
	it.each([
		['1st', { day: 1 }],
		['<= 14th', { day: 14 }],
		['Last', { day: 'last' }],
		['Oct 12', { date: { month: 10, day: 12 } }],
		['End of Year', { date: { month: 12, day: 31 } }],
		['Last (Every 6m Dec/May)', { day: 'last', months: [12, 5] }],
	])('reads %p', (raw, expected) => {
		expect(parseWhen(raw)).toMatchObject(expected);
	});

	it('reads seasonal amounts out of the notes', () => {
		expect(parseSeasons(parseWhen('19th (650-800 w) (240 s)').notes)).toEqual({ winter: [650, 800], summer: [240] });
	});
});

describe('readBudget', () => {
	const budget = readBudget(example);

	it('splits income from the outgoing groups', () => {
		expect(budget.income.map(item => item.amount)).toEqual([2600, 2600, 400]);
		expect(budget.groups.map(group => group.name)).toEqual(['Bills', 'Regular Costs']);
	});

	it('keeps total rows out of the lines', () => {
		expect(budget.groups[0].items.some(item => item.name === 'Total')).toBe(false);
	});

	it('reads the real charge behind a monthly amount', () => {
		const insurance = budget.groups[0].items.find(item => item.name === 'Car Insurance');

		expect(insurance).toMatchObject({ amount: 110, charge: { amount: 660, every: 6 }, months: [1, 7], autopay: 'chk' });
	});
});

describe('summarize', () => {
	const today = new Date(2026, 10, 10);
	const summary = summarize(readBudget(example), today);

	it('adds up the month', () => {
		expect(summary).toMatchObject({ income: 5600, outgoing: 3599, net: 2001 });
	});

	it('finds nothing wrong with totals that agree', () => {
		expect(summary.checks).toEqual([]);
	});

	it('lists the non-monthly charges by when they next land', () => {
		expect(summary.upcoming.map(({ name, date, amount }) => [name, date, amount])).toEqual([
			['Car Insurance', '2027-01-31', 660],
			['Domain', '2027-03-03', 20],
			['Car Insurance', '2027-07-31', 660],
		]);
	});

	it('names the line a totals formula points at by mistake', () => {
		const broken = example.replace('[5600](#income!B4)', '[400](#income!B3)');
		const [check] = summarize(readBudget(broken), today).checks;

		expect(check).toMatchObject({ where: 'Totals → Income', stated: 400, expected: 5600 });
		expect(check.why).toContain('Side Gig 400');
	});
});

describe('monthFlow', () => {
	it('ends the month at what is left over, and finds the lowest day', () => {
		const flow = monthFlow(readBudget(example), { year: 2026, month: 11 });

		expect(flow.days).toHaveLength(30);
		expect(flow.days.at(-1).balance).toBeCloseTo(2001);
		expect(flow.low.day).toBe(14);
	});
});

describe('debts', () => {
	it('pays off a 30 year loan in 360 payments', () => {
		const { schedule, paysOff } = amortize({ balance: 300000, rate: 6, payment: 1798.65 });

		expect(paysOff).toBe(true);
		expect(schedule).toHaveLength(360);
		expect(schedule[0].interest).toBeCloseTo(1500);
	});

	it('keeps escrow off the balance', () => {
		const [first] = amortize({ balance: 300000, rate: 6, payment: 2298.65, escrow: 500 }).schedule;

		expect(first.principal).toBeCloseTo(298.65);
	});

	it('never pays off a payment smaller than the interest', () => {
		expect(amortize({ balance: 100000, rate: 12, payment: 900 }).paysOff).toBe(false);
	});

	it('reads the debts table, rates and months included', () => {
		const { debts } = readBudget(example);

		expect(debts).toEqual([
			{ name: 'Student Loan', row: 1, balance: 18500, rate: 5.5, payment: 210, asOf: '2026-11' },
			{ name: 'Car Loan', row: 2, balance: 9800, rate: 7.24, payment: 298, asOf: '2026-08', note: '60 mo from 2025' },
		]);
	});

	it('runs a balance from months ago forward to now', () => {
		const { debts } = summarizeDebts(
			[{ name: 'Car', balance: 9800, rate: 7.24, payment: 298, asOf: '2026-08' }],
			new Date(2026, 10, 10),
		);
		const [car] = debts;

		expect(car.balanceNow).toBeLessThan(9800);
		expect(car.balanceNow).toBeCloseTo(amortize(car).schedule[2].balance);
		expect(car.yearly[0]).toEqual({ month: '2026-11', balance: car.balanceNow });
	});

	it('says what a debt is missing instead of guessing', () => {
		const { debts, owed } = summarizeDebts([{ name: 'Mortgage', payment: 3800 }], new Date(2026, 10, 10));

		expect(debts[0].missing).toEqual(['balance', 'rate']);
		expect(owed).toBe(0);
	});

	it.each([
		['Nov 2026', '2026-11'],
		['2026-3', '2026-03'],
		['11/2026', '2026-11'],
		['soon', undefined],
	])('reads the month %p', (text, expected) => {
		expect(parseMonth(text)).toBe(expected);
	});
});

describe('summarizeDebts, cards', () => {
	it('holds a card at its written balance: its payment mostly covers new spending', () => {
		const [card] = summarizeDebts(
			[{ name: 'Visa 1234', balance: 12000, rate: 18, payment: 2500, asOf: '2026-01' }],
			new Date(2026, 10, 1),
		).debts;

		expect(card).toMatchObject({ revolving: true, balanceNow: 12000 });
		expect(card.payoff).toBeUndefined();
		expect(card.thisMonth.interest).toBeCloseTo(180);
	});
});
