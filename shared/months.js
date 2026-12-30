// What really happened, a month at a time or across a window of months: money in and out, each budget line's share,
// and what no line claims. Transfers between your own accounts count as neither; Venmo, Zelle and cash are spending

import { assignIncome, assignTransactions } from './actuals';
import { isPeerOrCash, isTransfer } from './ledger';

const pad = number => String(number).padStart(2, '0');

const total = list => list.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);

const unplannedLabel = transaction =>
	isPeerOrCash(transaction) ? 'Venmo, Zelle & cash' : transaction.category || 'Uncategorized';

/** Every month from one to another, both included, oldest first */
export const monthRange = (from, to) => {
	const months = [];
	let [year, month] = from.split('-').map(Number);

	while (`${year}-${pad(month)}` <= to) {
		months.push(`${year}-${pad(month)}`);
		month += 1;

		if (month > 12) [year, month] = [year + 1, 1];
	}

	return months;
};

export const daysIn = month => {
	const [year, number] = month.split('-').map(Number);

	return new Date(year, number, 0).getDate();
};

/**
 * One month: what came in and went out, each line's actual against its plan, what no line took (by category), each
 * day's in and out, and the biggest charges
 * @param {{ transactions: object[], lines: { id: string, name: string, monthly?: number }[], income?: object[] }} data
 * @param {string} month `YYYY-MM`
 */
export const monthDetail = ({ transactions, lines, income = [] }, month) => {
	const counted = transactions.filter(transaction => transaction.date.startsWith(month) && !isTransfer(transaction));
	const out = counted.filter(transaction => transaction.amount < 0);
	const into = counted.filter(transaction => transaction.amount > 0);
	const byLine = assignTransactions(out, lines);
	const byIncome = assignIncome(into, income);
	const unplanned = new Map();

	for (const transaction of byLine.get(null)) {
		const label = unplannedLabel(transaction);

		unplanned.set(label, [...(unplanned.get(label) ?? []), transaction]);
	}

	const days = Array.from({ length: daysIn(month) }, (_, index) => ({ day: index + 1, in: 0, out: 0 }));

	for (const transaction of counted) {
		const day = days[Number(transaction.date.slice(8, 10)) - 1];

		if (transaction.amount < 0) day.out -= transaction.amount;
		else day.in += transaction.amount;
	}

	return {
		month,
		in: total(into),
		out: total(out),
		net: total(into) - total(out),
		count: counted.length,
		lines: lines.map(line => ({
			id: line.id,
			name: line.name,
			group: line.group,
			planned: line.monthly ?? 0,
			actual: total(byLine.get(line.id)),
			transactions: byLine.get(line.id),
		})),
		unplanned: [...unplanned]
			.map(([category, list]) => ({ category, actual: total(list), transactions: list }))
			.sort((a, b) => b.actual - a.actual),
		income: [
			...income.map(line => ({ id: line.id, name: line.name, actual: total(byIncome.get(line.id)) })),
			{ id: null, name: 'Other money in', actual: total(byIncome.get(null)) },
		].filter(line => line.actual > 0),
		incoming: [...into].sort((a, b) => b.amount - a.amount),
		days,
		biggest: [...out].sort((a, b) => a.amount - b.amount).slice(0, 10),
	};
};

/**
 * A window of months: each month's in, out and net, and each line's monthly totals across them (with what no line
 * took as one more row), so trends read straight across
 * @param {{ transactions: object[], lines: { id: string, name: string, monthly?: number }[] }} data
 * @param {string[]} months oldest first
 */
export const trendsOf = ({ transactions, lines }, months) => {
	const index = new Map(months.map((month, position) => [month, position]));
	const counted = transactions.filter(
		transaction => index.has(transaction.date.slice(0, 7)) && !isTransfer(transaction),
	);
	const flows = months.map(month => ({ month, in: 0, out: 0, net: 0 }));

	for (const transaction of counted) {
		const flow = flows[index.get(transaction.date.slice(0, 7))];

		if (transaction.amount < 0) flow.out -= transaction.amount;
		else flow.in += transaction.amount;
	}

	for (const flow of flows) flow.net = flow.in - flow.out;

	const byLine = assignTransactions(
		counted.filter(transaction => transaction.amount < 0),
		lines,
	);
	const row = (id, name, list, planned, group) => {
		const values = months.map(() => 0);

		for (const transaction of list) values[index.get(transaction.date.slice(0, 7))] -= transaction.amount;

		return { id, name, group, planned, values, average: values.reduce((sum, value) => sum + value, 0) / months.length };
	};

	return {
		months: flows,
		lines: [
			...lines.map(line => row(line.id, line.name, byLine.get(line.id), line.monthly ?? 0, line.group)),
			row(null, 'Not in the budget', byLine.get(null), 0),
		],
	};
};
