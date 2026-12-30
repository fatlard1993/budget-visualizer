import { describe, expect, it } from 'bun:test';

import { assignTransactions } from './actuals';
import { counterpartyOf } from './counterparties';
import { isPeerOrCash } from './ledger';
import { applyLabels } from './labels';

const venmo = {
	id: 't1',
	date: '2026-06-22',
	payee: 'Venmo: Jo Smith 🚲',
	original: 'External Withdrawal - VENMO - PAYMENT',
	category: 'Transfer',
	venmo: { person: 'Jo Smith', note: '🚲' },
	amount: -400,
};
const labels = [
	{
		id: 'l1',
		transaction: 't1',
		payee: 'Used bike',
		note: 'From a neighbor',
		kind: 'purchase',
		category: 'Music',
		line: 'fun',
	},
];

describe('applyLabels', () => {
	const [labeled] = applyLabels([venmo], labels);

	it("lays your word over the bank's, keeping the bank's alongside", () => {
		expect(labeled).toMatchObject({
			payee: 'Used bike',
			note: 'From a neighbor',
			category: 'Music',
			kind: 'purchase',
			label: 'l1',
		});
		expect(labeled.bank).toEqual({ payee: 'Venmo: Jo Smith 🚲', category: 'Transfer' });
	});

	it('makes a purchase a purchase: a place, not a person, and not Venmo spending', () => {
		expect(isPeerOrCash(labeled)).toBe(false);
		expect(counterpartyOf(labeled)).toMatchObject({ name: 'Used bike', person: false });
	});

	it('puts it on the line you picked, ahead of any match', () => {
		const lines = [
			{ id: 'venmo', name: 'Venmo', match: ['venmo'] },
			{ id: 'fun', name: 'Fun' },
		];

		expect(assignTransactions([labeled], lines).get('fun')).toHaveLength(1);
	});
});

describe('a categorized payment to a person', () => {
	it('becomes a purchase in that category, off the people list', () => {
		const [hay] = applyLabels(
			[{ id: 'h', date: '2026-10-01', amount: -120, payee: 'Venmo', original: 'Venmo', venmo: { person: 'Pat Doe' } }],
			[{ id: 'l', transaction: 'h', category: 'Farm & Fence' }],
		);

		expect(hay).toMatchObject({ kind: 'purchase', category: 'Farm & Fence' });
		expect(isPeerOrCash(hay)).toBe(false);
		expect(counterpartyOf(hay).person).toBe(false);
	});

	it('stays with the person when marked as money with a person', () => {
		const [loan] = applyLabels(
			[{ id: 'p', date: '2026-10-01', amount: -50, payee: 'Venmo', venmo: { person: 'Pat Doe' } }],
			[{ id: 'l', transaction: 'p', category: 'Family', kind: 'person' }],
		);

		expect(loan.kind).toBe('person');
	});
});

describe('applyLabels, money with a person', () => {
	it('is no longer money between your own accounts', () => {
		const [labeled] = applyLabels(
			[{ id: 't', date: '2026-02-27', payee: 'Venmo balance to bank', amount: 500, household: true }],
			[{ id: 'l', transaction: 't', payee: 'Kim Doe', kind: 'person', category: 'Reimbursement' }],
		);

		expect(labeled).toMatchObject({ payee: 'Kim Doe', kind: 'person', household: false });
	});
});
