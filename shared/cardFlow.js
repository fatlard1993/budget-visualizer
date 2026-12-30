// What runs through each credit card a month: what goes on it, what's paid, what interest it costs, and the autopay
// that keeps up with it, so a card used for the cash back is paid in full rather than carried

const INTEREST = /interest|finance charge/i;
const pad = number => String(number).padStart(2, '0');

const lastWholeMonths = (today, count) => {
	const [year, month] = today.split('-').map(Number);

	return Array.from({ length: count }, (_, index) => {
		const date = new Date(year, month - 2 - index, 1);

		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
	}).reverse();
};

/** Up to the next $50 */
const roundUp = amount => Math.ceil(amount / 50) * 50;

/**
 * @param {object[]} transactions the ledger
 * @param {{ today?: string, months?: number, balances?: Record<string, number> }} [options] balances by debt name,
 *   found by the card's last four
 */
export const cardFlow = (
	transactions,
	{ today = new Date().toISOString().slice(0, 10), months: count = 6, balances = {} } = {},
) => {
	const months = lastWholeMonths(today, count);
	const accounts = [...new Set(transactions.map(transaction => transaction.account))].filter(account =>
		/visa|master|amex|discover|credit/i.test(account ?? ''),
	);

	return accounts
		.map(account => {
			const rows = months.map(month => ({ month, charges: 0, paid: 0, interest: 0 }));

			for (const transaction of transactions) {
				if (transaction.account !== account) continue;

				const row = rows.find(each => transaction.date.startsWith(each.month));

				if (!row) continue;

				if (transaction.amount > 0) row.paid += transaction.amount;
				else if (INTEREST.test(`${transaction.payee} ${transaction.category ?? ''}`)) row.interest -= transaction.amount;
				else row.charges -= transaction.amount;
			}

			const average = key => rows.reduce((total, row) => total + row[key], 0) / rows.length;
			const charges = average('charges');
			const digits = account.match(/\d{4}/)?.[0];
			const balance = Object.entries(balances).find(([name]) => digits && name.includes(digits))?.[1];

			return {
				account,
				months: rows,
				charges,
				paid: average('paid'),
				interest: average('interest'),
				balance,
				// An average month's charges and interest: the balance stops growing, and anything over it pays it down
				autopay: roundUp(charges + average('interest')),
			};
		})
		.filter(card => card.charges > 0 || card.paid > 0);
};
