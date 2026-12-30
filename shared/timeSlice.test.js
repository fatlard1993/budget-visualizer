import { describe, expect, test } from 'bun:test';

import { compareSlices, timeSlice } from './timeSlice';

const contract = {
	name: 'Valley Power',
	group: 'Utilities',
	direction: 'out',
	typical: 100,
	payments: [
		{ date: '2026-09-19', amount: 100 },
		{ date: '2026-10-19', amount: 140 },
	],
	missed: [],
	odd: [{ date: '2026-10-19' }],
	doubled: [],
	steps: [],
	returned: [],
};
const options = {
	transactions: [
		{ id: 'a', date: '2026-09-03', amount: -50, payee: 'Corner Market', category: 'Groceries', account: '1234 Visa Credit Card' },
		{ id: 'b', date: '2026-10-20', amount: 50, payee: 'Payment', account: '1234 Visa Credit Card' },
		{ id: 'c', date: '2026-10-05', amount: -20, payee: 'Venmo', account: 'Venmo', venmo: { person: 'Kim Doe' } },
	],
	lines: [{ id: 'g', name: 'Groceries', match: ['groceries'] }],
	contracts: [contract],
	pay: { checks: [{ date: '2026-09-30', net: 1000, gross: 1500 }, { date: '2026-10-15', net: 1000, gross: 1500 }] },
	power: {
		months: [
			{ month: '2026-09', kwh: 600, meters: { House: 600 }, bill: 80 },
			{ month: '2026-10', kwh: 900, meters: { House: 900 }, bill: null },
		],
	},
	rentals: [
		{
			timeline: [
				{ month: '2026-09', received: 400, owed: 500, tenants: ['Jo'], power: 50 },
				{ month: '2026-10', received: 500, owed: 500, tenants: ['Sam'], power: 70 },
			],
		},
	],
	today: '2026-11-11',
};

describe('timeSlice', () => {
	const slice = timeSlice({ ...options, from: '2026-09', to: '2026-10' });

	test('totals a span across everything', () => {
		expect(slice.months).toBe(2);
		expect(slice.pay).toMatchObject({ net: 2000, gross: 3000 });
		expect(slice.bills).toEqual([expect.objectContaining({ name: 'Valley Power', total: 240, count: 2, odd: 1 })]);
		expect(slice.power).toMatchObject({ kwh: 1500, bills: 80, billed: 1 });
		expect(slice.rent).toMatchObject({ received: 900, owed: 1000, tenants: ['Jo', 'Sam'] });
		expect(slice.cards).toEqual([expect.objectContaining({ charges: 50, paid: 50 })]);
		expect(slice.lines[0]).toEqual({ name: 'Groceries', total: 50 });
	});

	test('takes the months either way round', () => {
		expect(timeSlice({ ...options, from: '2026-10', to: '2026-09' }).from).toBe('2026-09');
	});
});

describe('compareSlices', () => {
	test('puts two spans side by side a month at a time', () => {
		const rows = compareSlices(
			timeSlice({ ...options, from: '2026-09', to: '2026-09' }),
			timeSlice({ ...options, from: '2026-09', to: '2026-10' }),
		);
		const rent = rows.find(row => row.name === 'Rent in');

		expect(rent).toMatchObject({ a: 400, b: 450 });
		expect(rows.find(row => row.name === 'The rental nets')).toMatchObject({ a: 350, b: 390 });
		// Two paychecks in two months, one in one: a month's pay either way
		expect(rows.find(row => row.name === 'Pay landed')).toMatchObject({ a: 1000, b: 1000 });
	});
});
