// The charges that come once a year (or every few months): when each is next due, from when it last charged, so a
// big yearly bill shows up before it lands

import { assignTransactions } from './actuals';
import { isTransfer } from './ledger';

const addMonths = (iso, months) => {
	const [year, month, day] = iso.split('-').map(Number);
	const date = new Date(year, month - 1 + months, 1);
	const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

/**
 * @param {object[]} lines budget lines; those with a set charge every 6 months or more
 * @param {object[]} transactions every transaction, labels applied
 * @param {{ today?: string, months?: number }} [options] how far ahead to look
 * @returns {{ line: object, last: object, next: string, amount: number, late: boolean }[]} soonest first, at the price
 *   Budget has for each
 */
export const renewalsAhead = (lines, transactions, { today = new Date().toISOString().slice(0, 10), months = 4 } = {}) => {
	const spaced = lines.filter(line => Number(line.chargeEvery) >= 6 && Number(line.charge) > 0);
	const byLine = assignTransactions(
		transactions.filter(transaction => transaction.amount < 0 && !isTransfer(transaction)),
		spaced,
	);
	const until = addMonths(today, months);

	return spaced
		.map(line => {
			// The bill itself, not a small add-on under the same name (a Prime Video rental beside the yearly Prime)
			const charges = (byLine.get(line.id) ?? [])
				.filter(transaction => -transaction.amount >= Number(line.charge) / 2)
				.sort((a, b) => a.date.localeCompare(b.date));
			const last = charges.at(-1);

			if (!last) return null;

			const next = addMonths(last.date, Number(line.chargeEvery));

			return { line, last, next, amount: Number(line.charge), late: next < today };
		})
		.filter(renewal => renewal && renewal.next <= until && renewal.next >= addMonths(today, -2))
		.sort((a, b) => a.next.localeCompare(b.next));
};
