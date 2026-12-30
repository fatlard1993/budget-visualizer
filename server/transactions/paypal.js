// A PayPal monthly statement's text (pdftotext -layout): each payment's day, who it went to or came from, and the
// amount, with the bank account that funded it when the statement names one

const LINE = /^\s*(\d{2})\/(\d{2})\/(\d{4})\s+(.+?)\s{2,}USD\s+(-?[\d,]+\.\d{2})/;

/** Whether a document's text is a PayPal account statement */
export const isPaypalStatement = text => /PayPal Account ID/.test(text) && /ACCOUNT ACTIVITY/.test(text);

/**
 * The payments in one statement, or null when the text isn't one
 * @param {string} text
 */
export const readPaypalStatement = text => {
	if (!isPaypalStatement(text)) return null;

	const lines = text.split('\n');
	const entries = [];

	lines.forEach((line, index) => {
		const found = line.match(LINE);

		if (!found) return;

		const [, month, day, year, description, value] = found;
		const [kind, ...rest] = description.split(':');
		const name = rest.join(':').trim() || description.trim();
		const funding = lines
			.slice(index + 1, index + 3)
			.join(' ')
			.match(/x-(\d{4})/)?.[1];
		const date = `${year}-${month}-${day}`;
		const amount = Number(value.replace(/,/g, ''));

		entries.push({
			id: `paypal-${date}-${Bun.hash(`${description}|${amount}`).toString(36)}`,
			date,
			kind: rest.length ? kind.trim() : '',
			name,
			amount,
			...(funding && { bank: funding }),
		});
	});

	return entries;
};
