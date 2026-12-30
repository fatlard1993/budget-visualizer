import { describe, expect, test } from 'bun:test';

import {
	amountLabel,
	convert,
	currentRegimen,
	homemadeCandidates,
	raisedYear,
	paidBackBy,
	priceRecipe,
	readIngredients,
	shoppingList,
	splitLegacyRecipe,
	weighNeeds,
	weighRegimen,
	yearlyPace,
} from './homemade';
import { STARTER_PANTRY, STARTERS, starterFor } from './homemadeStarters';

const pantry = [
	{ id: 'p1', name: 'Elbow macaroni', size: 10, unit: 'lb', price: 16, cup: 4 },
	{ id: 'p2', name: 'Cheddar cheese powder', size: 1, unit: 'lb', price: 16, cup: 4 },
	{ id: 'p3', name: 'Quart zip bags', size: 100, unit: 'each', price: 10 },
	{ id: 'p4', name: 'Milk', size: 1, unit: 'gal', price: 7.68 },
];

const kit = {
	name: 'Mac kits',
	makes: 10,
	servings: 2,
	minutes: 30,
	ingredients: 'Each pack:\n2 cup elbow macaroni\n1/4 cup cheddar powder\n1 quart zip bag\nWhen making:\n1/4 cup milk',
};

describe('readIngredients', () => {
	test('reads amounts, units and names, and which lines are for each pack or for cooking', () => {
		expect(readIngredients('3 cup oats\nEach pack:\n1 1/2 tbsp sugar\n½ tsp salt\nWhen making:\n1 egg\n2 fl oz milk').map(line => [line.section, line.amount, line.unit, line.name])).toEqual([
			['batch', 3, 'cup', 'oats'],
			['pack', 1.5, 'tbsp', 'sugar'],
			['pack', 0.5, 'tsp', 'salt'],
			['cooking', 1, undefined, 'egg'],
			['cooking', 2, 'fl oz', 'milk'],
		]);
	});
});

describe('convert', () => {
	test('within a family, and across volume and weight by what a cup weighs', () => {
		expect(convert(1, 'lb', 'oz')).toBe(16);
		expect(convert(1, 'cup', 'tbsp')).toBe(16);
		expect(convert(2, 'cup', 'lb', { cup: 4 })).toBe(0.5);
		expect(convert(1, 'cup', 'lb')).toBeNull();
		expect(convert(1, 'each', 'oz')).toBeNull();
	});
});

test('a line names a pantry item in the singular or the plural', () => {
	const shelf = [{ name: 'Cheese slices', size: 10, unit: 'each', price: 5 }, { name: 'Glass jar', size: 2, unit: 'each', price: 4 }, { name: 'Boxes', size: 4, unit: 'each', price: 8 }];

	expect(priceRecipe({ ingredients: '1 cheese slice\n1 glass jar\n1 box', makes: 1 }, shelf).lines.map(line => line.cost)).toEqual([0.5, 2, 2]);
});

describe('priceRecipe', () => {
	test('prices every line from the pantry: per pack lines times the packs, a bag named by its size', () => {
		const made = priceRecipe(kit, pantry);

		// 20 cups of pasta is 5 lb ($8); 2.5 cups of powder is 10 oz ($10); 10 bags ($1); 2.5 cups of milk ($0.60)
		expect(made.lines.map(line => Math.round(line.cost * 100) / 100)).toEqual([8, 10, 1, 1.2]);
		expect(made.batch).toBeCloseTo(20.2);
		expect(made.serving).toBeCloseTo(1.01);
		expect(made.unpriced).toEqual([]);
		expect(made.lines[2].unit).toBeUndefined();
	});

	test("says why a line couldn't be priced, and leaves water free", () => {
		const made = priceRecipe({ ingredients: '1 cup saffron\n2 cup water\n1 cup milk powder', makes: 1 }, [{ name: 'Milk powder', size: 1, unit: 'lb', price: 5 }]);

		expect(made.lines.map(line => line.problem ?? line.cost)).toEqual(['not in the pantry', 0, 'Milk powder is sold by the lb: say what a cup of it weighs']);
	});
});

describe('weighNeeds', () => {
	const bought = [
		{ name: 'MAC & CHEESE', category: 'Groceries', count: 4, total: 48, first: '2024-01-01', last: '2025-12-31', lastPrice: 12 },
		{ name: 'KS BABY WIPE', category: 'Kids', count: 6, total: 130, first: '2024-01-01', last: '2025-06-01', lastPrice: 21.7 },
		{ name: 'TV', category: 'Shopping', count: 1, total: 400, first: '2024-05-01', last: '2024-05-01', lastPrice: 400 },
		{ name: 'MATTRESS', category: 'Home', count: 1, total: 700, first: '2024-05-01', last: '2024-05-01', lastPrice: 700 },
	];
	const needs = [{ id: 'n1', name: 'Mac and cheese', unit: 'serving' }];
	const recipes = [{ ...kit, id: 'r1', need: 'n1' }];
	const products = [
		{ id: 'b1', need: 'n1', name: 'Boxed', servings: 24, match: ['mac & cheese'] },
		{ id: 'b2', need: 'n1', name: 'Fancy', price: 6, servings: 2 },
	];

	test("ranks every way of meeting a need by a unit's cost, at the pace the receipts show, against the way you do now", () => {
		const { rows, matched } = weighNeeds(needs, recipes, products, pantry, bought);
		const [row] = rows;

		expect(row.options.map(option => [option.name, Math.round(option.unit * 100) / 100])).toEqual([
			['Boxed', 0.5],
			['Mac kits', 1.01],
			['Fancy', 3],
		]);
		expect(row.units).toBeCloseTo(48, 0);
		expect(row.current.name).toBe('Boxed');
		expect(row.options[0].fromReceipts).toBe(true);

		const made = row.options[1];

		expect(made.year.saving).toBeCloseTo(-0.51 * row.units, 1);
		expect(made.year.hours).toBeCloseTo((1.5 * row.units) / 60, 2);
		expect(matched.has('MAC & CHEESE')).toBe(true);
	});

	test("a recipe with lines not yet priced can't be the cheapest way", () => {
		const [row] = weighNeeds(needs, [{ ...recipes[0], ingredients: '1 cup saffron' }], products, pantry, bought).rows;

		expect(row.cheapest.name).toBe('Boxed');
		expect(row.options.at(-1)).toMatchObject({ name: 'Mac kits', unit: null });
	});

	test('a pace and a current way you give win over the receipts', () => {
		const [row] = weighNeeds([{ ...needs[0], perYear: 100, current: 'product:b2' }], recipes, products, pantry, bought).rows;

		expect(row.units).toBe(100);
		expect(row.current.name).toBe('Fancy');
		expect(row.options.find(option => option.name === 'Mac kits').year.saving).toBeCloseTo(199);
	});

	test('a tool not owned yet is a cost up front, earned back from the saving, once however many ways use it', () => {
		const tools = [
			{ id: 't1', name: 'Chest freezer', price: 398, years: 10 },
			{ id: 't2', name: 'Air fryer', price: 120, owned: true },
		];
		const withTools = [{ ...recipes[0], tools: ['t1', 't2'] }, { ...recipes[0], id: 'r2', name: 'Big kits', tools: ['t1'] }];
		const [row] = weighNeeds([{ ...needs[0], perYear: 100, current: 'product:b2' }], withTools, products, pantry, bought, tools).rows;
		const made = row.options.find(option => option.name === 'Mac kits');

		expect(made.upfront.total).toBe(398);
		expect(made.payback.years).toBeCloseTo(2, 1);
		expect(made.payback.wearsOut).toBe(false);
		expect(row.options.find(option => option.name === 'Fancy').payback).toBeNull();

		const regimen = weighRegimen(
			{
				plan: [
					{ need: 'n1', option: 'recipe:r1', count: 1 },
					{ need: 'n1', option: 'recipe:r2', count: 1 },
				],
			},
			[row],
		);

		expect(regimen.upfront.tools.map(tool => tool.name)).toEqual(['Chest freezer']);
		expect(regimen.payback.years).toBeCloseTo(398 / ((3 - 1.01) * 2 * 52), 2);

		const [worn] = weighNeeds(
			[{ ...needs[0], perYear: 100, current: 'product:b2' }],
			withTools,
			products,
			pantry,
			bought,
			[{ ...tools[0], years: 1 }],
		).rows;

		expect(worn.options.find(option => option.name === 'Mac kits').payback.wearsOut).toBe(true);

		const [losing] = weighNeeds([{ ...needs[0], perYear: 100 }], withTools, products, pantry, bought, tools).rows;

		expect(losing.options.find(option => option.name === 'Mac kits').payback.years).toBe(Infinity);
		expect(paidBackBy(2, new Date(2026, 10, 21))).toBe('2028-11');
		expect(paidBackBy(0.1, new Date(2026, 10, 21))).toBe('2027-01');
	});

	test("a payback that never comes doesn't wear out first, and one past the horizon has no date", () => {
		const freezer = { id: 't1', name: 'Chest freezer', price: 230, years: 15 };
		const withFreezer = [{ ...recipes[0], tools: ['t1'] }];
		const weigh = (need, tools) => weighNeeds([need], withFreezer, products, pantry, bought, tools).rows[0].options.find(option => option.name === 'Mac kits');

		// The way you do now saves nothing against itself
		const same = weigh({ ...needs[0], perYear: 100, current: 'recipe:r1' }, [freezer]);

		expect(same.payback).toEqual({ years: Infinity, wearsOut: false });
		expect(paidBackBy(same.payback.years)).toBeNull();

		// A lifespan of 0 is unknown, not already worn out
		expect(weigh({ ...needs[0], perYear: 100, current: 'product:b2' }, [{ ...freezer, years: 0 }]).payback.wearsOut).toBe(false);

		// Owned, or free, costs nothing up front and has no payback
		expect(weigh({ ...needs[0], perYear: 100, current: 'product:b2' }, [{ ...freezer, owned: true }]).payback).toBeNull();
		expect(weigh({ ...needs[0], perYear: 100, current: 'product:b2' }, [{ ...freezer, price: '' }]).payback).toBeNull();

		// Unpaced, there's no saving a year to earn it back from
		const [unpaced] = weighNeeds(needs, withFreezer, products, pantry, [], [freezer]).rows;

		expect(unpaced.paced).toBe(false);
		expect(unpaced.options.find(option => option.name === 'Mac kits').payback).toBeNull();

		expect(paidBackBy(100, new Date(2026, 10, 21))).toBe('2126-11');
		expect(paidBackBy(230 / 1e-9)).toBeNull();
	});

	test("animals cost their year's upkeep whatever's used: the extra sold at what it brings, the shortfall bought", () => {
		const flock = { weekly: 10, yearly: 100, output: 70, sells: 0.4, minutes: 105 };

		// 52 x 70 = 3640 eggs; 1560 used, 2080 sold
		expect(raisedYear(flock, 1560, 0.25)).toMatchObject({ upkeep: 620, extra: 2080, short: 0, sold: 832, hours: 91 });
		expect(raisedYear(flock, 1560, 0.25).cost).toBeCloseTo(-212);
		// Nothing sold: the whole upkeep, however few are used
		expect(raisedYear({ ...flock, sells: 0 }, 100).cost).toBe(620);
		// More than they give: the rest bought
		expect(raisedYear(flock, 4640, 0.25).cost).toBeCloseTo(620 + 1000 * 0.25);
	});

	test('a raised way is ranked by what its year comes to at your pace, and a regimen costs it at its own count', () => {
		const eggPantry = [{ id: 'f', name: 'Layer feed', size: 50, unit: 'lb', price: 20 }];
		const eggs = [{ id: 'e', name: 'Eggs', unit: 'egg', perYear: 520, current: 'product:carton' }];
		const flock = { id: 'hens', need: 'e', kind: 'raised', name: 'The flock', servings: 70, minutes: 105, ingredients: '25 lb layer feed', yearly: 100 };
		const cartons = [{ id: 'carton', need: 'e', name: 'Cartons', price: 15, servings: 60 }];
		const [row] = weighNeeds(eggs, [flock], cartons, eggPantry, []).rows;
		const raised = row.options.find(option => option.kind === 'raised');

		// $10 a week of feed and $100 a year, nothing sold: $620 for the 520 eggs used
		expect(raised.year.cost).toBeCloseTo(620);
		expect(raised.year.hours).toBeCloseTo(91);
		expect(raised.year.saving).toBeCloseTo(130 - 620);
		expect(row.cheapest.name).toBe('Cartons');

		const [selling] = weighNeeds(eggs, [{ ...flock, sells: 0.4 }], cartons, eggPantry, []).rows;

		expect(selling.cheapest.name).toBe('The flock');
		expect(selling.options[0].year.cost).toBeCloseTo(620 - (3640 - 520) * 0.4);

		const regimen = weighRegimen({ plan: [{ need: 'e', option: 'recipe:hens', count: 30 }] }, [row]);

		expect(regimen.week).toBeCloseTo(620 / 52);
		expect(regimen.lines[0].batches).toBe(0);
		expect(regimen.hoursMonth).toBeCloseTo((105 * 52) / 12 / 60);
	});

	test("animals with no output a week aren't priced, and animals that are the way you do now buy their shortfall at the store", () => {
		const eggPantry = [{ id: 'f', name: 'Layer feed', size: 50, unit: 'lb', price: 20 }];
		const cartons = [{ id: 'carton', need: 'e', name: 'Cartons', price: 15, servings: 60 }];
		const flock = { id: 'hens', need: 'e', kind: 'raised', name: 'The flock', minutes: 105, ingredients: '25 lb layer feed' };
		const [blank] = weighNeeds([{ id: 'e', unit: 'egg', perYear: 520 }], [flock], cartons, eggPantry, []).rows;
		const unset = blank.options.find(option => option.kind === 'raised');

		expect(unset.unit).toBeNull();
		expect(unset.unpriced.map(line => line.name)).toEqual(['what they give a week']);
		expect(blank.cheapest.name).toBe('Cartons');

		const [kept] = weighNeeds([{ id: 'e', unit: 'egg', perYear: 5200, current: 'recipe:hens' }], [{ ...flock, servings: 70 }], cartons, eggPantry, []).rows;

		// 3640 laid, 1560 short at the cartons' $0.25
		expect(kept.current.year.cost).toBeCloseTo(520 + 1560 * 0.25);
	});

	test('the candidates are everyday things bought again and not yet claimed', () => {
		const { matched, perYear } = weighNeeds(needs, recipes, products, pantry, bought);

		expect(homemadeCandidates(bought, matched, perYear).map(item => item.name)).toEqual(['KS BABY WIPE']);
	});

	test('a regimen costs its week, its making and the same units the way you do now', () => {
		const { rows } = weighNeeds(needs, recipes, products, pantry, bought);
		const regimen = weighRegimen({ plan: [{ need: 'n1', option: 'recipe:r1', count: 2 }, { need: 'n1', option: 'recipe:gone', count: 1 }] }, rows);

		expect(regimen.week).toBeCloseTo(2.02);
		expect(regimen.year).toBeCloseTo(105.04);
		expect(regimen.nowYear).toBeCloseTo(52);
		expect(regimen.lines[0].batches).toBeCloseTo(0.1);
		expect(regimen.hoursMonth).toBeCloseTo((3 * 52) / 12 / 60);
		expect(regimen.gaps).toHaveLength(1);
	});

	test('what you do now, as a regimen, costs what the receipts show a year', () => {
		const { rows } = weighNeeds(needs, recipes, products, pantry, bought);

		expect(weighRegimen(currentRegimen(rows), rows).year).toBeCloseTo(24, 0);
	});
});

test('a recipe from before needs splits into the need it serves and the product it stood against', () => {
	expect(splitLegacyRecipe({ name: 'Mac kits', replaces: 'Boxed', store: 12, storeServings: 24, perYear: 5, match: ['X'], kind: 'Food' })).toEqual({
		need: { name: 'Boxed', unit: 'serving', kind: 'Food', perYear: 120 },
		product: { name: 'Boxed', price: 12, servings: 24, match: ['X'] },
	});
	expect(splitLegacyRecipe({ name: 'Soup' }).product).toBeNull();
});

test("each store's receipts set their own span, so a long history at one doesn't thin another's pace", () => {
	const perYear = yearlyPace([
		{ name: 'OLD LOT', store: 'eBay', total: 70, first: '2019-01-01', last: '2019-01-01' },
		{ name: 'NEW LOT', store: 'eBay', total: 10, first: '2026-01-01', last: '2026-01-01' },
		{ name: 'SOAP', store: 'Costco', total: 40, first: '2024-01-01', last: '2025-12-31' },
	]);

	expect(perYear({ store: 'Costco', total: 40 })).toBeCloseTo(20, 0);
	expect(perYear({ store: 'eBay', total: 70 })).toBeCloseTo(10, 0);
});

describe('shoppingList', () => {
	test('adds up each pantry item over the planned batches into packages to buy', () => {
		const list = shoppingList([{ recipe: kit, batches: 3 }], pantry);
		const pasta = list.items.find(each => each.item.name === 'Elbow macaroni');

		expect(pasta.amount).toBe(15);
		expect(pasta.packages).toBe(2);
		expect(pasta.buy).toBe(32);
		expect(list.used).toBeCloseTo(60.6);
		expect(shoppingList([{ recipe: { ingredients: '2 cup water', makes: 1 }, batches: 1 }], pantry).unpriced).toEqual([]);
	});
});

describe('the starters', () => {
	test('every starter line prices from the starter pantry', () => {
		for (const recipe of STARTERS.flatMap(starter => starter.made)) expect([recipe.name, priceRecipe(recipe, STARTER_PANTRY).unpriced]).toEqual([recipe.name, []]);
	});

	test('a starter is offered beside what it stands in for', () => {
		expect(starterFor('MAC & CHEESE')?.name).toBe('Mac and cheese');
		expect(starterFor('VAR. MUFFIN')?.name).toBe('Muffins');
		expect(starterFor('KS BABY WIPE')?.name).toBe('Baby wipes');
		expect(starterFor('AHOXI 200LDS')?.name).toBe('Laundry');
		expect(starterFor('CASCADE GEL')?.name).toBe('Dishwasher');
		expect(starterFor('DAWN PLATINM')?.name).toBe('Dish soap');
		expect(starterFor('JD CROISSANT')?.name).toBe('Breakfast sandwiches');
		expect(starterFor('MOTOR PIZZA')?.name).toBe('Pizza');
		expect(starterFor('TIDE PODS')?.name).toBe('Laundry');
		expect(starterFor('LACROIX')).toBeUndefined();
	});
});

test('amountLabel writes amounts the way a recipe does', () => {
	expect([0.25, 1.5, 2, 2 / 3, 1.37, 0.0098].map(amountLabel)).toEqual(['¼', '1½', '2', '⅔', '1.37', '0.01']);
});
