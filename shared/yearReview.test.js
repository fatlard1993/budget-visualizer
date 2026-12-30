import { describe, expect, it } from 'bun:test';

import { yearReview, yearSpan } from './yearReview';

const t = (date, payee, amount, category, extra = {}) => ({ date, payee, amount, category, ...extra });

const transactions = [
	t('2025-03-02', 'Acme', 5000, 'Paycheck'),
	t('2025-03-05', 'Corner Market', -200, 'Groceries'),
	t('2025-03-20', 'Corner Market', -100, 'Groceries'),
	t('2025-04-01', 'Fence Supply', -3000, 'Farm & Fence', { once: true }),
	t('2025-04-02', 'Corner Market', 20, 'Returned Purchase'),
	t('2025-04-03', 'Visa Payment', -900, 'Credit Card Payment', { parentCategory: 'Transfer' }),
	t('2025-05-09', 'Venmo: Kim Doe', -50, 'Venmo paid', { venmo: { person: 'Kim Doe' } }),
	t('2024-03-05', 'Corner Market', -150, 'Groceries'),
];

describe('yearSpan', () => {
	it('is a calendar year, this one so far, or the twelve whole months before this one', () => {
		expect(yearSpan('2025', new Date(2026, 10, 16))).toMatchObject({ from: '2025-01', to: '2025-12', label: '2025' });
		expect(yearSpan('2026', new Date(2026, 10, 16))).toMatchObject({ to: '2026-11', label: '2026 so far' });
		expect(yearSpan('last12', new Date(2026, 10, 16))).toMatchObject({ from: '2025-11', to: '2026-10' });
		// A pick saved wrong once reads as the last 12 months instead of a year without end
		expect(yearSpan('undefined', new Date(2026, 10, 16))).toMatchObject({ pick: 'last12', from: '2025-11', to: '2026-10' });
	});
});

describe('yearReview', () => {
	const review = yearReview(transactions, { pick: '2025', today: new Date(2026, 10, 16) });

	it('adds up the year, transfers left out and refunds taken off what was spent', () => {
		expect(review.totals).toMatchObject({ in: 5000, out: 3330, net: 1670 });
		// Each number knows the transactions behind it
		expect(review.ids.out).toHaveLength(5);
		expect(review.categories.find(category => category.name === 'Groceries').ids).toHaveLength(2);
	});

	it('shows where it went by category, against the year before, with the places in each', () => {
		const groceries = review.categories.find(category => category.name === 'Groceries');

		expect(groceries).toMatchObject({ amount: 300, previous: 150, count: 2 });
		expect(groceries.places[0]).toMatchObject({ name: 'Corner Market', amount: 300 });
		expect(groceries.months[2]).toBe(300);
	});

	it('keeps one-time projects apart from the biggest everyday charges, and names the people paid', () => {
		expect(review.once.map(each => each.payee)).toEqual(['Fence Supply']);
		expect(review.biggest.map(each => each.payee)).not.toContain('Fence Supply');
		expect(review.people[0]).toMatchObject({ name: 'Kim Doe', sent: 50 });
	});
});
