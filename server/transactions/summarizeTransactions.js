import { sortAmazon } from './categorize';

const monthOf = date => date.slice(0, 7);

/** Amazon spending by month, and the biggest items of the latest month */
export const summarizeAmazon = (items, rules = []) => {
	if (!items.length) return undefined;

	const months = new Map();

	for (const item of items) months.set(monthOf(item.date), (months.get(monthOf(item.date)) ?? 0) + item.total);

	const latest = monthOf(items.at(-1).date);

	return {
		count: items.length,
		byMonth: [...months].map(([month, total]) => ({ month, total })).slice(-12),
		latest,
		biggest: items
			.filter(item => monthOf(item.date) === latest)
			.sort((a, b) => b.total - a.total)
			.slice(0, 8),
		sorted: sortAmazon(items, rules),
	};
};

/**
 * What the ledger holds: its span and accounts, and Amazon's order detail; nothing while no export has been imported
 */
export const summarizeLedger = ({ transactions, amazon }, budget) => {
	if (!transactions.length && !amazon.length) return undefined;

	return {
		count: transactions.length,
		...(transactions.length && { from: transactions[0].date, to: transactions.at(-1).date }),
		accounts: [...new Set(transactions.map(transaction => transaction.account))],
		// The newest transaction each account has: an export not downloaded lately leaves its account behind
		latest: transactions.reduce((latest, transaction) => {
			if (!(latest[transaction.account] >= transaction.date)) latest[transaction.account] = transaction.date;

			return latest;
		}, {}),
		amazon: summarizeAmazon(amazon, budget.rules ?? []),
	};
};
