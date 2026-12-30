import { describe, expect, test } from 'bun:test';

import { isRent, rentalFacts } from './rental';

const venmo = (date, amount, person) => ({
	id: `${date}-${person}`,
	date,
	amount,
	payee: 'Venmo',
	original: 'Venmo',
	account: 'Venmo',
	venmo: { person },
});

describe('rentalFacts', () => {
	const tenants = [
		{ name: 'Kim & Jo', people: ['Kim Doe', 'Jo Smith'], from: '2025-01', to: '2025-03', rent: 500 },
		{ name: 'Sam Lee', from: '2025-04', rent: 400 },
	];
	const transactions = [
		venmo('2025-01-02', 500, 'Kim Doe'),
		venmo('2025-02-02', 250, 'Jo Smith'),
		venmo('2025-02-20', 50, 'Kim Doe'),
		venmo('2025-05-01', 400, 'Sam Lee'),
		venmo('2025-05-09', 30, 'Pat Jones'),
		{ ...venmo('2025-04-01', -20, 'Sam Lee') },
		// Rent by check, named after its tenant
		{ id: 'check', date: '2025-04-03', amount: 400, payee: 'Sam Lee', kind: 'person', label: 'l1' },
	];
	const power = {
		meters: ['Big house', 'Little house'],
		fit: { rate: 0.1, base: 40 },
		months: [{ month: '2025-01', meters: { 'Big house': 2000, 'Little house': 1000 } }],
	};
	const facts = rentalFacts({ tenants, transactions, power, today: '2025-05-15' });

	test("counts each stay's rent from its names, while they lived there", () => {
		expect(facts.stays.map(stay => [stay.name, stay.months, stay.owed, stay.received])).toEqual([
			// The $50 with no note is money back for something, not rent
			['Kim & Jo', 3, 1500, 750],
			['Sam Lee', 2, 800, 800],
		]);
		expect(facts.stays[0].short).toBe(750);
	});

	test("lays the months out with who lived there and the meter's power", () => {
		expect(facts.timeline[0]).toMatchObject({ month: '2025-01', tenants: ['Kim & Jo'], received: 500, owed: 500 });
		expect(facts.timeline[0].power).toBeCloseTo(120);
		expect(facts.timeline[3]).toMatchObject({ month: '2025-04', tenants: ['Sam Lee'], received: 400, power: null });
	});

	test('is null without a stay', () => {
		expect(rentalFacts({ tenants: [], transactions })).toBeNull();
	});
});

describe('isRent', () => {
	test('counts a house mark, the word rent, or a big unmarked payment, not money back for other things', () => {
		const venmo = (amount, note) => ({ amount, venmo: { note } });

		expect([
			isRent(venmo(800, '🏠'), 800),
			isRent(venmo(400, 'March rent'), 800),
			isRent(venmo(800, ''), 800),
			isRent(venmo(600, '🏠 paint'), 800),
			isRent(venmo(60, 'Concert'), 800),
			isRent(venmo(50, ''), 800),
		]).toEqual([true, true, true, false, false, false]);
	});
});

describe('rentalFacts, the house\'s other costs', () => {
	test('counts charges whose note names the house against it, by month', () => {
		const facts = rentalFacts({
			tenants: [{ name: 'Kim', house: 'Little house', from: '2025-01', rent: 500 }],
			transactions: [
				{ id: 'd', date: '2025-02-10', payee: 'County Landfill', amount: -71, note: 'Dump run clearing out the little house' },
			],
			house: 'Little house',
			today: '2025-04-01',
		});

		expect(facts.costs.map(cost => cost.id)).toEqual(['d']);
		expect(facts.timeline.find(month => month.month === '2025-02').costs).toBe(71);
	});
});

describe('rentalFacts, what the houses share', () => {
	test('puts its share of a shared bill and of a load on the other meter on the house', () => {
		const facts = rentalFacts({
			tenants: [{ name: 'Kim', house: 'Little house', from: '2025-01', rent: 500 }],
			transactions: [{ id: 'i', date: '2025-02-03', payee: 'Starlink', amount: -120 }],
			lines: [{ id: 'net', name: 'Internet', match: ['starlink'], rentalShare: 50 }],
			loads: [{ name: 'Well pump', meter: 'Big house', winterCost: 10, summerCost: 20, rentalShare: 30 }],
			power: { fit: { rate: 0.1, base: 0 }, meters: ['Big house', 'Little house'], months: [{ month: '2025-02', meters: { 'Little house': 100 } }, { month: '2025-06', meters: { 'Little house': 100 } }] },
			house: 'Little house',
			today: '2025-07-01',
		});
		const month = name => facts.timeline.find(each => each.month === name);

		expect(month('2025-02').shared).toBe(60);
		expect(month('2025-02').power).toBeCloseTo(13);
		expect(month('2025-06').power).toBeCloseTo(16);
	});
});

describe('rentalFacts, since the place was bought', () => {
	test('counts the empty months before the first stay', () => {
		const facts = rentalFacts({ tenants: [{ name: 'Kim', house: 'Little house', from: '2025-03', rent: 500 }], transactions: [], house: 'Little house', since: '2025-01', today: '2025-04-01' });

		expect(facts.timeline.slice(0, 2).map(month => [month.month, month.tenants.length])).toEqual([['2025-01', 0], ['2025-02', 0]]);
	});

	test('an empty month carries only what is all its own, not its share of what the houses share', () => {
		const facts = rentalFacts({
			tenants: [{ name: 'Kim', house: 'Little house', from: '2025-03', rent: 500 }],
			transactions: [
				{ id: 'i', date: '2025-01-03', payee: 'Starlink', amount: -120 },
				{ id: 's', date: '2025-01-09', payee: 'Pumping Co', amount: -600 },
			],
			lines: [
				{ id: 'net', name: 'Internet', match: ['starlink'], rentalShare: 50 },
				{ id: 'sep', name: 'Its septic', match: ['pumping co'], rentalShare: 100 },
			],
			house: 'Little house',
			since: '2025-01',
			today: '2025-04-01',
		});

		expect(facts.timeline[0].shared).toBe(600);
	});
});

describe('isRent, a house with something beside it', () => {
	test('counts a house with a stray mark as rent', () => {
		expect(isRent({ amount: 600, venmo: { note: '🏠:' } }, 600)).toBe(true);
	});
});
