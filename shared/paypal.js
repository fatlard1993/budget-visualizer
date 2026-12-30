// PayPal payments laid over the bank's lines: a line that only says PAYPAL (and is often filed as a transfer) gets the
// name of who was paid, and counts as money to them, as a Venmo payment does

const DAY = 864e5;

const daysAfter = (from, to) => Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / DAY);

/**
 * @param {object[]} transactions the bank's, any order
 * @param {{ id: string, date: string, kind: string, name: string, amount: number, bank?: string }[]} paypal
 */
export const withPaypal = (transactions, paypal) => {
	if (!paypal.length) return transactions;

	const used = new Set();
	const named = new Map();

	for (const entry of paypal) {
		// The bank posts the pull a few days after PayPal sends it
		const line = transactions.find(
			transaction =>
				!used.has(transaction.id) &&
				/paypal/i.test(`${transaction.payee} ${transaction.original ?? ''}`) &&
				Math.abs(Math.abs(transaction.amount) - Math.abs(entry.amount)) < 0.005 &&
				Math.sign(transaction.amount) === Math.sign(entry.amount) &&
				daysAfter(entry.date, transaction.date) >= 0 &&
				daysAfter(entry.date, transaction.date) <= 5 &&
				(!entry.bank || `${transaction.account} ${transaction.original ?? ''}`.includes(entry.bank)),
		);

		if (!line) continue;

		used.add(line.id);
		named.set(line.id, entry);
	}

	return transactions.map(transaction => {
		const entry = named.get(transaction.id);

		if (!entry) return transaction;

		return {
			...transaction,
			payee: `PayPal: ${entry.name}`,
			peer: { name: entry.name, via: 'PayPal', kind: entry.kind },
			// Money sent through PayPal leaves for good, whatever the bank filed it as
			...(/^transfer$/i.test(transaction.category ?? '') && { category: 'Uncategorized' }),
		};
	});
};
