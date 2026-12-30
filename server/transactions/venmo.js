import { parseCsv } from './csv';

const HEADERS = ['ID', 'Datetime', 'Type', 'Note', 'From', 'To', 'Amount (total)'];

const amountOf = text => {
	const number = Number(text.replace(/[^0-9.]/g, ''));

	return /-/.test(text) ? -number : number;
};

/**
 * A Venmo statement, as Venmo emails one a month: a title line, then a header row, then one row per payment and
 * transfer. Whose statement it is comes from the title's `@handle` and the name on most of its rows
 * @param {string} text
 * @returns {object[]|null} the entries, or null when this isn't a Venmo statement
 */
export const readVenmoStatement = text => {
	const rows = parseCsv(text);
	const headerAt = rows.findIndex(row => HEADERS.every(header => row.includes(header)));

	if (headerAt < 0) return null;

	const header = rows[headerAt];
	const column = name => header.indexOf(name);
	const records = rows
		.slice(headerAt + 1)
		.filter(row => /^\w{10,}$/.test(row[column('ID')] ?? ''))
		.map(row => Object.fromEntries(header.map((name, index) => [name, (row[index] ?? '').trim()])));
	const names = new Map();
	const vote = name => name && names.set(name, (names.get(name) ?? 0) + 1);

	// Whose statement it is: the side the money left from when the amount is negative, the side it came to when it's
	// positive. Counting every name instead lets someone paid as often as the owner pass for them
	for (const record of records) {
		const amount = amountOf(record['Amount (total)']);

		if (record.From && record.To && amount) vote(amount < 0 ? record.From : record.To);
		else [record.From, record.To].forEach(vote);
	}

	const owner = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';

	return records
		.filter(record => !/fail|cancel|declin|pending/i.test(record.Status))
		.map(record => {
			const amount = amountOf(record['Amount (total)']);
			const transfer = /transfer/i.test(record.Type);

			return {
				id: `venmo-${record.ID}`,
				owner,
				date: record.Datetime.slice(0, 10),
				type: transfer ? 'transfer' : 'payment',
				// The other person: whoever paid you, or whoever you paid
				person: (amount > 0 ? record.From : record.To) || '',
				note: record.Note.replace(/:venmo_dollar:/g, '').trim(),
				amount,
				// Paid from a bank (so the bank shows it too) or from the Venmo balance (so only Venmo does)
				fromBank: amount < 0 && !transfer && /bank|credit union|\*\d{4}/i.test(record['Funding Source'] ?? ''),
				bank: (transfer ? record.Destination : record['Funding Source'])?.match(/\*(\d{4})/)?.[1] ?? '',
			};
		})
		.filter(entry => entry.date && entry.amount);
};
