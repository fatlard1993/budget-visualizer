// Venmo statements tell who a "VENMO PAYMENT" on the bank went to and what for. A payment made from a bank is
// already on that bank's ledger, so it is only named there; what moved through the Venmo balance (money people sent
// you, payments made from it, and the balance sent on to a bank) the bank never saw, so it joins the ledger as a
// "Venmo" account of its own

const DAY = 864e5;

const daysApart = (a, b) => Math.abs(new Date(`${a}T00:00`) - new Date(`${b}T00:00`)) / DAY;

const isVenmoLine = transaction => /venmo/i.test(`${transaction.payee} ${transaction.original ?? ''}`);

const label = entry => `Venmo: ${entry.person}${entry.note ? ` ${entry.note}` : ''}`;

/**
 * @param {object[]} transactions the bank ledger
 * @param {object[]} venmo entries read from Venmo statements
 * @param {string[]} [household] the household's names: Venmo between them is money moving within the house, and so
 *   is the bank line on the other side of it
 * @returns {object[]} the ledger with Venmo payments named, and the Venmo balance's own comings and goings added
 */
export const withVenmo = (transactions, venmo, household = []) => {
	if (!venmo.length) return transactions;

	const named = new Map();
	const used = new Set();
	const added = [];
	// The bank line a Venmo entry is: same amount, Venmo's words, the account's or debit card's last four when Venmo
	// says them, a few
	// days either way (a bank posts a day or two late)
	// Only Venmo's own bank lines can match: picked out once, in the same order, rather than for every entry
	const venmoLines = transactions.filter(transaction => isVenmoLine(transaction));
	const bankLineFor = (entry, sign, tolerance = 0.005, anyBank = false) =>
		venmoLines.find(
			transaction =>
				!used.has(transaction.id) &&
				Math.sign(transaction.amount) === sign &&
				Math.abs(Math.abs(transaction.amount) - Math.abs(entry.amount)) <= tolerance &&
				(anyBank || !entry.bank || `${transaction.account} ${transaction.original ?? ''}`.includes(entry.bank)) &&
				daysApart(transaction.date, entry.date) <= 4,
		);

	const ours = new Set([...household, ...venmo.map(entry => entry.owner)].map(name => name.toLowerCase()));
	const isOurs = entry => ours.has(entry.person.toLowerCase());

	for (const entry of venmo) {
		if (isOurs(entry)) {
			// The other side is the other person's bank, sending to or taking from Venmo
			const other = bankLineFor(entry, -Math.sign(entry.amount), Math.abs(entry.amount) * 0.02, true);

			if (other) {
				used.add(other.id);
				named.set(other.id, { household: true, payee: `Venmo: ${entry.owner}` });
			}
		}

		if (entry.fromBank) {
			const line = bankLineFor(entry, -1);

			if (line) {
				used.add(line.id);
				named.set(line.id, {
					payee: label(entry),
					venmo: { person: entry.person, note: entry.note },
					...(isOurs(entry) && { household: true }),
				});

				continue;
			}
		}

		if (entry.type === 'transfer') {
			// The balance sent on to the bank: neither side is spending or income
			const line = bankLineFor(entry, 1, Math.abs(entry.amount) * 0.02);

			if (line) {
				used.add(line.id);
				named.set(line.id, { household: true, payee: 'Venmo balance to bank' });
			}

			added.push({
				id: entry.id,
				date: entry.date,
				account: 'Venmo',
				payee: 'Venmo balance to bank',
				amount: entry.amount,
				category: 'Transfer',
				household: true,
			});

			continue;
		}

		added.push({
			id: entry.id,
			date: entry.date,
			account: 'Venmo',
			payee: label(entry),
			amount: entry.amount,
			category: entry.amount > 0 ? 'Venmo received' : 'Venmo paid',
			venmo: { person: entry.person, note: entry.note },
			...(isOurs(entry) && { household: true }),
		});
	}

	return [
		...transactions.map(transaction =>
			named.has(transaction.id) ? { ...transaction, ...named.get(transaction.id) } : transaction,
		),
		...added,
	].sort((a, b) => a.date.localeCompare(b.date));
};
