import { describe, expect, it } from 'bun:test';

import { animalCosts, farmOutlook, farmReview, kindOf, profileOf } from './farm';

const t = (id, date, payee, amount, category, extra = {}) => ({ id, date, payee, amount, category, ...extra });

const transactions = [
	t('a', '2026-03-10', 'Kim Doe', -600, 'Farm & Fence', { once: true, note: '2 goats and 10 bales of hay' }),
	t('b', '2026-04-02', 'Fence Supply', -2000, 'Farm & Fence', { once: true, note: 'New fence' }),
	t('c', '2026-07-15', 'Venmo: Jo Doe 🌾', -1200, 'Farm & Fence', { note: '3 tons of hay' }),
	t('d', '2026-09-01', 'Valley Veterinary', -140, 'Pets'),
	t('e', '2026-10-05', 'Chewy', -80, 'Pets'),
	t('f', '2026-10-06', 'Hardware Store', -40, 'Farm & Fence'),
	t('g', '2025-06-01', 'Chewy', -70, 'Pets'),
	t('h', '2026-10-07', 'Corner Market', -90, 'Groceries'),
];

describe('kindOf', () => {
	it('sorts farm spending into the animals, builds, hay, vet, food and supplies', () => {
		expect(transactions.slice(0, 6).map(kindOf)).toEqual([
			'Animals bought',
			'Fences and builds',
			'Hay and feed',
			'Vet',
			'Pet food and supplies',
			'Farm supplies',
		]);
	});
});

describe('farmReview', () => {
	const review = farmReview(transactions, {
		today: new Date(2026, 10, 19),
		events: [{ name: 'Goats came home', date: '2026-03-10', kind: 'Farm' }, { name: 'New job', date: '2026-07', kind: 'Job' }],
		loads: [
			{ name: 'Tank de-icer', winterCost: 33, summerCost: 0 },
			{ name: 'Sauna', winterCost: 8, summerCost: 8 },
		],
	});

	it('adds up the last year, everyday apart from one-time, against the year before', () => {
		expect(review.lastYear).toMatchObject({ total: 4060, everyday: 1460, once: 2600, before: 70 });
		expect(review.lastYear.kinds.find(kind => kind.name === 'Hay and feed')).toMatchObject({ amount: 1200, ids: ['c'] });
	});

	it('keeps the farm and pet events, and only the power the animals draw', () => {
		expect(review.animals.map(event => event.name)).toEqual(['Goats came home']);
		expect(review.power).toMatchObject({ winterMonth: 33, summerMonth: 0 });
		expect(review.years.map(year => year.year)).toEqual(['2025', '2026']);
	});
});

describe('animalCosts', () => {
	it('shares the hay among the grazers by size, the food among the pets, and power where it goes', () => {
		const costs = animalCosts(
			[
				{ name: 'Hay and feed', amount: 1200 },
				{ name: 'Pet food and supplies', amount: 1200 },
				{ name: 'Fences and builds', amount: 4000 },
			],
			[
				{ name: 'Alpacas', count: 2 },
				{ name: 'Nubian goats', count: 1 },
				{ name: 'Dogs', count: 2 },
				{ name: 'Chickens', count: 6 },
			],
			[{ name: 'Chicken waterer de-icer', winterCost: 12 }],
		);
		const named = name => costs.find(group => group.name === name);

		// Hay: alpacas 2 × 1 against a goat's 0.8, $100 a month in all
		expect(Math.round(named('Alpacas').parts['Hay and feed'])).toBe(71);
		expect(Math.round(named('Goats').parts['Hay and feed'])).toBe(29);
		// Pet food goes to the dogs alone here; one-time builds aren't shared
		expect(named('Dogs').monthly).toBe(100);
		expect(named('Dogs').perHead).toBe(50);
		// The waterer warms the chickens five months a year
		expect(named('Chickens').parts.Power).toBe(5);
	});
});

describe('profileOf', () => {
	it('knows a sulcata from a cat, and an indoor cat from an outdoor one', () => {
		expect(['Sulcata tortoise', 'Indoor cats', 'Outdoor cats', 'Great Pyrenees'].map(name => profileOf(name).group)).toEqual(['Tortoises', 'Cats', 'Cats', 'Dogs']);
		expect(profileOf('Indoor cats').food).toBeGreaterThan(profileOf('Outdoor cats').food);
	});
});

describe('farmOutlook', () => {
	it('sets what the farm gives back against what it costs, year by year, the maybes apart', () => {
		const outlook = farmOutlook(
			[
				{ name: 'Cow', date: '2027-06', kind: 'Farm', likely: 'expected', cost: 3500, monthly: 100 },
				{ name: 'Milk', date: '2027-10', kind: 'Farm', likely: 'expected', monthly: -90 },
				{ name: 'Kids sold', date: '2028-03', kind: 'Farm', likely: 'expected', cost: -450 },
				{ name: 'Stand', date: '2028-06', kind: 'Farm', likely: 'maybe', cost: 1000, monthly: -100 },
				{ name: 'New job', date: '2027-02', kind: 'Job', monthly: -500 },
			],
			300,
			[{ id: 's', date: '2026-09-01', amount: 40, category: 'Farm sales' }],
			{ today: new Date(2026, 10, 19), years: 2 },
		);

		expect(outlook.sold).toBe(40);
		expect(outlook.years[0]).toEqual({ year: '2027', costs: 3600 + 3500 + 700, back: 270, maybeCosts: 0, maybeBack: 0 });
		expect(outlook.years[1]).toEqual({ year: '2028', costs: 3600 + 1200, back: 1080 + 450, maybeCosts: 1000, maybeBack: 700 });
	});
});
