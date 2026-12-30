// The budget as it stood over time: each past version a band of months with its own target for each line, the live
// lines being the budget from the last version on. A month is judged by the budget that held then, not today's

import { assignSpending } from './actuals';
import { isTransfer } from './ledger';
import { monthRange } from './months';

/** The version that held in a month (the latest-starting one, should two overlap), or null when it's the live budget's */
export const versionFor = (month, versions = []) =>
	versions
		.filter(version => version.from && version.from <= month && month <= (version.to || '9999-12'))
		.sort((a, b) => b.from.localeCompare(a.from))[0] ?? null;

/** A line's monthly target in a month: what that month's version gave it (nothing when it had no line yet), or its live amount */
export const targetFor = (line, month, versions = []) => {
	const version = versionFor(month, versions);

	if (!version) return Number(line.amount) || 0;

	return Number(version.targets?.[line.id]) || 0;
};

/** Every line's target, month by month over a span, and each line's average target across it */
export const targetsOver = (lines, months, versions = []) =>
	Object.fromEntries(
		lines.map(line => {
			const values = months.map(month => targetFor(line, month, versions));

			return [line.id, { values, average: values.reduce((sum, value) => sum + value, 0) / Math.max(months.length, 1) }];
		}),
	);

/**
 * A rough past version drawn from what was really spent: each line's monthly average over the band, rounded to $5, one
 * time projects left out; lines with nothing spent get no target
 * @param {object[]} lines the budget's lines
 * @param {object[]} transactions every transaction, labels applied
 * @param {string} from first month
 * @param {string} to last month
 */
export const backVersion = (lines, transactions, from, to) => {
	const months = monthRange(from, to);
	const within = transactions.filter(transaction => {
		const month = transaction.date.slice(0, 7);

		return month >= from && month <= to && !isTransfer(transaction) && !transaction.once;
	});
	const byLine = assignSpending(within, lines);
	const targets = {};

	for (const line of lines) {
		const spent = -(byLine.get(line.id) ?? []).reduce((total, transaction) => total + transaction.amount, 0);
		const monthly = Math.round(spent / months.length / 5) * 5;

		if (monthly > 0) targets[line.id] = monthly;
	}

	return { from, to, targets };
};
