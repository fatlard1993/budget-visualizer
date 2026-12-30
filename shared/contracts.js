// Recurring contracts, both ways: what keeps charging (the mortgage, bills, subscriptions) and what keeps paying you
// (rent, paychecks, benefits). Each with its rhythm, what it usually is, what it has come to, and what broke the
// rhythm: a missed period, a charge out of line, a price change, money coming back

import { counterpartyOf } from './counterparties';
import { isTransfer } from './ledger';
import { payeeKey } from './payee';

const DAY = 864e5;

const CADENCES = [
	{ name: 'weekly', days: 7, min: 5, max: 9 },
	{ name: 'twice a month', days: 15.2, min: 12, max: 18 },
	{ name: 'monthly', days: 30.4, min: 25, max: 36 },
	{ name: 'every 3 months', days: 91, min: 80, max: 100 },
	{ name: 'every 6 months', days: 182, min: 160, max: 200 },
	{ name: 'yearly', days: 365, min: 335, max: 395 },
];

/**
 * The kinds of contract, in the order they read: what comes in, then what goes out. Each knows itself by the bank's
 * category, or failing that by words in the payee's name
 */
export const CONTRACT_GROUPS = [
	{ name: 'Paychecks', direction: 'in', category: /paycheck|salary|payroll/i, payee: /payroll|direct dep/i },
	{ name: 'Benefits', direction: 'in', category: /^income$/i, payee: /security|ssi|ssa|benefit|pension|treas/i },
	{ name: 'Rent', direction: 'in', category: /rent|venmo received/i, payee: /rent/i },
	{ name: 'Taxes and refunds', direction: 'in', category: /tax|refund|rebate/i, payee: /tax|refund|irs/i },
	{ name: 'Other coming in', direction: 'in' },
	{ name: 'Home', direction: 'out', category: /mortgage|home insurance|hoa/i, payee: /mortgage|escrow|hoa/i },
	{
		name: 'Utilities',
		direction: 'out',
		category: /power|utilit|internet|mobile phone|water|garbage|gas & electric/i,
		payee: /power|electric|starlink|wireless|verizon|t-mobile|internet|garbage|sanitation/i,
	},
	{ name: 'Insurance', direction: 'out', category: /insurance/i, payee: /insurance|aaa/i },
	{
		name: 'Loans and credit',
		direction: 'out',
		category: /loan|finance|interest/i,
		payee: /credit ser|loan|financ|lending/i,
	},
	{
		name: 'Subscriptions',
		direction: 'out',
		category: /streaming|television|^ai$|software|books|music|magazines/i,
		payee:
			/netflix|youtube|disney|peacock|hulu|spotify|\bprime\b|audible|openai|anthropic|chatgpt|elevenlabs|openart|dropbox|apple\.com|patreon|flo/i,
	},
	{ name: 'Other going out', direction: 'out' },
];

const groupOf = (direction, name, transactions) => {
	const counts = new Map();

	for (const transaction of transactions)
		counts.set(
			transaction.bankCategory ?? transaction.category ?? '',
			(counts.get(transaction.bankCategory ?? transaction.category ?? '') ?? 0) + 1,
		);

	const category = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
	const kinds = CONTRACT_GROUPS.filter(group => group.direction === direction);

	return (
		kinds.find(group => group.payee?.test(name)) ??
		kinds.find(group => group.category?.test(category)) ??
		kinds.at(-1)
	).name;
};

const pad = number => String(number).padStart(2, '0');

const median = values => {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);

	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00`) - new Date(`${a}T00:00`)) / DAY);

const addDays = (iso, days) => {
	const date = new Date(`${iso}T00:00`);

	date.setDate(date.getDate() + Math.round(days));

	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const monthsFrom = (first, last) => {
	const months = [];
	let [year, month] = first.split('-').map(Number);

	while (`${year}-${pad(month)}` <= last) {
		months.push(`${year}-${pad(month)}`);
		month += 1;

		if (month > 12) [year, month] = [year + 1, 1];
	}

	return months;
};

/** Who is on the other side: a person by name (rent over Venmo), or a payee with its reference numbers stripped */
const keyOf = (transaction, people) => {
	const who = counterpartyOf(transaction, people);

	if (who.person && !who.unnamed) return { key: who.key, name: who.name };

	const key = payeeKey(transaction.payee);

	return key ? { key: `payee:${key}`, name: transaction.payee } : null;
};

/**
 * Price changes: a new amount that holds for at least two charges in a row, against the level before it
 * @param {object[]} charges oldest first
 */
const priceSteps = (charges, size) => {
	const steps = [];
	// Where it started: the first few, so one odd first charge (a phone bought with the plan) isn't a price
	let level = median(charges.slice(0, 3).map(size));

	for (let index = 1; index < charges.length - 1; index++) {
		const [now, next] = [size(charges[index]), size(charges[index + 1])];
		const moved = Math.abs(now - level) > Math.max(1, level * 0.03);
		const holds = Math.abs(next - now) <= Math.max(0.5, now * 0.03);

		if (moved && holds) {
			steps.push({ date: charges[index].date, from: level, to: now });
			level = now;
		}
	}

	return steps;
};

// Stores that bill each add-on, channel or rental as its own charge
const STOREFRONT = /roku channel|prime video channels|google \*yt|apple\.com\/bill|google play/i;

/** What a place charged each month, as one payment on the month's first day */
const monthlyTotals = list => {
	const months = new Map();

	for (const transaction of list) months.set(transaction.date.slice(0, 7), (months.get(transaction.date.slice(0, 7)) ?? 0) + transaction.amount);

	return [...months].map(([month, amount]) => ({ date: `${month}-01`, amount, payee: list[0].payee }));
};

/**
 * One rhythm in one direction with one counterparty, or null when there is none
 * @param {object[]} transactions all one sign
 */
const contractFrom = (transactions, { today, direction, swings = false }) => {
	const size = entry => Math.abs(entry.amount);
	// What lands on one day is one payment: a paycheck split across accounts, a bill paid in two parts
	const byDay = new Map();

	for (const transaction of transactions)
		byDay.set(transaction.date, (byDay.get(transaction.date) ?? 0) + Math.abs(transaction.amount));

	const everyDay = [...byDay].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
	// Test deposits and stray cents aren't payments
	const usual = median(everyDay.map(size));
	const list = everyDay.filter(entry => size(entry) >= usual * 0.1);
	const days = list.map(entry => entry.date);
	// Two years back is the window that matters for what went wrong; older history only sets the rhythm's start
	const since = addDays(today, -730);

	if (days.length < 2) return null;

	// The rhythm is today's: read it from the last two years
	const recentDays = days.filter(day => daysBetween(day, today) <= 730);
	const reading = recentDays.length >= 3 ? recentDays : days;
	const gaps = reading.slice(1).map((day, index) => daysBetween(reading[index], day));
	const gap = median(gaps);
	const cadence = CADENCES.find(({ min, max }) => gap >= min && gap <= max);

	// A subscription just started has only two charges: the same price a month apart, the last one recent
	const justStarted =
		cadence?.name === 'monthly' &&
		reading.length === 2 &&
		Math.abs(size(list[0]) - size(list[1])) <= size(list[1]) * 0.01 &&
		daysBetween(reading[1], today) <= 40;

	if (!cadence || (cadence.days < 300 && reading.length < 3 && !justStarted)) return null;

	const steady = gaps.filter(each => each >= cadence.min * 0.8 && each <= cadence.max * 1.25).length / gaps.length;
	const amounts = list.map(size);
	const sorted = [...amounts].sort((a, b) => a - b);
	const atShare = share => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
	// How much it swings, a one-off bonus or a first prorated bill aside
	const spread = median(amounts) ? (atShare(0.8) - atShare(0.2)) / median(amounts) : 0;

	if (steady < 0.6) return null;

	// Frequent places whose amounts swing (the grocery store, the gas station) are habits, not contracts
	if (!swings && cadence.days < 25 && spread > 0.6) return null;

	// A few visits that happen to line up a year apart aren't a contract: so few need the same price
	if (!swings && reading.length < 4 && spread > 0.15) return null;

	const last = days.at(-1);
	const typical = median(list.slice(-6).map(size));

	// A few dollars of interest isn't a contract
	if (typical < 5) return null;
	const active = daysBetween(last, today) <= cadence.days * 1.5 + 21;
	const yearAgo = addDays(today, -365);

	// Missed periods: for a monthly (or more often) contract, a month with nothing in it; otherwise a gap far past due
	const missed =
		cadence.days <= 31
			? monthsFrom((days[0] > since ? days[0] : since).slice(0, 7), (active ? today : last).slice(0, 7))
					.slice(0, active ? -1 : undefined)
					.filter(month => !days.some(day => day.startsWith(month)))
			: days
					.slice(1)
					.map((day, index) => [days[index], day])
					.filter(([before, after]) => after >= since && daysBetween(before, after) > cadence.days * 1.6)
					.map(([before]) => addDays(before, cadence.days).slice(0, 7));

	// Out of line: off from the charges just before it, and not the start of a lasting price change
	const steps = priceSteps(list, size).filter(step => step.date >= since);
	const odd = list.filter((transaction, index) => {
		if (transaction.date < since) return false;

		const before = list.slice(Math.max(0, index - 4), index).map(size);

		if (before.length < 2 || steps.some(step => step.date === transaction.date)) return false;

		const usual = median(before);

		return Math.abs(size(transaction) - usual) > Math.max(5, usual * 0.2);
	});
	// Charged twice: the same amount twice on one day, out of a contract that charges once
	const doubled = days.filter(
		day =>
			day >= since &&
			direction === 'out' &&
			transactions.some(
				(one, index) =>
					one.date === day &&
					transactions.some(
						(other, at) => at > index && other.date === day && Math.abs(other.amount - one.amount) < 0.005,
					),
			),
	);

	return {
		direction,
		cadence: cadence.name,
		typical,
		monthly: typical * (30.4 / cadence.days),
		varies: spread > 0.15,
		first: days[0],
		last,
		next: addDays(last, cadence.days),
		active,
		count: list.length,
		total: amounts.reduce((sum, amount) => sum + amount, 0),
		lastYear: list
			.filter(transaction => transaction.date > yearAgo)
			.reduce((sum, transaction) => sum + size(transaction), 0),
		missed,
		odd,
		doubled,
		steps,
		payments: list,
		transactions,
	};
};

/**
 * Every recurring contract in the ledger, both directions, with what came back the other way (refunds on a bill,
 * money returned on a rent)
 * @param {object[]} transactions any order
 * @param {{ people?: object[], today?: string }} [options]
 */
export const findContracts = (transactions, { people = [], today = new Date().toISOString().slice(0, 10) } = {}) => {
	const groups = new Map();

	for (const transaction of transactions) {
		if (isTransfer(transaction) || transaction.date > today) continue;

		const who = keyOf(transaction, people);

		if (!who) continue;

		const group = groups.get(who.key) ?? { ...who, out: [], in: [], names: new Map() };

		group[transaction.amount < 0 ? 'out' : 'in'].push(transaction);
		group.names.set(transaction.payee, (group.names.get(transaction.payee) ?? 0) + 1);
		groups.set(who.key, group);
	}

	const contracts = [];

	for (const group of groups.values()) {
		const byDate = list => [...list].sort((a, b) => a.date.localeCompare(b.date));
		const name = group.key.startsWith('person:') ? group.name : [...group.names].sort((a, b) => b[1] - a[1])[0][0];

		for (const direction of ['out', 'in']) {
			const list = byDate(group[direction]);
			const back = byDate(group[direction === 'out' ? 'in' : 'out']);
			const add = contract =>
				contracts.push({
					key: `${group.key}:${direction}`,
					counterparty: group.key,
					name,
					group: groupOf(direction, name, contract.transactions),
					...contract,
					returned: back,
					returnedTotal: back.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
				});
			const contract = contractFrom(list, { today, direction });

			if (contract) {
				add(contract);
				continue;
			}

			if (direction !== 'out') continue;

			// A storefront that bills each add-on and rental apart (Roku, a channel store) charges every month, in
			// amounts that swing: read it a month at a time
			if (list.some(transaction => STOREFRONT.test(`${transaction.payee} ${transaction.original ?? ''}`))) {
				const months = monthlyTotals(list);
				const found = contractFrom(months, { today, direction, swings: true });

				// Dated by its real charges, not the month's first day it was totaled on
				const last = list.at(-1).date;

				if (found) add({ ...found, transactions: list, varies: true, last, next: addDays(last, 30) });
			}
		}
	}

	return contracts.sort((a, b) => Number(b.active) - Number(a.active) || b.monthly - a.monthly);
};

// What a subscription bought once a year looks like: its category, or words in its name
const SUBSCRIPTION_CATEGORY = /subscription|streaming|software|membership|dues|apps?\b|books|music|games/i;
const SUBSCRIPTION_WORDS =
	/premium|\bplus\b|\bpro\b|membership|member|annual|yearly|subscri|renewal|license|\bapp\b|elevenlabs|claude|anthropic|openai|chatgpt|midjourney|google \*|apple\.com|itunes|play store|audible|dropbox|nintendo|playstation|xbox|steam|adobe|microsoft|office|norton|mcafee|patreon|domain|squarespace|godaddy|namecheap|aaa\b|prime|turbotax|openart|canva|grammarly|1password|lastpass|vpn/i;

/**
 * Charges that look like a yearly subscription bought once in the last year, too few to show a rhythm: each with when
 * it should renew. Places charged more than once in two years are left out (a rhythm or a habit), and so are places
 * already found as contracts
 * @param {object[]} transactions any order
 * @param {object[]} contracts from findContracts
 * @param {{ today?: string }} [options]
 */
export const maybeYearly = (transactions, contracts, { today = new Date().toISOString().slice(0, 10) } = {}) => {
	const known = new Set(contracts.filter(contract => contract.direction === 'out').map(contract => contract.key.split(':')[1]));
	const recent = transactions.filter(
		transaction => transaction.amount < 0 && !isTransfer(transaction) && daysBetween(transaction.date, today) <= 730,
	);
	const byPlace = new Map();

	for (const transaction of recent) {
		const key = payeeKey(transaction.payee);

		if (key) byPlace.set(key, [...(byPlace.get(key) ?? []), transaction]);
	}

	return [...byPlace]
		.filter(([key, list]) => list.length === 1 && !known.has(key))
		.map(([key, [transaction]]) => ({ key: `yearly:${key}`, transaction }))
		.filter(
			({ transaction }) =>
				-transaction.amount >= 10 &&
				!transaction.once &&
				daysBetween(transaction.date, today) <= 380 &&
				(SUBSCRIPTION_CATEGORY.test(`${transaction.category ?? ''} ${transaction.bankCategory ?? ''}`) ||
					SUBSCRIPTION_WORDS.test(`${transaction.payee} ${transaction.original ?? ''}`)),
		)
		.map(({ key, transaction }) => ({
			key,
			name: transaction.payee,
			amount: -transaction.amount,
			date: transaction.date,
			renews: addDays(transaction.date, 365),
			category: transaction.category,
		}))
		.sort((a, b) => a.renews.localeCompare(b.renews));
};
