import { describe, expect, test } from 'bun:test';

import { loadEstimate, powerFacts } from './power';

const months = ['2024-11', '2024-12', '2025-01', '2025-02', '2025-03', '2025-04', '2025-05'];
const reading = (month, meter, kwh, temp) => ({ month, meter, kwh, temp });

// A fixed $50 plus 10 cents a kilowatt-hour, paid the month after
const bill = (month, kwh) => {
	const [year, number] = month.split('-').map(Number);
	const paid = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;

	return { date: `${paid}-19`, amount: -(50 + kwh * 0.1), payee: 'Valley Power & Light' };
};

describe('powerFacts', () => {
	const readings = months.flatMap(month => [
		reading(month, 'Main house', 3000, 35),
		reading(month, 'Cottage', 1000, 35),
	]);
	const transactions = [
		...months.map(month => bill(month, 4000)),
		{ date: '2025-01-05', amount: -40, payee: 'Gull Energy', category: 'Gas' },
	];
	// Vary the use so the fixed charge and the price can be told apart
	readings[0].kwh = 5000;
	transactions[0] = bill('2024-11', 6000);

	const facts = powerFacts(readings, transactions, { today: '2025-06-10' });

	test('orders meters by what they use and adds them up each month', () => {
		expect(facts.meters).toEqual(['Main house', 'Cottage']);
		expect(facts.months[1]).toMatchObject({ month: '2024-12', kwh: 4000, meters: { 'Main house': 3000, Cottage: 1000 } });
	});

	test("pairs each month with the next month's bill, gas stations aside", () => {
		expect(facts.months[0].bill).toBeCloseTo(650);
		expect(facts.months[2].bill).toBeCloseTo(450);
	});

	test('finds the fixed charge and the price of a kilowatt-hour', () => {
		expect(facts.fit.rate).toBeCloseTo(0.1);
		expect(facts.fit.base).toBeCloseTo(50);
	});

	test('compares a whole winter per cold degree', () => {
		expect(facts.winters).toHaveLength(1);
		expect(facts.winters[0]).toMatchObject({ label: '2024–25', kwh: 26000 });
		expect(facts.winters[0].perDegree).toBeCloseTo(26000 / (6 * 30 * 30.4));
	});

	test('is null without readings', () => {
		expect(powerFacts([], [])).toBeNull();
	});
});

describe('loadEstimate', () => {
	test("each load's month, winter and summer, against what the meter read", () => {
		const power = {
			meters: ['House'],
			fit: { rate: 0.1, base: 40 },
			months: [
				{ month: '2025-12', meters: { House: 3000 } },
				{ month: '2026-01', meters: { House: 3000 } },
				{ month: '2026-07', meters: { House: 1000 } },
			],
		};
		const { rows, meters } = loadEstimate(
			[
				{ name: 'Tank heater', meter: 'House', watts: 1500, hours: 24, duty: 50, season: 'winter' },
				{ name: 'Well pump', meter: 'House', watts: 1000, hours: 2, season: 'year' },
				{ name: 'Window unit', meter: 'House', watts: 1000, hours: 10, season: 'summer' },
			],
			power,
		);

		expect(Math.round(rows[0].winter)).toBe(547);
		expect(rows[0].summer).toBe(0);
		expect(Math.round(rows[1].winterCost)).toBe(6);
		expect(rows[2]).toMatchObject({ winter: 0, summer: 304 });
		expect(meters[0]).toMatchObject({ meter: 'House', read: { winter: 3000, summer: 1000 } });
		expect(Math.round(meters[0].rest.winter)).toBe(3000 - 547 - 61);
		expect(Math.round(meters[0].heat)).toBe(3000 - 547 - 61 - (1000 - 61 - 304));
	});
});
