// What really happened against each line of the budget: transactions are handed to the line they belong to, and
// what no line claims is the spending the budget doesn't plan for

import { isPeerOrCash, isTransfer } from './ledger';
import { isRent } from './rental';

const pad = number => String(number).padStart(2, '0');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The last few whole months before today's: a month still under way would read low */
// Money in that is never a refund of something bought, whatever its payee
const NOT_REFUND = /^(income|paycheck|taxes|interest|dividends?|transfer|venmo received|rent|insurance claim|farm sales|credit card payment)$/i;

/**
 * Spending by budget line, money back from the same place (a refund, a credit) taking away from it: each line's
 * charges with its refunds among them, the refunds counting as negative spending. Money in that no line takes is left
 * out, never counted as spending
 */
export const assignSpending = (transactions, lines) => {
	const assigned = assignTransactions(
		transactions.filter(transaction => transaction.amount < 0),
		lines,
	);
	const back = assignTransactions(
		transactions.filter(
			transaction =>
				transaction.amount > 0 && !isTransfer(transaction) && !isPeerOrCash(transaction) && !NOT_REFUND.test(transaction.category ?? ''),
		),
		lines,
	);

	for (const line of lines) assigned.get(line.id).push(...(back.get(line.id) ?? []));

	return assigned;
};

export const recentMonths = (today = new Date(), count = 3) =>
	Array.from({ length: count }, (_, index) => {
		const date = new Date(today.getFullYear(), today.getMonth() - count + index, 1);

		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
	});

/**
 * A line's terms: the words it was given to match, or else its own name. A term finds a transaction by a word in its
 * payee or original description starting with it, or by naming its category or category group outright
 */
const matchers = line => {
	const terms = (line.match?.length ? line.match : [line.name])
		.map(term => term.trim().toLowerCase())
		.filter(term => term.length >= 2);

	return {
		payee: terms.map(term => ({ term, pattern: new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}`) })),
		category: new Set(terms),
	};
};

// A transaction you named is known by your name and note, not the bank's words
const words = transaction =>
	(transaction.label
		? `${transaction.payee} ${transaction.note ?? ''}`
		: `${transaction.payee} ${transaction.original ?? ''}`
	).toLowerCase();

/**
 * Each transaction given to one line: first by payee words, the longest found winning (so a Netflix line takes Netflix
 * before a line that takes all of Streaming Services, and a line naming a person takes their Venmo before a Venmo
 * line), then by category
 * @returns {Map<string, object[]>} line id → its transactions; `null` holds what no line took
 */
export const assignTransactions = (transactions, lines) => {
	const compiled = lines.map(line => ({ line, ...matchers(line) }));
	const assigned = new Map([[null, []], ...lines.map(line => [line.id, []])]);

	for (const transaction of transactions) {
		// A line you gave a transaction yourself is its line
		if (transaction.line && assigned.has(transaction.line)) {
			assigned.get(transaction.line).push(transaction);
			continue;
		}

		// Marked as a thing bought, it goes where what was bought goes, not to the app it was paid through
		const text =
			transaction.kind === 'purchase' ? words(transaction).replace(/\b(venmo|zelle|paypal|cash app)\b:?/g, ' ') : words(transaction);
		const category = (transaction.category ?? '').toLowerCase();
		// A line may name the bank's own category (Fast Food) or the tidier one it folds into (Eating out)
		const bankCategory = (transaction.bankCategory ?? '').toLowerCase();
		const parent = (transaction.parentCategory ?? '').toLowerCase();
		// The longest term found wins: a person's Venmo belongs to a line naming them before one naming Venmo
		let byPayee;
		let longest = 0;

		for (const entry of compiled)
			for (const { term, pattern } of entry.payee)
				if (term.length > longest && pattern.test(text)) [byPayee, longest] = [entry, term.length];

		const ownCategory = compiled.find(entry => entry.category.has(category));
		// A part of a split charge is there for its category, so that decides before the store's name; otherwise the
		// name, then its own category (yours when you relabeled it), then the bank's and the group it folds into
		const byCategory =
			(transaction.splitOf && ownCategory) ||
			byPayee ||
			ownCategory ||
			compiled.find(entry => entry.category.has(bankCategory) || entry.category.has(parent));

		assigned.get(byCategory?.line.id ?? null).push(transaction);
	}

	return assigned;
};

const topPayees = transactions => {
	const totals = new Map();

	for (const transaction of transactions)
		totals.set(transaction.payee, (totals.get(transaction.payee) ?? 0) + Math.abs(transaction.amount));

	return [...totals]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([payee]) => payee);
};

const summarize = (transactions, months, sign) => {
	const byMonth = Object.fromEntries(months.map(month => [month, 0]));

	for (const transaction of transactions) byMonth[transaction.date.slice(0, 7)] += sign * transaction.amount;

	const totals = months.map(month => byMonth[month]);

	return {
		monthly: totals.reduce((sum, total) => sum + total, 0) / months.length,
		months: totals,
		count: transactions.length,
		payees: topPayees(transactions),
	};
};

/** The months ending with the given one, oldest first */
export const monthsEnding = (month, count) => {
	const [year, number] = month.split('-').map(Number);

	return Array.from({ length: count }, (_, index) => {
		const date = new Date(year, number - count + index, 1);

		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
	});
};

/**
 * The months a period names: one month (`2026-03`), a year (`2025`, only its whole months so far), or else the last
 * three whole months
 */
export const periodMonths = (period, today = new Date()) => {
	const current = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;

	if (/^\d{4}-\d{2}$/.test(period ?? '')) return [period];

	if (/^\d{4}$/.test(period ?? '')) return monthsEnding(`${period}-12`, 12).filter(month => month < current);

	return recentMonths(today, 3);
};

const MONTH_NAME = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;

/**
 * A line that doesn't land the same every month: charged every few months, on a date of the year, or with winter and
 * summer amounts. Three months of it says little, so it's measured over a year
 */
export const isLumpy = line =>
	Number(line.chargeEvery) >= 2 ||
	/\b(every|yearly|year|annual)\b/i.test(line.when ?? '') ||
	MONTH_NAME.test(line.when ?? '') ||
	/\(\s*~?\$?\d+(\s*-\s*\d+)?\s*[ws]\s*\)/i.test(`${line.when ?? ''} ${line.note ?? ''}`);

/**
 * Planned against actual: each budget line's and income line's monthly average over the last few whole months (a
 * year for lumpy lines), and the spending no line claims, by category, largest first. Transfers between your own
 * accounts count as neither; Venmo, Zelle and cash count as spending; a one-time project (`once`, a fence build or a
 * car) is spending, but not what a month goes on
 */
/**
 * Income given to its lines, a rent line taking only what was rent: a payment marked with a house or the word rent, or
 * a big unmarked one, so gas money and reimbursements from a tenant fall to income no line plans for
 * @returns {Map<string, object[]>} line id → its deposits; `null` holds what no line took
 */
export const assignIncome = (transactions, income) => {
	const assigned = assignTransactions(transactions, income);

	for (const line of income.filter(each => /\brent\b/i.test(each.name))) {
		const mine = assigned.get(line.id) ?? [];

		assigned.set(line.id, mine.filter(transaction => isRent(transaction, Number(line.amount) || 0)));
		assigned.get(null).push(...mine.filter(transaction => !isRent(transaction, Number(line.amount) || 0)));
	}

	return assigned;
};

export const actuals = ({ transactions, lines, income }, { today = new Date(), period, lumpyMonths = 12 } = {}) => {
	const months = periodMonths(period, today);
	const yearMonths = monthsEnding(months.at(-1), Math.max(lumpyMonths, months.length));
	const window = new Set(yearMonths);
	const recentSet = new Set(months);
	const counted = transactions.filter(
		transaction => window.has(transaction.date.slice(0, 7)) && !isTransfer(transaction) && !transaction.once,
	);
	const outgoing = assignSpending(counted, lines);
	const incoming = assignIncome(
		counted.filter(transaction => transaction.amount > 0 && recentSet.has(transaction.date.slice(0, 7))),
		income,
	);
	const inRecent = list => list.filter(transaction => recentSet.has(transaction.date.slice(0, 7)));
	const unplanned = new Map();

	for (const transaction of inRecent(outgoing.get(null))) {
		const category = isPeerOrCash(transaction) ? 'Venmo, Zelle & cash' : transaction.category || 'Uncategorized';

		if (!unplanned.has(category)) unplanned.set(category, []);

		unplanned.get(category).push(transaction);
	}

	const lineActual = line =>
		isLumpy(line)
			? { ...summarize(outgoing.get(line.id), yearMonths, -1), lumpy: true }
			: summarize(inRecent(outgoing.get(line.id)), months, -1);

	return {
		months,
		yearMonths,
		lines: Object.fromEntries(lines.map(line => [line.id, lineActual(line)])),
		income: Object.fromEntries(income.map(line => [line.id, summarize(incoming.get(line.id), months, 1)])),
		unplanned: [...unplanned]
			.map(([category, list]) => ({ category, ...summarize(list, months, -1) }))
			.sort((a, b) => b.monthly - a.monthly),
		unplannedIncome: summarize(incoming.get(null), months, 1),
	};
};

/**
 * This month so far against each everyday line's target: what's spent, where an even pace would have it by today, and
 * what's left to spend. Lines that land only some months are left out, since a month tells nothing about them
 * @param {{ id: string, name: string, amount?: number, group?: string }[]} lines
 * @param {{ months: string[], lines: Record<string, number[]> }} history from the server's lineHistory
 */
export const monthPace = (lines, history, { today = new Date() } = {}) => {
	const index = history.months.length - 1;
	const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
	const share = today.getDate() / days;

	return lines
		.filter(line => line.group === 'Regular Costs' && !isLumpy(line))
		.map(line => {
			const target = Number(line.amount) || 0;
			const spent = history.lines[line.id]?.[index] ?? 0;
			const pace = target * share;

			return { id: line.id, name: line.name, target, spent, pace, left: target - spent, ahead: spent - pace };
		})
		.sort((a, b) => b.target - a.target);
};
