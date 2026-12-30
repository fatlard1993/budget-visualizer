// Who a bank line is from, the same way every time it comes back

const NOISE = [
	/^\s*(pos|ach|debit|credit|card|purchase|recurring|payment|online|web|withdrawal|pmt|bill ?pay|preauthorized|checkcard|visa|dda)\b\s*/i,
	/\b(debit card purchase|point of sale|ach (debit|withdrawal))\b/gi,
	// Where an app store bills from, tacked on some months and not others: Google's Mountain View
	/\b(1600 )?(amphitheatre|amph)\w*( pkwy| parkway)?\b|\bmountain ?view(ca)?\b/gi,
];

/**
 * Who a bank line is from, with what changes between charges stripped: reference numbers, store numbers, dates,
 * the city and state on the end. `NETFLIX.COM 866-579-7172 CA` and `Netflix.com 12/03` are both `netflix com`
 * @param {string} description
 */
// The same few thousand payees come through on every load: each is cleaned once
const keys = new Map();

export const payeeKey = description => {
	const known = keys.get(description);

	if (known !== undefined) return known;

	const key = cleanKey(description);

	keys.set(description, key);

	return key;
};

const cleanKey = description => {
	let text = description.toLowerCase();

	for (let pass = 0; pass < 3; pass++) for (const pattern of NOISE) text = text.replace(pattern, ' ');

	return text
		.replace(/\*.*$/, match => (match.length > 3 ? match.replace(/[\d#]+/g, ' ') : ''))
		.replace(/[^a-z\s]/g, ' ')
		.replace(/\b(com|net|org|www|inc|llc|co|us|usa)\b/g, ' ')
		.replace(/\s+[a-z]{2}$/, '')
		.replace(/\s+/g, ' ')
		.trim()
		.split(' ')
		.slice(0, 3)
		.join(' ');
};
