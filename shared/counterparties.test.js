import { describe, expect, it } from 'bun:test';

import { counterpartyOf, exchanges } from './counterparties';

const people = [{ name: 'Kim Doe', relation: 'sister', group: 'Kim & Lee', match: ['Kimberly Doe'] }];

describe('counterpartyOf', () => {
	it('names a person by Venmo, or by Zelle through the people list', () => {
		expect(counterpartyOf({ payee: 'Venmo: Jo Smith 🍕', venmo: { person: 'Jo Smith' } })).toMatchObject({
			name: 'Jo Smith',
			person: true,
		});
		expect(
			counterpartyOf(
				{ payee: 'Zelle Transfer', original: 'Transfer Withdrawal - Zelle Kimberly Doe (800)555-0100' },
				people,
			),
		).toMatchObject({ key: 'person:kim doe', name: 'Kim Doe', entry: people[0] });
	});

	it('keeps an unnamed Venmo apart from places, and a place under the first words of its name', () => {
		expect(counterpartyOf({ payee: 'Transfer to Venmo', original: 'VENMO PAYMENT' }).key).toBe('unnamed:Venmo');
		expect(
			counterpartyOf(
				{ payee: 'Zelle Transfer', original: 'Transfer Deposit - Zelle From KIM J DOE +1-800-555-0100' },
				people,
			).name,
		).toBe('Kim Doe');
		expect(
			counterpartyOf({
				payee: 'Zelle Transfer',
				original: 'Transfer Withdrawal - Zelle To HANDY CREW LLC . +1-800-555-0100',
			}).person,
		).toBe(false);
		expect(counterpartyOf({ payee: 'Corner Market 0213' }).key).toBe('place:corner market');
	});
});

describe('counterpartyOf, an account someone took over', () => {
	it("is the newcomer's from the day they took it over", () => {
		const family = [{ name: 'Sue Doe' }, { name: 'Ann Doe', match: ['Sue Doe'], since: '2026-03-01' }];
		const paid = date => counterpartyOf({ date, payee: 'Venmo: Sue Doe', venmo: { person: 'Sue Doe' } }, family).name;

		expect(paid('2026-01-10')).toBe('Sue Doe');
		expect(paid('2026-07-03')).toBe('Ann Doe');
	});
});

describe('exchanges', () => {
	const transactions = [
		{ id: '1', date: '2026-01-02', payee: 'Venmo: Kim Doe', venmo: { person: 'Kim Doe' }, amount: -300 },
		{ id: '2', date: '2026-02-02', payee: 'Venmo: Kimberly Doe', venmo: { person: 'Kimberly Doe' }, amount: 100 },
		{ id: '3', date: '2026-02-03', payee: 'Amazon', amount: -80 },
		{ id: '4', date: '2026-02-09', payee: 'Amazon', amount: 20 },
		{ id: '5', date: '2026-02-10', payee: 'Savings', amount: -500, category: 'Transfer' },
		{ id: '6', date: '2025-01-10', payee: 'Amazon', amount: -999 },
	];

	it('adds up both directions for each, leaving transfers and days outside the window out', () => {
		const found = exchanges(transactions, { people, from: '2026-01-01' });
		const kim = found.find(entry => entry.name === 'Kim Doe');

		expect(kim).toMatchObject({
			paid: 300,
			received: 100,
			net: -200,
			count: 2,
			relation: 'sister',
			group: 'Kim & Lee',
		});
		expect(found.find(entry => entry.name === 'Amazon')).toMatchObject({ paid: 80, received: 20 });
		expect(
			exchanges([...transactions].reverse(), { people, from: '2026-01-01' }).find(entry => entry.name === 'Kim Doe'),
		).toMatchObject({
			first: '2026-01-02',
			last: '2026-02-02',
		});
		expect(found).toHaveLength(2);
	});
});
