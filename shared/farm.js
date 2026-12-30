// The farm and the animals: what they cost by year and by kind (hay, vet, food, fences, the animals themselves), what
// their power comes to, and what's planned for them

import { isTransfer } from './ledger';

const sum = list => list.reduce((total, each) => total + each, 0);

const text = transaction => `${transaction.payee} ${transaction.note ?? ''} ${transaction.original ?? ''}`;

/** Spending on the farm or the animals, whichever category it was filed under */
export const isFarm = transaction =>
	transaction.amount < 0 && !isTransfer(transaction) && /^(farm & fence|pets)$/i.test(transaction.category ?? '');

// The kinds, first match wins: an animal bought before a fence build, hay before farm supplies
export const FARM_KINDS = [
	{ name: 'Animals bought', test: t => t.once && /alpaca|goat|sheep|ewe|nubian|pyrenees|cow|heifer|puppy|kitten|dog\b|cat\b/i.test(text(t)) },
	{ name: 'Truck and equipment', test: t => t.once && /truck|auction|towing|tractor|trailer|lic & reg/i.test(text(t)) },
	{ name: 'Fences and builds', test: t => t.once },
	{ name: 'Hay and feed', test: t => /\bhay\b|feed|grain|alfalfa|🌾/i.test(text(t)) },
	{ name: 'Vet', test: t => /\bvet|veterinar|clinic|animal hosp|avian/i.test(text(t)) },
	{ name: 'Mowers and equipment', test: t => /small engine|tractor|pap[eé]|mower|stihl|husqvarna/i.test(text(t)) },
	{ name: 'Pet food and supplies', test: t => /^pets$/i.test(t.category ?? '') },
	{ name: 'Farm supplies', test: () => true },
];

export const kindOf = transaction => FARM_KINDS.find(kind => kind.test(transaction)).name;

// What the outbuildings and the animals draw, by the names you gave the loads
const ANIMAL_LOAD = /tank|de-?icer|waterer|chicken|barn bay|dome|heat lamp|sulcata|tortoise|reptile|brooder|stock/i;

/**
 * @param {object[]} transactions every transaction, labels applied
 * @param {{ today?: Date, events?: object[], loads?: object[], since?: string }} [options] `loads` from loadEstimate's
 *   rows; `since` the first year to chart
 */
export const farmReview = (transactions, { today = new Date(), events = [], loads = [], since = '' } = {}) => {
	const farm = transactions.filter(isFarm);
	const month = date => date.slice(0, 7);
	const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
	const yearAgo = `${today.getFullYear() - 1}-${String(today.getMonth() + 1).padStart(2, '0')}`;
	const twoYearsAgo = `${today.getFullYear() - 2}-${String(today.getMonth() + 1).padStart(2, '0')}`;
	const lastYear = farm.filter(t => month(t.date) >= yearAgo && month(t.date) < thisMonth);
	const yearBefore = farm.filter(t => month(t.date) >= twoYearsAgo && month(t.date) < yearAgo);
	const spent = list => -sum(list.map(t => t.amount));
	const years = [...new Set(farm.map(t => t.date.slice(0, 4)))].filter(year => year >= since).sort();
	const kindsOf = list =>
		FARM_KINDS.map(kind => {
			const mine = list.filter(t => kindOf(t) === kind.name);

			return { name: kind.name, amount: spent(mine), count: mine.length, ids: mine.map(t => t.id) };
		}).filter(kind => kind.amount > 0);
	const animalLoads = loads.filter(load => ANIMAL_LOAD.test(load.name));

	return {
		lastYear: {
			total: spent(lastYear),
			everyday: spent(lastYear.filter(t => !t.once)),
			once: spent(lastYear.filter(t => t.once)),
			before: spent(yearBefore),
			ids: lastYear.map(t => t.id),
			kinds: kindsOf(lastYear),
		},
		years: years.map(year => {
			const mine = farm.filter(t => t.date.startsWith(year));

			return {
				year,
				total: spent(mine),
				everyday: spent(mine.filter(t => !t.once)),
				once: spent(mine.filter(t => t.once)),
				ids: mine.map(t => t.id),
			};
		}),
		animals: events.filter(event => /^(pet|farm)$/i.test(event.kind ?? '')).sort((a, b) => a.date.localeCompare(b.date)),
		power: {
			loads: animalLoads,
			winterMonth: sum(animalLoads.map(load => load.winterCost ?? 0)),
			summerMonth: sum(animalLoads.map(load => load.summerCost ?? 0)),
		},
	};
};

/**
 * How much of each kind of cost one animal of a kind takes, against the others: a share, not dollars. Grazers split the
 * hay by size; dogs (a giant breed counts double) and cats split the pet food, indoor cats taking the litter too;
 * everyone but the chickens shares the vet; livestock and chickens share the farm supplies
 */
const PROFILES = [
	// Whole words, so a sulcata isn't a cat
	{ test: /tortoise|sulcata|reptile/i, group: 'Tortoises', food: 0.15, vet: 0.2 },
	{ test: /giant|pyrenees|great/i, group: 'Dogs', food: 2.2, vet: 1.2 },
	{ test: /\bdogs?\b/i, group: 'Dogs', food: 1.1, vet: 1 },
	{ test: /\bindoor\b.*\bcats?\b/i, group: 'Cats', food: 0.6, vet: 0.8 },
	{ test: /\bcats?\b/i, group: 'Cats', food: 0.4, vet: 0.5 },
	{ test: /chicken|hen|duck/i, group: 'Chickens', supplies: 0.15 },
	{ test: /cow|cattle|highland/i, group: 'Cows', hay: 4.5, vet: 1.5, supplies: 2 },
	{ test: /alpaca|llama/i, group: 'Alpacas', hay: 1, vet: 0.6, supplies: 1 },
	{ test: /nigerian|dwarf|pygmy/i, group: 'Goats', hay: 0.45, vet: 0.4, supplies: 0.6 },
	{ test: /goat|nubian/i, group: 'Goats', hay: 0.8, vet: 0.5, supplies: 0.8 },
	{ test: /sheep|ewe|soay/i, group: 'Sheep', hay: 0.55, vet: 0.4, supplies: 0.7 },
];

// Which cost kind feeds which share, and which loads warm whom
const SHARED = { 'Hay and feed': 'hay', 'Pet food and supplies': 'food', Vet: 'vet', 'Farm supplies': 'supplies' };
const LOAD_GOES_TO = [
	{ test: /chicken/i, groups: ['Chickens'] },
	{ test: /sulcata|tortoise/i, groups: ['Tortoises'] },
	{ test: /tank|dome|barn|stock/i, groups: ['Alpacas', 'Goats', 'Sheep', 'Cows'] },
];

export const profileOf = name => PROFILES.find(profile => profile.test.test(name));

/**
 * The farm's everyday costs over the last year shared among the animals by what each kind eats and needs, with their
 * winter power: a monthly cost for each group and each head
 * @param {{ name: string, amount: number }[]} kinds from farmReview's lastYear.kinds
 * @param {{ name: string, count: number }[]} roster
 * @param {{ name: string, winterCost?: number }[]} [loads] the animals' power, from farmReview's power.loads
 */
export const animalCosts = (kinds, roster, loads = []) => {
	const herd = roster.filter(entry => Number(entry.count) > 0).map(entry => ({ ...entry, count: Number(entry.count), profile: profileOf(entry.name) })).filter(entry => entry.profile);
	const groups = new Map();

	for (const entry of herd) {
		const group = groups.get(entry.profile.group) ?? { name: entry.profile.group, count: 0, members: [], parts: {} };

		group.count += entry.count;
		group.members.push(`${entry.count} ${entry.name.toLowerCase()}`);
		groups.set(entry.profile.group, group);
	}

	const add = (group, part, amount) => {
		const target = groups.get(group);

		if (target && amount) target.parts[part] = (target.parts[part] ?? 0) + amount;
	};

	for (const kind of kinds) {
		const share = SHARED[kind.name];

		if (!share) continue;

		const weights = herd.map(entry => (entry.profile[share] ?? 0) * entry.count);
		const total = sum(weights);

		herd.forEach((entry, index) => total && add(entry.profile.group, kind.name, (kind.amount / 12) * (weights[index] / total)));
	}

	// Power is a winter month's cost; over the year, about five of twelve months
	for (const load of loads) {
		const goes = LOAD_GOES_TO.find(rule => rule.test.test(load.name))?.groups.filter(group => groups.has(group)) ?? [];
		const heads = sum(goes.map(group => groups.get(group).count));

		for (const group of goes) add(group, 'Power', ((load.winterCost ?? 0) * 5) / 12 * (groups.get(group).count / heads));
	}

	return [...groups.values()]
		.map(group => {
			const monthly = sum(Object.values(group.parts));

			return { ...group, monthly, perHead: group.count ? monthly / group.count : 0 };
		})
		.sort((a, b) => b.monthly - a.monthly);
};

const monthsInYear = (event, year) => {
	const start = event.date.slice(0, 7);
	const end = event.months ? (() => {
		const [y, m] = start.split('-').map(Number);
		const date = new Date(y, m - 1 + Number(event.months) - 1, 1);

		return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
	})() : '9999-12';
	const from = start > `${year}-01` ? start : `${year}-01`;
	const to = end < `${year}-12` ? end : `${year}-12`;

	if (from > to) return 0;

	const [fy, fm] = from.split('-').map(Number);
	const [ty, tm] = to.split('-').map(Number);

	return (ty - fy) * 12 + tm - fm + 1;
};

/**
 * The farm year by year ahead: what it costs (today's everyday pace, plus what planned animals add) against what it
 * gives back (milk and goods no longer bought, kids sold, craft and stand sales), the sure plans apart from the maybes,
 * and farm sales already recorded
 * @param {object[]} events the farm's events
 * @param {number} everydayMonthly what the farm costs a month now, one-time builds aside
 * @param {object[]} transactions every transaction, labels applied
 * @param {{ today?: Date, years?: number }} [options]
 */
export const farmOutlook = (events, everydayMonthly, transactions = [], { today = new Date(), years = 4 } = {}) => {
	const first = today.getFullYear() + 1;
	const farmEvents = events.filter(event => /^(pet|farm)$/i.test(event.kind ?? '') && event.date.slice(0, 4) >= String(today.getFullYear()));
	const sales = transactions.filter(transaction => transaction.amount > 0 && /^farm sales$/i.test(transaction.category ?? ''));

	return {
		sold: sum(sales.map(transaction => transaction.amount)),
		soldIds: sales.map(transaction => transaction.id),
		years: Array.from({ length: years }, (_, index) => {
			const year = first + index;
			const tally = likely => {
				let costs = 0;
				let back = 0;

				for (const event of farmEvents.filter(each => (each.likely === 'maybe') === (likely === 'maybe'))) {
					const months = monthsInYear(event, year);
					const monthly = Number(event.monthly) || 0;
					const once = event.date.startsWith(String(year)) ? Number(event.cost) || 0 : 0;

					if (monthly > 0) costs += monthly * months;
					else back -= monthly * months;

					if (once > 0) costs += once;
					else back -= once;
				}

				return { costs, back };
			};
			const sure = tally('expected');
			const maybe = tally('maybe');

			return { year: String(year), costs: everydayMonthly * 12 + sure.costs, back: sure.back, maybeCosts: maybe.costs, maybeBack: maybe.back };
		}),
	};
};
