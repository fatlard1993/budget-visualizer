import { describe, expect, it } from 'bun:test';

import { findContracts, maybeYearly } from './contracts';

const monthly = (payee, amounts, { day = '05', start = [2025, 1], sign = -1 } = {}) =>
	amounts.map((amount, index) => {
		const date = new Date(start[0], start[1] - 1 + index, 1);

		return {
			id: `${payee}-${index}`,
			date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${day}`,
			payee,
			amount: sign * amount,
		};
	});

describe('findContracts', () => {
	const transactions = [
		...monthly('Streamflix', [15, 15, 15, 18, 18, 18, 18, 18, 18, 18, 18, 18]),
		...monthly('Acme Payroll', [3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000], { sign: 1 }),
		...monthly('City Power', [90, 95, 0, 100, 92, 300, 96, 91, 94, 99, 97, 93]).filter(each => each.amount),
		{ id: 'refund', date: '2025-07-20', payee: 'City Power', amount: 50 },
		{ id: 'test', date: '2024-12-20', payee: 'Acme Payroll', amount: 0.03 },
	];
	const contracts = findContracts(transactions, { today: '2026-01-10' });
	const named = name => contracts.find(contract => contract.name === name);

	it('finds contracts both ways, test deposits aside', () => {
		expect(named('Acme Payroll')).toMatchObject({ direction: 'in', cadence: 'monthly', typical: 3000, active: true });
		expect(named('Streamflix')).toMatchObject({ direction: 'out', typical: 18 });
	});

	it('marks a price change, a missed month, a charge out of line, and money back', () => {
		expect(named('Streamflix').steps).toEqual([{ date: '2025-04-05', from: 15, to: 18 }]);
		expect(named('City Power').missed).toEqual(['2025-03']);
		expect(named('City Power').odd.map(payment => payment.amount)).toEqual([300]);
		expect(named('City Power').returnedTotal).toBe(50);
	});
});

describe('findContracts, just started', () => {
	it('knows a new subscription from two charges of the same price a month apart, but not two odd visits', () => {
		const contracts = findContracts(
			[...monthly('Livestream TV', [75, 75], { start: [2025, 11], day: '13' }), ...monthly('Corner Cafe', [12, 31], { start: [2025, 11] })],
			{ today: '2026-01-02' },
		);

		expect(contracts.find(contract => contract.name === 'Livestream TV')).toMatchObject({ cadence: 'monthly', typical: 75, active: true });
		expect(contracts.find(contract => contract.name === 'Corner Cafe')).toBeUndefined();
	});
});

describe('findContracts, kinds', () => {
	it('sorts each contract into a kind by the bank category or the payee', () => {
		const make = (payee, category, sign = -1) =>
			[0, 1, 2, 3].map(index => ({
				id: `${payee}${index}`,
				date: `2025-0${index + 1}-10`,
				payee,
				category,
				amount: sign * 50,
			}));
		const contracts = findContracts(
			[
				...make('Streamflix', 'Streaming Services'),
				...make('Big Mortgage Co', 'Mortgage & Rent'),
				...make('Acme', 'Paycheck', 1),
			],
			{ today: '2025-05-01' },
		);

		expect(Object.fromEntries(contracts.map(contract => [contract.name, contract.group]))).toEqual({
			Streamflix: 'Subscriptions',
			'Big Mortgage Co': 'Home',
			Acme: 'Paychecks',
		});
	});
});

describe('maybeYearly', () => {
	it('finds a subscription bought once in the last year, with when it renews, and not one-off shopping', () => {
		const transactions = [
			{ id: 'a', date: '2026-05-16', payee: 'Dropbox', amount: -120, category: 'Subscriptions' },
			{ id: 'b', date: '2026-03-31', payee: 'Toyshop.com', amount: -60, category: 'Shopping' },
			{ id: 'c', date: '2026-06-22', payee: 'Used piano', amount: -900, category: 'Subscriptions', once: true },
			{ id: 'd', date: '2026-02-01', payee: 'Streamflix', amount: -18, category: 'Subscriptions' },
			{ id: 'e', date: '2026-03-01', payee: 'Streamflix', amount: -18, category: 'Subscriptions' },
		];
		const found = maybeYearly(transactions, [], { today: '2026-11-16' });

		expect(found).toEqual([
			{ key: 'yearly:dropbox', name: 'Dropbox', amount: 120, date: '2026-05-16', renews: '2027-05-16', category: 'Subscriptions' },
		]);
	});
});

describe('findContracts, storefronts', () => {
	it('reads a storefront that bills each add-on apart a month at a time', () => {
		const roku = [3.1, 40, 12.5, 8, 22, 9.9].map((amount, index) => ({
			id: `r${index}`,
			date: `2026-0${index + 4}-1${index}`,
			payee: 'Roku',
			original: 'The Roku Channel',
			amount: -amount,
		}));
		const contracts = findContracts(roku, { today: '2026-10-20' });

		expect(contracts.find(contract => contract.name === 'Roku')).toMatchObject({ cadence: 'monthly', varies: true, last: '2026-09-15' });
	});
});
