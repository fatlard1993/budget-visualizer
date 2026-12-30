// What of a real household's data turns up in files meant to be shared: its people, places, account and order numbers,
// amounts, and the words it wrote on things. Findings are candidates for a person to read, since a shop's name can be a
// brand anyone would write

const list = collection => Object.values(collection ?? {});

const WORD = /\p{L}[\p{L}'’]{2,}/gu;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const pad = value => String(value).padStart(2, '0');
const plain = word => word.toLowerCase().replace(/['’]s?$/, '');
const cents = value => Math.abs(Number(value)).toFixed(2);

/** Every day a line names, written `2026-11-10`, `11/10/26` or `Nov 10, 2026` */
const daysIn = line => [
	...[...line.matchAll(/\d{4}-\d{2}-\d{2}/g)].map(([day]) => day),
	...[...line.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)].map(
		([, month, day, year]) => `${year.length === 2 ? `20${year}` : year}-${pad(month)}-${pad(day)}`,
	),
	...[...line.matchAll(/\b([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})/g)]
		.filter(([, month]) => MONTHS.includes(month.toLowerCase()))
		.map(([, month, day, year]) => `${year}-${pad(MONTHS.indexOf(month.toLowerCase()) + 1)}-${pad(day)}`),
];

// Where a person is named, and where anything else that says who, where or what is
const PEOPLE = { people: ['name', 'group', 'match'], tenants: ['name', 'people'], venmo: ['person', 'owner'], paypal: ['name'] };
const NAMES = {
	transactions: ['payee', 'original'],
	places: ['name', 'payee', 'rename'],
	labels: ['payee', 'note'],
	events: ['name', 'note'],
	accounts: ['name', 'note', 'owner'],
	debts: ['name', 'note'],
	investments: ['plan', 'description'],
	paystubs: ['employer'],
	animals: ['name', 'note'],
	loads: ['name', 'note'],
	people: ['relation'],
	tenants: ['note'],
};
const NOTES = { labels: ['note'], events: ['name', 'note'], people: ['relation'], tenants: ['note'], animals: ['note'], debts: ['note'], accounts: ['note'] };
const AMOUNTS = ['amount', 'balance', 'payment', 'escrow', 'net', 'gross', 'total', 'cost'];

const eachText = (database, fields, use) => {
	for (const [collection, keys] of Object.entries(fields))
		for (const record of list(database[collection]))
			for (const key of keys) for (const text of [record[key]].flat()) if (text) use(String(text));
};

/**
 * What to look for
 * @param {object} database
 * @param {Set<string>} [ordinary] lowercase words anyone writes; a person's name among them is still looked for, capitalized
 */
export const privateTerms = (database, ordinary = new Set()) => {
	// Each name, and whether it's an ordinary word too (will, mark)
	const people = new Map();
	const words = new Set();
	const notes = new Set();
	const accounts = new Set();
	const ids = new Set();
	const dated = new Set();
	const amounts = new Set();

	eachText(database, PEOPLE, text =>
		(text.match(WORD) ?? []).map(plain).forEach(word => people.set(word, ordinary.has(word))),
	);
	eachText(database, NAMES, text =>
		(text.match(WORD) ?? []).map(plain).forEach(word => !ordinary.has(word) && words.add(word)),
	);
	eachText(database, NOTES, text => text.trim().split(/\s+/).length >= 4 && notes.add(text.trim().toLowerCase()));

	for (const { account } of list(database.transactions)) {
		const digits = String(account ?? '').match(/^\d{4,}/)?.[0];

		if (digits) accounts.add(digits);
	}

	for (const { bank } of list(database.venmo)) if (bank) accounts.add(String(bank));

	for (const { ends } of list(database.accounts)) if (String(ends ?? '').length >= 3) accounts.add(String(ends));

	for (const record of [...list(database.venmo), ...list(database.receipts), ...list(database.investments)])
		for (const text of [record.id, record.order, record.plan])
			for (const id of String(text ?? '').match(/\d{5,}/g) ?? []) ids.add(id);

	for (const collection of Object.values(database))
		for (const record of list(collection))
			for (const key of AMOUNTS) {
				const value = Number(record?.[key]);

				if (!value) continue;

				// A round amount on a day, or one under $100, is written by chance too often to mean anything
				if (record.date && value % 5) dated.add(`${String(record.date).slice(0, 10)} ${cents(value)}`);

				if (Math.abs(value) >= 100 && value % 1) amounts.add(cents(value));
			}

	return { people, words, notes, accounts, ids, dated, amounts };
};

/**
 * @param {{ name: string, text: string }[]} files
 * @param {ReturnType<typeof privateTerms>} terms
 * @param {Set<string>} [accepted] findings a person has read and passed, as their `key`
 * @returns {{ key: string, kind: string, found: string, at: string[] }[]}
 */
export const findLeaks = (files, terms, accepted = new Set()) => {
	const found = new Map();
	const add = (kind, what, at) => {
		const key = `${kind}: ${what}`;

		if (accepted.has(key)) return;

		const entry = found.get(key) ?? { key, kind, found: what, at: [] };

		if (!entry.at.includes(at)) entry.at.push(at);

		found.set(key, entry);
	};

	for (const { name, text } of files)
		for (const [index, line] of text.split('\n').entries()) {
			const at = `${name}:${index + 1}`;
			const lower = line.toLowerCase();

			for (const word of line.match(WORD) ?? []) {
				const alsoWord = terms.people.get(plain(word));

				// One that's an ordinary word only counts written as a name; any other counts however it's written
				if (alsoWord === false || (alsoWord && /^\p{Lu}/u.test(word))) add('person', plain(word), at);
				else if (terms.words.has(plain(word))) add('word', plain(word), at);
			}

			for (const note of terms.notes) if (lower.includes(note)) add('note', note, at);

			for (const digits of line.match(/\d{3,}/g) ?? []) {
				if (terms.accounts.has(digits)) add('account', digits, at);

				if (terms.ids.has(digits)) add('number', digits, at);
			}

			const values = (line.match(NUMBER) ?? []).map(number => cents(number.replace(/,/g, '')));

			for (const value of values) if (terms.amounts.has(value)) add('amount', value, at);

			for (const day of daysIn(line))
				for (const value of values) if (terms.dated.has(`${day} ${value}`)) add('charge', `${day} ${value}`, at);
		}

	return [...found.values()];
};
