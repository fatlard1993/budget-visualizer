import { describe, expect, test } from 'bun:test';

import { cardFlow } from './cardFlow';

const t = (date, amount, payee = 'Corner Market', account = '1234 Visa Credit Card') => ({ date, amount, payee, account });

describe('cardFlow', () => {
	const cards = cardFlow(
		[
			t('2026-09-03', -1000),
			t('2026-09-20', 900, 'Payment'),
			t('2026-09-28', -100, 'Interest Charge'),
			t('2026-10-03', -1400),
			t('2026-10-20', 900, 'Payment'),
			t('2026-10-28', -100, 'Interest Charge'),
			t('2026-11-02', -5000),
			t('2026-10-01', -50, 'Corner Market', '4321 Checking'),
		],
		{ today: '2026-11-11', months: 2, balances: { 'Visa 1234': 8000 } },
	);

	test('averages charges, payments and interest over whole months, the one under way aside', () => {
		expect(cards).toHaveLength(1);
		expect(cards[0]).toMatchObject({ charges: 1200, paid: 900, interest: 100, balance: 8000 });
	});

	test('autopay covers an average month of charges and interest, rounded up to $50', () => {
		expect(cards[0].autopay).toBe(1300);
	});
});
