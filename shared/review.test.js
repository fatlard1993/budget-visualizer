import { describe, expect, it } from 'bun:test';

import { comparedWithLastYear, findFlags } from './review';

let next = 0;
const t = (date, payee, amount, category = 'Shopping') => ({
	id: `t${next++}`,
	date,
	payee,
	amount,
	category,
	parentCategory: category,
});
const today = new Date(2026, 10, 11);
const kinds = flags => flags.map(flag => [flag.kind, flag.transactions.map(each => each.payee)[0]]);

describe('findFlags', () => {
	it('flags the same charge twice within two days, but not a daily habit', () => {
		const flags = findFlags(
			[
				t('2026-10-03', 'Valley Tires', -700),
				t('2026-10-04', 'Valley Tires', -700),
				...['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'].map(date =>
					t(date, 'Coffee Cart', -4.5, 'Coffee Shops'),
				),
			],
			{ today },
		);

		expect(kinds(flags)).toEqual([['duplicate', 'Valley Tires']]);
		expect(flags[0]).toMatchObject({ severity: 'high', why: 'Valley Tires charged 700.00 1 day apart' });
	});

	it('flags a charge far bigger than usual from a regular place', () => {
		const regular = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'].map(date =>
			t(date, 'Netflix', -15.99),
		);
		const flags = findFlags([...regular, t('2026-10-01', 'Netflix', -199.99)], { today });

		expect(kinds(flags)).toEqual([['unusual', 'Netflix']]);
	});

	it('only flags a store whose charges always vary past twice its biggest ever', () => {
		const store = [12, 85, 40, 230, 19, 64].map((amount, index) => t(`2026-0${index + 3}-02`, 'Amazon', -amount));

		expect(findFlags([...store, t('2026-10-01', 'Amazon', -300)], { today })).toEqual([]);
		expect(kinds(findFlags([...store, t('2026-10-01', 'Amazon', -510)], { today }))).toEqual([['unusual', 'Amazon']]);
	});

	it('counts a renamed merchant as the same place', () => {
		const flags = findFlags(
			[t('2026-07-14', 'Valley Farm and Fence', -900), t('2026-07-24', 'Valley Farm and Fen Anytown', -450)],
			{ today },
		);

		expect(kinds(flags)).toEqual([['newMerchant', 'Valley Farm and Fence']]);
	});

	it('flags tiny charges and big first-time charges from strangers', () => {
		const flags = findFlags([t('2026-10-20', 'XYZ Digital', -1.0), t('2026-10-21', 'Some Store', -420)], { today });

		expect(kinds(flags)).toEqual([
			['tiny', 'XYZ Digital'],
			['newMerchant', 'Some Store'],
		]);
	});

	it('flags fees, and a regular charge whose price went up', () => {
		const streaming = ['2026-05-22', '2026-06-22', '2026-07-22', '2026-08-22', '2026-09-22'].map(date =>
			t(date, 'YouTube Premium', -22.99),
		);
		const flags = findFlags(
			[
				...streaming,
				t('2026-10-22', 'YouTube Premium', -28.99),
				t('2026-10-05', 'Overdraft Fee', -35, 'Fees & Charges'),
			],
			{ today },
		);

		expect(kinds(flags)).toEqual([
			['fee', 'Overdraft Fee'],
			['priceUp', 'YouTube Premium'],
		]);
		expect(flags[1].why).toBe('Was 22.99, now 28.99');
	});

	it('leaves older charges and transfers between your own accounts alone, with stable ids', () => {
		const older = [t('2025-01-03', 'Valley Tires', -700), t('2025-01-03', 'Valley Tires', -700)];
		const transfer = { ...t('2026-10-20', 'Transfer to Visa', -500, 'Transfer'), parentCategory: 'Transfer' };

		expect(findFlags([...older, transfer], { today })).toEqual([]);

		const twice = [t('2026-10-03', 'Shop', -80), t('2026-10-03', 'Shop', -80)];

		expect(findFlags(twice, { today })[0].id).toBe(findFlags([...twice].reverse(), { today })[0].id);
	});
});

describe('comparedWithLastYear', () => {
	it('puts the biggest changes against the same months a year before first', () => {
		const changes = comparedWithLastYear(
			[
				t('2025-09-10', 'Greenbasket', -900, 'Groceries'),
				t('2026-09-10', 'Greenbasket', -1800, 'Groceries'),
				t('2025-09-12', 'Starlink', -120, 'Internet'),
				t('2026-09-12', 'Starlink', -130, 'Internet'),
			],
			['2026-09'],
		);

		expect(changes.map(({ category, change }) => [category, change])).toEqual([
			['Groceries', 900],
			['Internet', 10],
		]);
	});
});
