// Making your own of what you'd buy packaged (a mac and cheese kit, a rice pilaf mix, muffin mix, wipes): each recipe
// priced from the pantry's bulk prices, set against the store's version, and weighed by how much of it you buy a year

import { itemKey } from './receipts';

const sum = list => list.reduce((total, each) => total + each, 0);

// Each unit in its family's smallest: ounces for weight, teaspoons for volume, ones for counts
const UNITS = {
	weight: { oz: 1, lb: 16, g: 1 / 28.3495, kg: 35.274 },
	volume: { tsp: 1, tbsp: 3, cup: 48, 'fl oz': 6, pt: 96, qt: 192, gal: 768, ml: 0.202884, l: 202.884 },
	count: { each: 1, dozen: 12 },
};

const ALIASES = {
	ounce: 'oz', ounces: 'oz', 'oz.': 'oz',
	lbs: 'lb', pound: 'lb', pounds: 'lb',
	gram: 'g', grams: 'g',
	kilogram: 'kg', kilograms: 'kg',
	teaspoon: 'tsp', teaspoons: 'tsp', t: 'tsp',
	tablespoon: 'tbsp', tablespoons: 'tbsp', tbs: 'tbsp', tbl: 'tbsp',
	cups: 'cup', c: 'cup',
	'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz', floz: 'fl oz',
	pint: 'pt', pints: 'pt',
	quart: 'qt', quarts: 'qt',
	gallon: 'gal', gallons: 'gal',
	milliliter: 'ml', milliliters: 'ml',
	liter: 'l', liters: 'l',
	ea: 'each', ct: 'each', count: 'each', piece: 'each', pieces: 'each', sheet: 'each', sheets: 'each', roll: 'each', rolls: 'each',
};

/** A unit as this file spells it ('Tablespoons' → 'tbsp'), or nothing when it isn't one */
export const unitOf = word => {
	const lower = String(word ?? '').trim().toLowerCase();
	const unit = ALIASES[lower] ?? lower;

	return Object.values(UNITS).some(family => unit in family) ? unit : undefined;
};

const familyOf = unit => Object.keys(UNITS).find(family => unit in UNITS[family]);

/**
 * An amount in one unit as another, or null when they don't measure the same thing. `cup` is what a cup weighs in
 * ounces, which lets a recipe's cups take a pantry item sold by the pound
 */
export const convert = (amount, from, to, { cup } = {}) => {
	const [a, b] = [familyOf(from), familyOf(to)];

	if (!a || !b) return null;
	if (a === b) return (amount * UNITS[a][from]) / UNITS[b][to];

	if (cup > 0 && a === 'volume' && b === 'weight') return ((amount * UNITS.volume[from]) / UNITS.volume.cup) * cup / UNITS.weight[to];
	if (cup > 0 && a === 'weight' && b === 'volume') return ((amount * UNITS.weight[from]) / cup) * UNITS.volume.cup / UNITS.volume[to];

	// Ounces of something poured are fluid ounces
	if (from === 'oz' && b === 'volume') return (amount * UNITS.volume['fl oz']) / UNITS.volume[to];

	return null;
};

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

// "1 1/2", "1/4", "1.5", "½", "1½" at the start of a line
const AMOUNT = /^(\d+(?:\.\d+)?\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+\s*[¼½¾⅓⅔⅛]?|[¼½¾⅓⅔⅛])\s*/;

const readAmount = text =>
	text
		.trim()
		.split(/\s+/)
		.reduce((total, part) => {
			const fraction = part.match(/^(\d*)([¼½¾⅓⅔⅛])$/);

			if (fraction) return total + Number(fraction[1] || 0) + FRACTIONS[fraction[2]];

			const [top, bottom] = part.split('/');

			return total + (bottom ? Number(top) / Number(bottom) : Number(top));
		}, 0);

/** The unit a line opens with, if any, and what it measures */
const unitAndName = rest => {
	const fluid = rest.match(/^(fl(?:uid)?\.? ?oz\.?|fluid ounces?)\s+(.*)$/i);

	if (fluid) return { unit: 'fl oz', name: fluid[2] };

	const [first, ...after] = rest.split(/\s+/);
	const unit = unitOf(first);

	return unit ? { unit, name: after.join(' ') } : { unit: undefined, name: rest };
};

// The headings that change what the lines under them are: the whole batch (the default), each pack, or what's added
// each time a pack is made
const SECTIONS = [
	['pack', /^(each|per|in each) (pack|bag|jar|kit)s?:?$/i],
	['cooking', /^(when|at) (making|cooking|baking)( it| one)?:?$|^to make:?$/i],
	['batch', /^(the |for the |whole )?batch:?$/i],
];

/**
 * A recipe's ingredients as written, one a line: an amount, maybe a unit, then what it is ("1/4 cup cheddar powder").
 * Lines under "Each pack:" are for every pack, under "When making:" are added each time one is made, the rest are
 * for the whole batch
 */
export const readIngredients = text => {
	let section = 'batch';

	return String(text ?? '')
		.split('\n')
		.map(line => line.trim())
		.filter(Boolean)
		.flatMap(line => {
			const heading = SECTIONS.find(([, pattern]) => pattern.test(line));

			if (heading) {
				section = heading[0];

				return [];
			}

			const found = line.match(AMOUNT);
			const amount = found ? readAmount(found[1]) : 1;
			const rest = (found ? line.slice(found[0].length) : line).replace(/^of\s+/i, '');

			return [{ raw: line, section, amount, ...unitAndName(rest), whole: rest }];
		});
};

const words = text =>
	String(text ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9 ]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		// One of a plural: slices a slice, boxes a box, glass still a glass
		.map(word => (word.length > 3 ? word.replace(/(?<=(?:s|x|ch|sh))es$|(?<!s)s$/, '') : word));

const contains = (outer, inner) => inner.length && inner.every(word => outer.includes(word));

/** The pantry item a line names: the longest one its words hold, or the one holding its words */
const findItem = (name, pantry) => {
	const wanted = words(name);
	const holding = pantry.filter(item => contains(wanted, words(item.name))).sort((a, b) => words(b.name).length - words(a.name).length);

	return holding[0] ?? pantry.filter(item => contains(words(item.name), wanted)).sort((a, b) => words(a.name).length - words(b.name).length)[0];
};

// What comes from the tap costs nothing worth counting
const FREE = /^(hot |cold |warm |boiling )?water$|^ice$/i;

/** A pantry item's price for one of its units, or null when it lacks a price or a size */
const unitPrice = item => (Number(item.price) > 0 && Number(item.size) > 0 ? Number(item.price) / Number(item.size) : null);

/**
 * What a recipe costs from the pantry: each line priced (or why it couldn't be), and the batch, a pack and a serving
 * @param {{ ingredients?: string, makes?: number, servings?: number }} recipe `makes` packs a batch, `servings` in each
 * @param {object[]} pantry bulk prices: `name`, `size` in `unit`, `price`, and `cup`, the ounces a cup weighs
 */
export const priceRecipe = (recipe, pantry) => {
	const packs = Number(recipe.makes) > 0 ? Number(recipe.makes) : 1;
	const servings = packs * (Number(recipe.servings) > 0 ? Number(recipe.servings) : 1);
	const lines = readIngredients(recipe.ingredients).map(line => {
		// "1 quart zip bag" names a bag, not a quart of one
		const whole = line.unit && findItem(line.whole, pantry);
		const sized = whole && words(whole.name).length > words(line.name).length;
		const item = sized ? whole : findItem(line.name, pantry);
		const unit = sized ? undefined : line.unit;
		const perBatch = line.section === 'batch' ? line.amount : line.amount * packs;

		if (!item && FREE.test(line.name.trim())) return { ...line, perBatch, cost: 0 };

		if (!item) return { ...line, perBatch, cost: null, problem: 'not in the pantry' };

		const itemUnit = unitOf(item.unit) ?? 'each';
		// The line as measured: a bag named by its size is counted, not measured
		const measured = { ...line, unit };
		const used = unit ? convert(perBatch, unit, itemUnit, { cup: Number(item.cup) }) : perBatch;
		const price = unitPrice(item);

		if (used === null) {
			return { ...measured, item, perBatch, cost: null, problem: `${item.name} is sold by the ${itemUnit}: say what a cup of it weighs` };
		}

		if (price === null) return { ...measured, item, perBatch, used, cost: null, problem: `${item.name} has no price` };

		return { ...measured, item, perBatch, used, cost: used * price };
	});
	const batch = sum(lines.map(line => line.cost ?? 0));

	return {
		lines,
		batch,
		pack: batch / packs,
		serving: batch / servings,
		packs,
		servings,
		unpriced: lines.filter(line => line.cost === null),
	};
};

/**
 * An item's spending a year: its total over the years its store's receipts cover, since each store's history starts
 * when its exports do (years of one store's against months of another's). At least a season, so one early receipt
 * isn't a fortune
 * @param {object[]} bought receipt items by name, each with its `store`
 */
export const yearlyPace = bought => {
	const spans = new Map();

	for (const item of bought) {
		const span = spans.get(item.store ?? '') ?? { from: item.first, to: item.last };

		if (item.first && !(span.from <= item.first)) span.from = item.first;
		if (item.last && !(span.to >= item.last)) span.to = item.last;

		spans.set(item.store ?? '', span);
	}

	const years = store => {
		const span = spans.get(store ?? '');

		return span?.from && span.to ? Math.max(0.25, (new Date(span.to) - new Date(span.from)) / (365.25 * 864e5)) : 1;
	};

	return item => item.total / years(item.store);
};

/** How an option is named in a regimen or as a need's current way: which collection, and its id */
export const optionRef = (kind, id) => `${kind}:${id}`;

/**
 * What a set of options needs bought before it can start: each tool they use that you don't own yet, once however
 * many of them use it (one chest freezer holds the burritos and the pizzas)
 * @param {{ tools?: object[] }[]} options
 */
export const upfrontOf = options => {
	const tools = [...new Map(options.flatMap(option => option?.tools ?? []).filter(tool => !tool.owned).map(tool => [tool.id, tool])).values()];

	return { tools, total: sum(tools.map(tool => Number(tool.price) || 0)) };
};

/**
 * How long a cost up front takes to earn back from a yearly saving, in years, and whether a tool wears out first;
 * never, when nothing is saved
 */
export const paybackOf = (upfront, saving) => {
	if (!(upfront.total > 0)) return null;

	const years = saving > 0 ? upfront.total / saving : Infinity;

	return { years, wearsOut: years !== Infinity && upfront.tools.some(tool => Number(tool.years) > 0 && Number(tool.years) < years) };
};

/** Past this, a payback is no date anyone plans by, and far enough past it no date at all */
export const PAYBACK_HORIZON = 100;

/** The month a payback of so many years lands in, as YYYY-MM, counted from a day; none past the horizon */
export const paidBackBy = (years, from = new Date()) => {
	if (!(years <= PAYBACK_HORIZON)) return null;

	const date = new Date(from.getFullYear(), from.getMonth() + Math.ceil(years * 12), 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** Whether a recipe is animals kept by the week (a flock, a milk cow) rather than a batch made now and then */
export const isRaised = recipe => recipe?.kind === 'raised';

/**
 * A year of animals kept for what they give: their upkeep (the week's feed and bedding from the pantry, and what else
 * a year costs, the vet and minerals) is the same whether their output is used or not, so it's set against the units
 * you use: what's over is sold at what it brings (or wasted, at nothing), and what's short is bought another way
 * @param {{ weekly: number, yearly: number, output: number, sells: number, minutes: number }} raised the week's upkeep,
 *   a year's other costs, units a week, what an extra unit brings, minutes a week of chores
 * @param {number} units used a year
 * @param {number} shortUnit what a unit bought instead costs
 */
export const raisedYear = (raised, units, shortUnit = 0) => {
	const output = raised.output * 52;
	const extra = Math.max(0, output - units);
	const short = Math.max(0, units - output);
	const upkeep = raised.weekly * 52 + raised.yearly;

	return {
		upkeep,
		output,
		extra,
		short,
		sold: extra * raised.sells,
		cost: upkeep - extra * raised.sells + short * shortUnit,
		hours: (raised.minutes * 52) / 60,
	};
};

/**
 * Every need weighed: each way of meeting it (a recipe made, a product bought) at its cost for one unit (a serving, a
 * load, a wipe), ranked cheapest first, and what each would cost a year at the pace you use it, against the way you
 * do now. The pace is what you say, or what the receipts for its products show; the way you do now is the one you
 * name, or the product bought the most
 * @param {object[]} needs `unit`, `perYear` units a year, `current` an option's ref
 * @param {object[]} recipes made options: `need`, and what priceRecipe reads
 * @param {object[]} products bought options: `need`, `price` for `servings` units, `match` receipt item names
 * @param {object[]} pantry
 * @param {object[]} bought receipt items by name (receiptItemTree)
 * @param {object[]} tools equipment an option can need (`tools` on a recipe or product, by id): `price`, `owned`,
 *   `years` it lasts
 */
export const weighNeeds = (needs, recipes, products, pantry, bought = [], tools = []) => {
	const byName = new Map(bought.map(item => [itemKey(item.name), item]));
	const toolsOf = record => (record.tools ?? []).map(id => tools.find(tool => tool.id === id)).filter(Boolean);
	const perYear = yearlyPace(bought);
	const matched = new Set();
	// Animals: a week of upkeep is the batch, their output a week its units; costed against a pace once there is one
	const raisedOption = recipe => {
		const priced = priceRecipe({ ...recipe, makes: 1 }, pantry);
		// Without what they give a week there's nothing to spread their upkeep over
		const unpriced = [...priced.unpriced, ...(Number(recipe.servings) > 0 ? [] : [{ name: 'what they give a week' }])];

		return {
			ref: optionRef('recipe', recipe.id),
			kind: 'raised',
			name: recipe.name,
			record: recipe,
			made: priced,
			unit: unpriced.length ? null : priced.serving,
			partial: priced.unpriced.length && Number(recipe.servings) > 0 ? priced.serving : null,
			minutes: 0,
			unpriced,
			tools: toolsOf(recipe),
			raised: {
				weekly: priced.batch,
				yearly: Number(recipe.yearly) || 0,
				output: priced.servings,
				sells: Number(recipe.sells) || 0,
				minutes: Number(recipe.minutes) || 0,
			},
		};
	};

	const rows = needs.map(need => {
		const made = recipes
			.filter(recipe => recipe.need === need.id)
			.map(recipe => {
				if (isRaised(recipe)) return raisedOption(recipe);

				const priced = priceRecipe(recipe, pantry);

				return {
					ref: optionRef('recipe', recipe.id),
					kind: 'made',
					name: recipe.name,
					record: recipe,
					made: priced,
					// A recipe with lines still unpriced has a cost so far, not a cost: it can't be the cheapest way
					unit: priced.unpriced.length ? null : priced.serving,
					partial: priced.unpriced.length ? priced.serving : null,
					minutes: Number(recipe.minutes) > 0 ? Number(recipe.minutes) / priced.servings : 0,
					unpriced: priced.unpriced,
					tools: toolsOf(recipe),
				};
			});
		const store = products
			.filter(product => product.need === need.id)
			.map(product => {
				const receipts = (product.match ?? []).map(name => byName.get(itemKey(name))).filter(Boolean);

				for (const name of product.match ?? []) matched.add(itemKey(name));

				const price = Number(product.price) > 0 ? Number(product.price) : (receipts.findLast(item => item.lastPrice > 0)?.lastPrice ?? 0);
				const unit = price ? price / (Number(product.servings) > 0 ? Number(product.servings) : 1) : null;
				const spend = sum(receipts.map(perYear));

				return {
					ref: optionRef('product', product.id),
					kind: 'bought',
					name: product.name,
					record: product,
					price,
					fromReceipts: !(Number(product.price) > 0) && price > 0,
					unit,
					minutes: 0,
					unpriced: [],
					tools: toolsOf(product),
					receipts,
					spend,
					units: unit ? spend / unit : 0,
				};
			});
		const fromReceipts = sum(store.map(option => option.units));
		const units = Number(need.perYear) > 0 ? Number(need.perYear) : fromReceipts;
		const current =
			[...made, ...store].find(option => option.ref === need.current) ??
			[...store].filter(option => option.spend > 0).sort((a, b) => b.spend - a.spend)[0] ??
			null;
		// What a unit the animals fall short of costs: the way you do now, or the cheapest the store has
		const shortUnit = option =>
			(current && current.ref !== option.ref && current.unit) || Math.min(...store.filter(each => each.unit !== null).map(each => each.unit), Infinity);
		// At a pace, animals cost their year's upkeep less what the extra brings, spread over the units used
		const options = [...made, ...store].map(option => {
			if (!option.raised || option.unit === null) return option;

			const short = Number.isFinite(shortUnit(option)) ? shortUnit(option) : 0;

			if (!(units > 0)) return { ...option, shortUnit: short };

			const year = raisedYear(option.raised, units, short);

			return { ...option, unit: year.cost / units, shortUnit: short, raisedYear: year };
		});
		const currentNow = options.find(option => option.ref === current?.ref) ?? null;
		const ranked = [...options.filter(option => option.unit !== null).sort((a, b) => a.unit - b.unit), ...options.filter(option => option.unit === null)].map(option => {
			const cost = option.unit === null ? null : option.unit * units;
			const hours = option.raised ? (option.raised.minutes * 52) / 60 : (option.minutes * units) / 60;
			const saving = option.unit === null || !currentNow?.unit ? null : (currentNow.unit - option.unit) * units;
			const upfront = upfrontOf([option]);

			return {
				...option,
				upfront,
				year: { cost, hours, saving, perHour: hours > 0 && saving !== null ? saving / hours : null },
				// Earned back from the saving against the way you do now, at your pace
				payback: units > 0 && saving !== null ? paybackOf(upfront, saving) : null,
			};
		});

		return {
			need,
			options: ranked,
			units,
			paced: units > 0,
			fromReceipts: !(Number(need.perYear) > 0) && units > 0,
			current: ranked.find(option => option.ref === current?.ref) ?? null,
			cheapest: ranked.find(option => option.unit !== null) ?? null,
		};
	});

	return { rows, perYear, matched };
};

/**
 * A regimen costed: each need it covers, met so many units a week by the option it names, with the week's cost, the
 * minutes of making, the batches that takes, and what the same units cost the way you do now
 * @param {{ plan?: { need: string, option: string, count: number }[] }} regimen
 * @param {object[]} weighed weighNeeds' rows
 */
export const weighRegimen = (regimen, weighed) => {
	const byNeed = new Map(weighed.map(row => [row.need.id, row]));
	const lines = (Array.isArray(regimen.plan) ? regimen.plan : [])
		.filter(entry => Number(entry.count) > 0)
		.map(entry => {
			const row = byNeed.get(entry.need);
			const option = row?.options.find(each => each.ref === entry.option);
			const count = Number(entry.count);

			if (!row || !option) return { entry, row, count, missing: true };

			if (option.raised) {
				const year = option.unit === null ? null : raisedYear(option.raised, count * 52, option.shortUnit);

				return {
					entry,
					row,
					option,
					count,
					raisedYear: year,
					week: year ? year.cost / 52 : null,
					minutes: option.raised.minutes,
					batches: 0,
					now: row.current?.unit ? row.current.unit * count : null,
				};
			}

			return {
				entry,
				row,
				option,
				count,
				week: option.unit === null ? null : option.unit * count,
				minutes: option.minutes * count,
				batches: option.made && !option.raised ? count / option.made.servings : 0,
				now: row.current?.unit ? row.current.unit * count : null,
			};
		});
	const counted = lines.filter(line => !line.missing && line.week !== null);
	const week = sum(counted.map(line => line.week));
	const compared = counted.filter(line => line.now !== null);
	const nowYear = sum(compared.map(line => line.now)) * 52;
	const comparedYear = sum(compared.map(line => line.week)) * 52;
	const upfront = upfrontOf(lines.map(line => line.option));

	return {
		regimen,
		lines,
		week,
		year: week * 52,
		hoursMonth: (sum(counted.map(line => line.minutes)) * 52) / 12 / 60,
		// The same units, the way you do now: only where there is a way you do now
		nowYear,
		comparedYear,
		upfront,
		payback: compared.length ? paybackOf(upfront, nowYear - comparedYear) : null,
		gaps: lines.filter(line => line.missing || line.week === null),
	};
};

/** What the receipts show you do now, as a regimen: each paced need at its weekly share, the way you do it */
export const currentRegimen = weighed => ({
	name: 'As you buy now',
	plan: weighed.filter(row => row.paced && row.current).map(row => ({ need: row.need.id, option: row.current.ref, count: row.units / 52 })),
});

/**
 * A recipe from before needs held the store's side: the need it serves and the product it was set against, for a
 * recipe that has no need yet
 */
export const splitLegacyRecipe = recipe => {
	const servings = Number(recipe.storeServings) > 0 ? Number(recipe.storeServings) : 1;
	const priced = Number(recipe.store) > 0 || (recipe.match ?? []).length > 0;

	return {
		need: {
			name: recipe.replaces || recipe.name,
			unit: 'serving',
			kind: recipe.kind || 'Food',
			perYear: Number(recipe.perYear) > 0 ? Number(recipe.perYear) * servings : '',
		},
		product: priced
			? { name: recipe.replaces || `Bought ${recipe.name.toLowerCase()}`, price: Number(recipe.store) > 0 ? Number(recipe.store) : '', servings, match: recipe.match ?? [] }
			: null,
	};
};

/**
 * What's bought often enough to be worth making, and isn't yet: receipt items in the everyday categories, the most a
 * year first
 * @param {object[]} bought receipt items by name
 * @param {Set<string>} matched item names a recipe already claims
 * @param {(item: object) => number} perYear an item's spending a year, from weighNeeds
 */
export const homemadeCandidates = (bought, matched, perYear, { limit = 15 } = {}) =>
	bought
		.filter(item => /^(groceries|home|personal care|kids|health)$/i.test(item.category ?? '') && item.total > 0)
		.filter(item => !matched.has(itemKey(item.name)) && item.count >= 2)
		.map(item => ({ ...item, perYear: perYear(item) }))
		.sort((a, b) => b.perYear - a.perYear)
		.slice(0, limit);

/**
 * Everything to buy for the batches planned: each pantry item's total over the recipes, in its own unit, the packages
 * that takes and their cost, and the lines that couldn't be counted
 * @param {{ recipe: object, batches: number }[]} planned
 * @param {object[]} pantry
 */
export const shoppingList = (planned, pantry) => {
	const needs = new Map();
	const unpriced = [];

	for (const { recipe, batches } of planned) {
		if (!(batches > 0)) continue;

		for (const line of priceRecipe(recipe, pantry).lines) {
			// Water from the tap is nothing to buy
			if (!line.item && line.cost === 0) continue;

			if (line.used === undefined || line.used === null) {
				unpriced.push({ recipe: recipe.name, line: line.raw, problem: line.problem });
				continue;
			}

			const need = needs.get(line.item.id ?? line.item.name) ?? { item: line.item, amount: 0, cost: 0, recipes: new Set() };

			need.amount += line.used * batches;
			need.cost += (line.cost ?? 0) * batches;
			need.recipes.add(recipe.name);
			needs.set(line.item.id ?? line.item.name, need);
		}
	}

	const items = [...needs.values()]
		.map(need => {
			const size = Number(need.item.size) || 0;
			const packages = size ? Math.ceil(need.amount / size - 1e-9) : 0;

			return {
				...need,
				recipes: [...need.recipes],
				unit: unitOf(need.item.unit) ?? 'each',
				packages,
				buy: packages * (Number(need.item.price) || 0),
				left: size ? packages * size - need.amount : 0,
			};
		})
		.sort((a, b) => b.cost - a.cost);

	return { items, used: sum(items.map(each => each.cost)), buy: sum(items.map(each => each.buy)), unpriced };
};

/** An amount the way a recipe writes it: 0.25 → "¼", 1.5 → "1½", 2.33 → "2⅓" */
export const amountLabel = amount => {
	const whole = Math.floor(amount + 1e-9);
	const part = amount - whole;
	const fraction = Object.entries(FRACTIONS).find(([, value]) => Math.abs(value - part) < 0.02);

	if (whole === 0 && amount > 0 && amount < 0.1) return String(Number(amount.toPrecision(1)));
	if (part < 0.02) return String(whole);
	if (fraction) return `${whole || ''}${fraction[0]}`;

	return String(Math.round(amount * 100) / 100);
};
