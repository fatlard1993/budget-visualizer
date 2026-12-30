import { readdir, stat } from 'fs/promises';
import path from 'path';

import { createStore, openDatabase } from '@vanilla-bean/components/app';

import { splitLegacyRecipe } from '../shared/homemade';

import { bracketed, parseSeasons, parseWhen } from './budget/readBudget';
import { readTransactions } from './transactions/readTransactions';

const text = { type: 'string' };
const number = { type: 'number' };
const named = { name: { type: 'string', required: true } };

/** What each collection of the plan holds; transactions and Amazon items are kept apart, written in bulk by imports */
export const FIELDS = {
	income: { ...named, amount: number, when: text, match: { type: 'stringArray' } },
	lines: {
		...named,
		group: { type: 'string', default: 'Bills' },
		amount: number,
		when: text,
		charge: number,
		chargeEvery: number,
		chargeNote: text,
		autopay: text,
		note: text,
		// Payee words or BECU categories that are this line's spending; empty means the line's own name
		match: { type: 'stringArray' },
		// The percent of this line the rented house uses (its share of the internet, all of its own septic)
		rentalShare: number,
	},
	// `owner` is someone else's money you hold or pay into (a kid's savings), never yours to spend or count; `ends` is
	// the account number's last digits, as a paystub's direct deposit names it
	accounts: {
		...named,
		balance: number,
		rate: number,
		contribution: number,
		match: number,
		asOf: text,
		note: text,
		owner: text,
		ends: text,
	},
	debts: { ...named, balance: number, rate: number, payment: number, escrow: number, asOf: text, note: text },
	rules: { keywords: { type: 'stringArray', required: true }, line: { type: 'string', required: true } },
	// The people money goes back and forth with: how they're related, the household they belong to (so a couple reads
	// as one), the other names they go by on Venmo or Zelle, and the day those names became theirs (someone using
	// another's account after them)
	people: { ...named, relation: text, group: text, match: { type: 'stringArray' }, since: text },
	// Your own word on one transaction, laid over what the bank says: a name, a note, a category, the budget line it
	// counts toward, and whether money to a person was really a purchase
	labels: {
		transaction: { type: 'string', required: true },
		payee: text,
		note: text,
		category: text,
		line: text,
		kind: text,
		// Shared across categories: "Groceries 70, Home 30"
		split: text,
		// "yes" for a one-time project (a fence build, a car): still spending, but not what a month goes on
		once: text,
	},
	// Power use by billing month and meter (a property can have more than one house), from the utility's usage page:
	// kilowatt-hours and the month's average temperature
	power: { month: { type: 'string', required: true }, meter: text, kwh: number, temp: number, note: text },
	// Who lived in a house you rent out, when, and what they owed a month; `people` are the names their payments come under
	tenants: {
		...named,
		people: { type: 'stringArray' },
		house: { type: 'string', default: 'Little house' },
		from: text,
		to: text,
		rent: number,
		note: text,
	},
	// Things that happen in life, behind or ahead: when, what kind, a one-time cost, and a monthly change for a while
	// (more spending, or less when negative) that a plan can count; `every` repeats the cost that many months on, for
	// upkeep that comes back; `likely` is "expected" or "maybe"
	events: {
		...named,
		date: { type: 'string', required: true },
		kind: text,
		cost: number,
		every: number,
		monthly: number,
		months: number,
		likely: { type: 'string', default: 'expected' },
		note: text,
		// The charges it turned out to be, once it happened (their ids, comma between): each is a one-time project, and the
		// plan is done with the event
		done: text,
		// A loan it changes (an adjustable rate resetting, a refinance): the loan's name, its new rate, the years it then
		// runs, and "yes" when the cost (closing costs) is rolled into the balance rather than paid
		loan: text,
		rate: number,
		term: number,
		rolled: text,
		// The debts it pays off by moving them into a new loan named after the event (a home equity loan), comma between;
		// the new loan takes `rate` over `term` years, up to `limit` (the amount approved), the last debt paid in part
		from: text,
		limit: number,
	},
	// Where a bank category goes: under another (`into`), or a new one of your own; the rest fold as shared/categories says
	categories: { ...named, into: text },
	// A place (by its payee key) filed under a category: every charge from it goes there
	// `rename` is the name the place goes by everywhere, so a lender or store that changed names reads as one
	places: { ...named, category: text, payee: text, split: text, rename: text },
	// A receipt item (by its name as the receipt prints it) filed under a category, on every receipt it's on
	receiptItems: { ...named, category: text },
	// Something that draws power, to see what it comes to: its watts, hours a day, how much of that it's really on,
	// the meter it's on, and whether it runs in winter only
	loads: { ...named, meter: text, watts: number, hours: number, duty: number, season: text, note: text, rentalShare: number },
	// Who lives on the farm, kind by kind: how many of each, to share the farm's costs among them
	animals: { ...named, count: number, note: text },
	// A span of months saved to come back to or compare: what to call it, its months, and which kinds of data it shows
	slices: { ...named, from: text, to: text, show: { type: 'stringArray' }, note: text },
	// The budget as it stood before: a band of months and each line's monthly target then, by the line's id
	budgetVersions: { ...named, from: text, to: text, note: text, targets: { type: 'object' } },
	// Something the household uses up, measured in a unit every way of meeting it shares (a serving, a load, a wipe): the
	// units it goes through a year when receipts don't show it, and the option it's met by now when it isn't the product
	// bought most (an option's ref, "recipe:<id>" or "product:<id>")
	needs: { ...named, unit: { type: 'string', default: 'serving' }, kind: text, perYear: number, current: text, note: text },
	// A way of meeting a need from the store: its price for so many of the need's units, and the receipt items it is,
	// which give its price when none is set and how much of it you buy
	products: { ...named, need: text, price: number, servings: number, match: { type: 'stringArray' }, tools: { type: 'stringArray' }, note: text },
	// A way of meeting a need by making it: the packs a batch makes, the need's units in each, the minutes a batch takes,
	// its ingredients as a recipe writes them, and the batches planned. One of `kind` 'raised' is animals kept instead:
	// `servings` their output a week, `minutes` a week of chores, `ingredients` a week's upkeep, `yearly` what else a
	// year costs, `sells` what an extra unit brings
	recipes: {
		...named,
		need: text,
		makes: number,
		servings: number,
		minutes: number,
		ingredients: text,
		steps: text,
		note: text,
		batches: number,
		tools: { type: 'stringArray' },
		kind: text,
		yearly: number,
		sells: number,
	},
	// A way of living with the needs: for each need it covers, the option it's met by and how many units a week
	// (`plan`: [{ need, option, count }])
	regimens: { ...named, plan: { type: 'any' }, note: text },
	// What the recipes are made from, as bought in bulk: a package's size in its unit, its price, and what a cup of it
	// weighs in ounces, for a recipe measuring by the cup what's sold by the pound
	pantry: { ...named, size: number, unit: text, price: number, cup: number, note: text },
	// Equipment a way of meeting a need takes (`tools` on a recipe or product, by id): what it costs, whether you own it
	// already, and the years it lasts; what isn't owned is the cost up front that a way's saving has to earn back
	tools: { ...named, price: number, owned: { type: 'boolean', default: false }, years: number, note: text },
		// Flags on the Review page you looked at and called fine, by the flag's id
	reviewed: { flag: { type: 'string', required: true }, note: text },
};

const COLLECTIONS = [...Object.keys(FIELDS), 'transactions', 'amazon', 'investments', 'venmo', 'paystubs', 'paypal', 'receipts', 'imports'];

/** A file's text; a PDF's as laid out on the page, by poppler's pdftotext, or nothing when that isn't installed */
const readText = async file => {
	if (!/\.pdf$/i.test(file)) return Bun.file(file).text();

	try {
		const run = Bun.spawn(['pdftotext', '-layout', file, '-'], { stdout: 'pipe', stderr: 'ignore' });

		return await new Response(run.stdout).text();
	} catch {
		return '';
	}
};

/**
 * Recipes saved before needs held the store's side carried what they replaced and its price themselves: each such
 * recipe becomes a need, with that product under it, and the recipe moves under the need
 */
export const moveRecipesUnderNeeds = async stores => {
	for (const recipe of stores.recipes.list().filter(each => !each.need)) {
		const { need, product } = splitLegacyRecipe(recipe);
		const made = await stores.needs.create(need);

		if (product) await stores.products.create({ ...product, need: made.id });

		await stores.recipes.update({ id: recipe.id, update: { need: made.id } });
	}
};

export const openBudgetDatabase = async file => {
	const db = await openDatabase({ path: file, defaults: Object.fromEntries(COLLECTIONS.map(name => [name, {}])) });
	const stores = Object.fromEntries(
		Object.entries(FIELDS).map(([collection, fields]) => [collection, createStore({ db, collection, fields })]),
	);

	return { db, stores };
};

const slug = name =>
	name
		.toLowerCase()
		.replace(/\([^)]*\)/g, '')
		.trim()
		.split(/\s+/)[0] || 'other';

const timing = when => (when ? { when, ...parseWhen(when) } : {});

const without = (object, key) => {
	const { [key]: _dropped, ...rest } = object;

	return rest;
};

/** The plan in the database, in the shape the summaries read: income lines, outgoing groups, debts, accounts, rules */
export const budgetFromDatabase = stores => {
	const groups = new Map();

	for (const line of stores.lines.list()) {
		const name = line.group || 'Bills';

		if (!groups.has(name)) groups.set(name, { id: slug(name), name, items: [] });

		const notes = [...(line.when ? bracketed(line.when) : []), ...(line.note ? bracketed(line.note) : [])];
		const parsedWhen = timing(line.when);
		const item = {
			id: line.id,
			name: line.name,
			amount: line.amount ?? 0,
			...without(parsedWhen, 'notes'),
			...(line.charge && {
				charge: { amount: line.charge, every: line.chargeEvery || undefined, label: line.chargeNote || undefined },
			}),
			...(line.autopay && { autopay: line.autopay }),
			...(line.note && { note: line.note }),
		};
		const seasons = parseSeasons([...notes, ...(parsedWhen.notes ?? [])]);

		if (seasons) item.seasons = seasons;

		groups.get(name).items.push(item);
	}

	const clean = record =>
		Object.fromEntries(Object.entries(record).filter(([, value]) => value !== '' && value !== undefined));

	return {
		income: stores.income.list().map(line => ({
			id: line.id,
			name: line.name,
			amount: line.amount ?? 0,
			...without(timing(line.when), 'notes'),
		})),
		groups: [...groups.values()],
		stated: [],
		debts: stores.debts.list().map(clean),
		accounts: stores.accounts.list().map(clean),
		rules: stores.rules.list(),
	};
};

/**
 * Bring in every export in the folder that changed since it was last imported: new transactions are added by their
 * ids, which come from what they are, so an overlapping or repeated download adds nothing twice
 * @returns {Promise<{ added: number, files: string[] }>}
 */
export const importFolder = async (db, folder) => {
	let names;

	try {
		names = (await readdir(folder)).filter(name => /\.(csv|xls|html?|pdf)$/i.test(name));
	} catch {
		return { added: 0, files: [] };
	}

	const changed = [];

	for (const name of names) {
		const { size, mtimeMs } = await stat(path.join(folder, name));
		const signature = `${size}-${Math.round(mtimeMs)}`;

		if (db.data.imports[name]?.signature !== signature) changed.push({ name, signature });
	}

	if (!changed.length) return { added: 0, files: [] };

	const files = await Promise.all(
		changed.map(async ({ name }) => ({ name, text: await readText(path.join(folder, name)) })),
	);
	const { transactions, amazon, investments, venmo, paystubs, paypal, receipts } = readTransactions(files);
	let added = 0;

	for (const transaction of transactions) {
		if (db.data.transactions[transaction.id]) continue;

		db.data.transactions[transaction.id] = transaction;
		added++;
	}

	for (const entry of investments) {
		if (db.data.investments[entry.id]) continue;

		db.data.investments[entry.id] = entry;
		added++;
	}

	db.data.venmo ??= {};

	for (const entry of venmo) {
		if (db.data.venmo[entry.id]) continue;

		db.data.venmo[entry.id] = entry;
		added++;
	}

	db.data.receipts ??= {};

	for (const { key, ...item } of receipts) {
		if (!db.data.receipts[key]) added++;

		db.data.receipts[key] = item;
	}

	db.data.paypal ??= {};

	for (const entry of paypal) {
		if (db.data.paypal[entry.id]) continue;

		db.data.paypal[entry.id] = entry;
		added++;
	}

	db.data.paystubs ??= {};

	for (const paystub of paystubs) {
		if (!db.data.paystubs[paystub.id]) added++;

		db.data.paystubs[paystub.id] = paystub;
	}

	for (const item of amazon) db.data.amazon[`${item.order}|${item.asin}|${item.item}`] = item;

	for (const { name, signature } of changed) db.data.imports[name] = { signature, imported: new Date().toISOString() };

	await db.write();

	return { added, files: changed.map(({ name }) => name) };
};
