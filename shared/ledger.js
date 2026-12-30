// Searching, filtering, sorting and grouping the ledger: plain functions over the transaction list, shared by the
// Transactions page and its tests

const pad = number => String(number).padStart(2, '0');

const isoDay = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Money paid to people through an app, or taken out as cash: banks file it as a transfer, but it's spending */
export const isPeerOrCash = transaction =>
	transaction.kind !== 'purchase' &&
	transaction.kind !== 'place' &&
	transaction.kind !== 'transfer' &&
	(Boolean(transaction.peer) ||
		/\b(venmo|zelle|cash app|paypal instant|atm withdrawal)\b/i.test(
			`${transaction.payee} ${transaction.original ?? ''}`,
		));

/**
 * Money moved between your own accounts, and card payments: counting them would count the same dollars twice. Venmo,
 * Zelle and cash leave your accounts for good, so they aren't
 */
export const isTransfer = transaction =>
	transaction.household === true ||
	// Marked as money only passing through (cashed for someone and handed back), whatever app it went through
	transaction.kind === 'transfer' ||
	(!isPeerOrCash(transaction) &&
		// Marked as a thing bought (hay from a farmer over Venmo), it's spending whatever group the bank gave it
		transaction.kind !== 'purchase' &&
		(transaction.parentCategory === 'Transfer' ||
			/^(transfer|credit card payment)$/i.test(transaction.category ?? '')));

const DAY = 864e5;

/**
 * Zelle or Venmo from one of the household's accounts that lands in another (yours to your wife's, say) is money
 * moving within the house, not spent: each payment out is paired with a payment in on another account within three
 * days, for the same amount or up to 2% less (Venmo's instant transfer keeps a fee). Only pairs whose both sides were
 * imported are found, so before her history begins, money sent to her still counts as spent
 * @returns {Set<string>} the ids of both sides of every pair
 */
export const householdTransfers = transactions => {
	// What a Venmo statement already explains (the Venmo balance's own entries, and bank lines it named) is settled
	const peers = transactions.filter(
		transaction => isPeerOrCash(transaction) && transaction.account !== 'Venmo' && !transaction.venmo,
	);
	const incoming = peers.filter(transaction => transaction.amount > 0);
	const paired = new Set();

	for (const sent of peers.filter(transaction => transaction.amount < 0)) {
		const when = new Date(`${sent.date}T00:00`).getTime();
		const landed = incoming.find(
			received =>
				!paired.has(received.id) &&
				received.account !== sent.account &&
				received.amount <= -sent.amount + 0.005 &&
				received.amount >= -sent.amount * 0.98 - 0.005 &&
				Math.abs(new Date(`${received.date}T00:00`).getTime() - when) <= 3 * DAY,
		);

		if (landed) {
			paired.add(sent.id);
			paired.add(landed.id);
		}
	}

	return paired;
};

/** The names on the other side of Zelle between the household's accounts ("Zelle Kim Doe" names Kim Doe) */
export const householdNames = (transactions, paired) => [
	...new Set(
		transactions
			.filter(transaction => paired.has(transaction.id))
			.map(transaction => (transaction.original ?? '').match(/zelle\s+([a-z]+(?:\s+[a-z]+)+?)\s*(?:\(|$)/i)?.[1])
			.filter(Boolean),
	),
];

export const RANGES = {
	month: 'This month',
	'30d': 'Last 30 days',
	'3m': 'Last 3 months',
	'12m': 'Last 12 months',
	year: 'This year',
	lastYear: 'Last year',
	all: 'All time',
};

/** A named range as the first and last day it covers; all time is open on both ends */
export const rangeFor = (name, today = new Date()) => {
	const year = today.getFullYear();
	const month = today.getMonth();
	const back = days => isoDay(new Date(year, month, today.getDate() - days));
	const to = isoDay(today);

	return (
		{
			month: { from: isoDay(new Date(year, month, 1)), to },
			'30d': { from: back(29), to },
			'3m': { from: isoDay(new Date(year, month - 2, 1)), to },
			'12m': { from: isoDay(new Date(year, month - 11, 1)), to },
			year: { from: `${year}-01-01`, to },
			lastYear: { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
		}[name] ?? {}
	);
};

/** What a search finds: words in the payee, original description, category or account, or an exact dollar amount */
const searcher = search => {
	const query = search?.trim().toLowerCase();

	if (!query) return () => true;

	const amount = Number(query.replace(/[$,]/g, ''));
	const words = query.split(/\s+/);

	return transaction => {
		if (!Number.isNaN(amount) && /^\$?[\d,.]+$/.test(query) && Math.abs(Math.abs(transaction.amount) - amount) < 0.005)
			return true;

		const haystack = [
			transaction.payee,
			transaction.original,
			transaction.category,
			transaction.parentCategory,
			transaction.account,
			transaction.note,
			...(transaction.receipt?.items ?? []),
		]
			.filter(Boolean)
			.join(' ')
			.toLowerCase();

		return words.every(word => haystack.includes(word));
	};
};

/**
 * @param {object[]} transactions
 * @param {object} filters
 * @param {string} [filters.search]
 * @param {string} [filters.account]
 * @param {string} [filters.category] `parent:Food & Dining` for a whole group, or a category's own name
 * @param {'out'|'in'|'all'} [filters.direction]
 * @param {string} [filters.from] first day, inclusive
 * @param {string} [filters.to] last day, inclusive
 * @param {boolean} [filters.transfers] keep transfers between your own accounts
 */
export const filterTransactions = (
	transactions,
	{ search, account, category, direction = 'all', from, to, transfers = false } = {},
) => {
	const matches = searcher(search);
	const parent = category?.startsWith('parent:') && category.slice(7);

	return transactions.filter(
		transaction =>
			(transfers || !isTransfer(transaction)) &&
			(direction === 'all' || (direction === 'out' ? transaction.amount < 0 : transaction.amount > 0)) &&
			(!from || transaction.date >= from) &&
			(!to || transaction.date <= to) &&
			(!account || transaction.account === account) &&
			(!category || (parent ? transaction.parentCategory === parent : transaction.category === category)) &&
			matches(transaction),
	);
};

/** How much a transaction counts for: money out counts up when looking at money out, and the same for money in */
export const valueOf = (transaction, direction) => (direction === 'out' ? -transaction.amount : transaction.amount);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const monthsBetween = (first, last) => {
	const months = [];
	let [year, month] = first.split('-').map(Number);
	const [lastYear, lastMonth] = last.split('-').map(Number);

	while (year < lastYear || (year === lastYear && month <= lastMonth)) {
		months.push(`${year}-${pad(month)}`);
		month++;

		if (month > 12) {
			month = 1;
			year++;
		}
	}

	return months;
};

export const PERSPECTIVES = {
	month: 'Months',
	year: 'Years',
	parent: 'Groups',
	category: 'Categories',
	payee: 'Payees',
	account: 'Accounts',
	weekday: 'Weekdays',
};

const keyOf = {
	month: transaction => transaction.date.slice(0, 7),
	year: transaction => transaction.date.slice(0, 4),
	parent: transaction => transaction.parentCategory || transaction.category || 'Uncategorized',
	category: transaction => transaction.category || 'Uncategorized',
	payee: transaction => transaction.payee,
	account: transaction => transaction.account,
	weekday: transaction => WEEKDAYS[new Date(`${transaction.date}T00:00`).getDay()],
};

/**
 * The transactions added up from one angle. Time comes back in order with empty months and years filled in; weekdays
 * in week order; everything else largest first, with `limit` keeping the biggest and folding the rest into one row
 * @returns {{ key: string, total: number, count: number, other?: boolean }[]}
 */
export const groupTransactions = (transactions, perspective, { direction = 'out', limit } = {}) => {
	const key = keyOf[perspective];
	const groups = new Map();

	for (const transaction of transactions) {
		const name = key(transaction);
		const group = groups.get(name) ?? { key: name, total: 0, count: 0 };

		group.total += valueOf(transaction, direction);
		group.count++;
		groups.set(name, group);
	}

	if (perspective === 'month' || perspective === 'year') {
		const keys = [...groups.keys()].sort();

		if (!keys.length) return [];

		const span =
			perspective === 'month'
				? monthsBetween(keys[0], keys.at(-1))
				: Array.from({ length: Number(keys.at(-1)) - Number(keys[0]) + 1 }, (_, index) =>
						String(Number(keys[0]) + index),
					);

		return span.map(name => groups.get(name) ?? { key: name, total: 0, count: 0 });
	}

	if (perspective === 'weekday') return WEEKDAYS.filter(day => groups.has(day)).map(day => groups.get(day));

	const ranked = [...groups.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));

	if (!limit || ranked.length <= limit) return ranked;

	const rest = ranked.slice(limit);

	return [
		...ranked.slice(0, limit),
		{
			key: `${rest.length} more`,
			total: rest.reduce((total, group) => total + group.total, 0),
			count: rest.reduce((total, group) => total + group.count, 0),
			other: true,
		},
	];
};

const compare = {
	date: (a, b) => a.date.localeCompare(b.date),
	amount: (a, b) => a.amount - b.amount,
	payee: (a, b) => a.payee.localeCompare(b.payee),
	category: (a, b) => (a.category ?? '').localeCompare(b.category ?? ''),
	account: (a, b) => a.account.localeCompare(b.account),
};

/** Sorted by one column, ties broken newest first */
export const sortTransactions = (transactions, property = 'date', direction = 'desc') => {
	const by = compare[property] ?? compare.date;
	const sign = direction === 'asc' ? 1 : -1;

	return [...transactions].sort((a, b) => sign * by(a, b) || b.date.localeCompare(a.date));
};

/** Totals for a filtered set: how much, how many, and the monthly average across the months it spans */
export const totalsOf = (transactions, direction) => {
	const total = transactions.reduce((sum, transaction) => sum + valueOf(transaction, direction), 0);
	const dates = transactions.map(transaction => transaction.date).sort();
	const months = dates.length ? monthsBetween(dates[0].slice(0, 7), dates.at(-1).slice(0, 7)).length : 0;

	return { total, count: transactions.length, months, perMonth: months ? total / months : 0 };
};
