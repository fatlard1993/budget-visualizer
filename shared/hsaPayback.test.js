import { describe, expect, test } from 'bun:test';

import { hsaPayback, isHsaItem } from './hsaPayback';

const t = (date, amount, payee, category = '') => ({ id: `${date}${payee}`, date, amount, payee, category, account: 'Checking' });

describe('hsaPayback', () => {
	const investments = [{ plan: 'Corner HSA', date: '2022-01-20' }];
	const found = hsaPayback(
		[
			t('2021-12-01', -50, 'Valley Clinic'),
			t('2022-03-01', -120, 'Valley Clinic'),
			t('2023-05-01', -40, 'Main St Drugs', 'Pharmacy'),
			t('2023-06-01', -90, 'Smile Dentistry', 'Dentist'),
			t('2023-07-01', -70, 'Anytown Cat Clinic'),
			t('2023-08-01', -15, 'Valley Hospital Gift Shop'),
			t('2023-09-01', -60, 'Corner Market', 'Groceries'),
		],
		investments,
	);

	test('finds medical bills since the HSA opened, animals and gift shops aside', () => {
		expect(found.since).toBe('2022-01-20');
		expect(found.items.map(item => item.payee)).toEqual(['Smile Dentistry', 'Main St Drugs', 'Valley Clinic']);
		expect(found.total).toBe(250);
		expect(found.byYear).toEqual({ 2022: 120, 2023: 130 });
	});

	test('marks pharmacies to check against the receipt', () => {
		expect(found.toCheck).toBe(40);
	});

	test('is null without an HSA', () => {
		expect(hsaPayback([], [])).toBeNull();
	});
});

describe('HSA items on receipts', () => {
	test('counts what the store marked or what the name says qualifies, since the HSA opened', () => {
		const found = hsaPayback([], [{ plan: 'Corner HSA', date: '2022-01-20' }], [
			{ date: '2024-05-01', item: 'KS IBU 2X500', total: 11, hsa: true, store: 'Costco' },
			{ date: '2024-05-01', item: 'Banana Boat Sunscreen SPF 50', total: 15 },
			{ date: '2024-05-01', item: 'Ground Coffee', total: 9 },
			{ date: '2021-05-01', item: 'Advil 200ct', total: 12 },
		]);

		expect(found.fromReceipts.map(item => item.item)).toEqual(['KS IBU 2X500', 'Banana Boat Sunscreen SPF 50']);
		expect(found.total).toBe(26);
		expect(isHsaItem({ item: 'Always Pads' })).toBe(true);
	});
});
