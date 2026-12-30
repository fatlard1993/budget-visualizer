// Receipts behind a charge: the items of an order (Amazon's, eBay's, a Costco receipt), matched to the card charge for its total, each
// item given a likely category from its name, so a charge that bought groceries and toys can be split by what each
// cost rather than by a guess for the whole store

import { parseSplit, splitText } from './categories';
import { payeeKey } from './payee';

/** Words in an item's name that say what it is (plurals too), first match wins; anything else is shopping */
const KINDS = [
	['Kids', /\b(diaper|wipes|baby|toddler|kids?|toy|lego|hot wheels|crayon|stroller|pacifier|onesie|sippy|nursery)(?:e?s)?\b/i],
	['Pets', /\b(cat|dog|kitten|puppy|litter|kibble|pet|aquarium|reptile|bird ?seed|chicken feed)(?:e?s)?\b/i],
	[
		'Groceries',
		/\b(coffee|tea|snack|cereal|pasta|rice|beans|sauce|spice|seasoning|oil|flour|sugar|candy|chocolate|jerky|nuts|grocery|food|drink|soda|water bottles?)(?:e?s)?\b/i,
	],
	['Health', /\b(vitamin|supplement|medicine|tylenol|ibuprofen|bandage|first aid|thermometer|probiotic|allergy)(?:e?s)?\b/i],
	['Personal Care', /\b(shampoo|soap|toothpaste|toothbrush|razor|deodorant|lotion|sunscreen|makeup)(?:e?s)?\b/i],
	[
		'Home',
		/\b(kitchen|cookware|pan|pot|towel|sheet|pillow|curtain|cleaner|detergent|trash bags?|paper towels?|toilet paper|light bulb|filter|tool|drill|screw|hose|garden|lawn|washer|dryer|furniture|shelf|storage)(?:e?s)?\b/i,
	],
	['Car', /\b(car|truck|tire|wiper|motor oil|automotive)(?:e?s)?\b/i],
];

/** An item's name the same way every time it's printed */
export const itemKey = name => String(name ?? '').trim().toUpperCase().replace(/\s+/g, ' ');

/** Order items with your filing laid over the guesses */
export const withFiledItems = (items, filed = []) => {
	const byName = new Map(filed.filter(each => each.category).map(each => [itemKey(each.name), each.category]));

	return byName.size
		? items.map(item => (byName.has(itemKey(item.item)) ? { ...item, category: byName.get(itemKey(item.item)) } : item))
		: items;
};

/**
 * Every receipt item by name: where it's filed, how often it's been bought and what it came to, the most first, with
 * the first and last time it was bought and what it cost the last time
 * @param {object[]} items every store's order items, already filed
 */
export const receiptItemTree = items => {
	const names = new Map();

	for (const item of items) {
		const key = itemKey(item.item);
		const entry = names.get(key) ?? { name: item.item, category: item.category ?? guessCategory(item.item), count: 0, total: 0, store: item.store ?? '' };

		entry.count += 1;
		entry.total += item.total;

		if (item.date && !(entry.first <= item.date)) entry.first = item.date;

		if (item.date && !(entry.last > item.date)) {
			entry.last = item.date;
			entry.lastPrice = item.total;
		}

		names.set(key, entry);
	}

	return [...names.values()].sort((a, b) => b.total - a.total);
};

/** A likely category from an item's name */
export const guessCategory = name => KINDS.find(([, pattern]) => pattern.test(name ?? ''))?.[0] ?? 'Shopping';

const DAY = 864e5;

const daysAfter = (from, to) => Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / DAY);

/**
 * Charges matched to their order: a split by what its items cost when they span categories, or the one category
 * they share
 * @param {object[]} transactions the ledger
 * @param {{ order: string, date: string, item: string, total: number }[]} items every store's order items
 * @param {{ store?: RegExp }} [options] which charges can carry an order
 */
export const receiptSplits = (transactions, items, { store = /amazon|amzn|ebay|costco/i } = {}) => {
	const orders = new Map();

	for (const item of items) {
		const order = orders.get(item.order) ?? { order: item.order, date: item.date, items: [], total: 0 };

		order.items.push({ ...item, category: item.category ?? guessCategory(item.item) });
		order.total += item.total;
		orders.set(item.order, order);
	}

	const used = new Set();
	const found = [];

	for (const order of [...orders.values()].sort((a, b) => a.date.localeCompare(b.date))) {
		const charge = transactions.find(
			transaction =>
				!used.has(transaction.id) &&
				!transaction.splitOf &&
				!transaction.split &&
				transaction.amount < 0 &&
				store.test(`${transaction.payee} ${transaction.original ?? ''} ${transaction.bank?.payee ?? ''}`) &&
				// An order's items carry a few cents of rounding (tax shared out item by item)
				Math.abs(-transaction.amount - order.total) < 0.1 &&
				daysAfter(order.date, transaction.date) >= 0 &&
				daysAfter(order.date, transaction.date) <= 7,
		);

		if (!charge) continue;

		used.add(charge.id);

		const byCategory = new Map();

		for (const item of order.items) byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.total);

		const split =
			byCategory.size > 1
				? parseSplit([...byCategory].map(([category, total]) => `${category} ${total}`).join(', '))
				: [];

		found.push({
			transaction: charge,
			order: order.order,
			items: order.items,
			category: byCategory.size === 1 ? [...byCategory.keys()][0] : undefined,
			split,
			text: split.length ? splitText(split) : '',
		});
	}

	return found;
};

/**
 * How each store's charges are usually shared, from its receipts (three or more), weighted by what was spent; fuel
 * and other one-kind orders left out
 * @returns {Map<string, { text: string, from: number }>}
 */
const learnedSplits = matched => {
	const stores = new Map();

	for (const found of matched) {
		if (!found.split.length) continue;

		const key = payeeKey(found.transaction.payee ?? '');
		const store = stores.get(key) ?? { totals: new Map(), count: 0 };

		for (const item of found.items) store.totals.set(item.category, (store.totals.get(item.category) ?? 0) + item.total);

		store.count += 1;
		stores.set(key, store);
	}

	return new Map(
		[...stores]
			.filter(([, store]) => store.count >= 3)
			.map(([key, store]) => {
				const parts = parseSplit(
					[...store.totals]
						.filter(([, total]) => total > 0)
						.map(([category, total]) => `${category} ${total}`)
						.join(', '),
				).filter(part => part.share >= 0.02);

				return [key, { text: splitText(parts), from: store.count }];
			}),
	);
};

/**
 * The ledger with its receipts applied: a charge whose order spans categories is split by what each item cost, one
 * whose items are all one kind takes that category, and a charge from the same store without a receipt is shared the
 * way that store's receipts usually are; what you labeled or split yourself stays yours
 * @param {object[]} transactions tidied, before splits are expanded
 * @param {object[]} items every store's order items
 * @param {{ name: string, category?: string }[]} [filed] receipt items you filed under a category
 */
export const withReceipts = (transactions, items, filed = []) => {
	if (!items.length) return transactions;

	const matched = receiptSplits(transactions, withFiledItems(items, filed));
	const byCharge = new Map(matched.map(found => [found.transaction.id, found]));
	const learned = learnedSplits(matched);

	return transactions.map(transaction => {
		const found = byCharge.get(transaction.id);
		const yours = transaction.label && (transaction.split || transaction.category !== transaction.bank?.category);

		if (yours) return transaction;

		// No receipt, but enough of this store's receipts to know how it's usually shared
		if (!found) {
			const usual = transaction.amount < 0 && !/^gas$/i.test(transaction.bankCategory ?? transaction.category ?? '')
				? learned.get(payeeKey(transaction.payee ?? ''))
				: undefined;

			return usual ? { ...transaction, split: usual.text, receipt: { learned: usual.from, items: [] } } : transaction;
		}

		const receipt = { order: found.order, items: found.items.map(item => item.item) };

		if (found.split.length) return { ...transaction, split: found.text, receipt };

		return found.category === 'Shopping' ? { ...transaction, receipt } : { ...transaction, category: found.category, receipt };
	});
};
