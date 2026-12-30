// Your own word on a transaction, over the bank's: what the bank said stays alongside, so a label can be undone and
// a fresh import never loses it

/**
 * @param {object[]} transactions
 * @param {{ id: string, transaction: string, payee?: string, note?: string, category?: string, line?: string, kind?: string, split?: string, once?: string }[]} labels
 */
export const applyLabels = (transactions, labels) => {
	const byTransaction = new Map(labels.map(label => [label.transaction, label]));

	if (!byTransaction.size) return transactions;

	return transactions.map(transaction => {
		const label = byTransaction.get(transaction.id);

		if (!label) return transaction;

		return {
			...transaction,
			bank: { payee: transaction.payee, category: transaction.category },
			label: label.id,
			...(label.payee && { payee: label.payee }),
			...(label.note && { note: label.note }),
			...(label.category && { category: label.category }),
			...(label.line && { line: label.line }),
			...(label.split && { split: label.split }),
			...(label.once && { once: true }),
			// Given a category or a budget line, it's a thing bought, whoever was paid (snacks a friend picked up, hay
			// from a farmer over Venmo), unless it was marked as money with a person
			...((label.kind || label.category || label.line) && { kind: label.kind || 'purchase' }),
			// Marked as money with a person, it isn't money moved between your own accounts, whatever it passed through
			...(label.kind === 'person' && { household: false }),
		};
	});
};
