import { parseCell, parseMarkdown } from './parseMarkdown';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const monthNumber = word => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

export const bracketed = text => [...text.matchAll(/\(([^)]*)\)/g)].map(match => match[1].trim());

/**
 * Winter and summer amounts written as `(650-800 w) (240 s)`: a range or a single amount, then w or s
 * @param {string[]} notes
 */
export const parseSeasons = notes => {
	const seasons = {};

	for (const note of notes) {
		const match = note.match(/^~?\$?(\d+)(?:\s*-\s*(\d+))?\s*(w|s)$/i);

		if (match)
			seasons[match[3].toLowerCase() === 'w' ? 'winter' : 'summer'] = match.slice(1, 3).filter(Boolean).map(Number);
	}

	return Object.keys(seasons).length ? seasons : undefined;
};

/**
 * When a line lands: `15th`, `<= 14th`, `Last`, `Oct 12`, `End of Year`, `Last (Every 6m Dec/May)`
 * @param {string} raw
 * @returns {{ day?: number | 'last', date?: { month: number, day: number }, months?: number[], notes: string[] }}
 */
export const parseWhen = raw => {
	const notes = bracketed(raw);
	const base = raw.replace(/\([^)]*\)/g, '').trim();
	const when = { notes };

	const date = base.match(/^([a-z]{3,})\.?\s+(\d{1,2})/i);
	const ordinal = base.match(/(\d{1,2})(?:st|nd|rd|th)\b/i);

	if (/end of (the )?year/i.test(base)) when.date = { month: 12, day: 31 };
	else if (date && monthNumber(date[1])) when.date = { month: monthNumber(date[1]), day: Number(date[2]) };
	else if (ordinal) when.day = Number(ordinal[1]);
	else if (/\b(last|eom)\b/i.test(base)) when.day = 'last';

	const months = notes
		.flatMap(note => note.match(/[a-z]{3,}(?=\/|$)/gi) ?? [])
		.map(monthNumber)
		.filter(Boolean);

	if (months.length) when.months = months;

	return when;
};

/** `6m`, `y`, `eom`: how many months apart the real charge comes */
const chargeEvery = note => {
	if (/^y(ear(ly)?)?$/i.test(note)) return 12;

	const months = note.match(/^(\d+)\s*m/i);

	return months ? Number(months[1]) : undefined;
};

const findHeader = (headers, pattern, except) => headers.find(header => pattern.test(header) && header !== except);

/** `Nov 2026`, `2026-11`, `11/2026` as `2026-11` */
export const parseMonth = text => {
	const named = text.match(/^([a-z]{3,})\.?\s+(\d{4})$/i);
	const iso = text.match(/^(\d{4})-(\d{1,2})/);
	const slashed = text.match(/^(\d{1,2})\/(\d{4})$/);
	const [year, month] =
		(named && monthNumber(named[1]) && [named[2], monthNumber(named[1])]) ||
		(iso && [iso[1], iso[2]]) ||
		(slashed && [slashed[2], slashed[1]]) ||
		[];

	return year ? `${year}-${String(month).padStart(2, '0')}` : undefined;
};

/** Debts: balance, yearly rate, monthly payment, the escrow riding in it */
const DEBT_COLUMNS = {
	balance: /balance|owed|principal/i,
	rate: /rate|apr|interest/i,
	payment: /payment/i,
	escrow: /escrow/i,
};

/** Accounts: balance, yearly rate or expected return, what goes in each month, and an employer's match on top */
const ACCOUNT_COLUMNS = {
	balance: /balance|value/i,
	rate: /rate|return|apy|interest|growth/i,
	contribution: /contribut|deposit|adding/i,
	match: /match|employer/i,
};

/** A table of things with balances (debts, accounts): the numbers its columns name, and the month they're from */
const readHoldings = ({ headers, rows }, columns) => {
	const column = pattern => findHeader(headers, pattern);
	const keys = Object.fromEntries(Object.entries(columns).map(([key, pattern]) => [key, column(pattern)]));
	const asOfKey = column(/as ?of|date/i);
	const notesKey = column(/notes?/i);

	return rows
		.filter(row => row[headers[0]] && !/^total$/i.test(row[headers[0]]))
		.map((row, index) => {
			const debt = { name: row[headers[0]], row: index + 1 };

			for (const [key, header] of Object.entries(keys)) {
				const { value } = parseCell(row[header] ?? '');

				if (value !== null) debt[key] = value;
			}

			const asOf = asOfKey && parseMonth(row[asOfKey] ?? '');

			if (asOf) debt.asOf = asOf;

			if (notesKey && row[notesKey]) debt.note = row[notesKey];

			return debt;
		});
};

/**
 * The budget markdown as data: income lines, outgoing groups (one per section), debts, accounts, sorting rules, and the totals the file
 * states, kept to be checked against what the lines add up to
 * @param {string} markdown
 */
export const readBudget = markdown => {
	const income = [];
	const groups = [];
	const stated = [];
	const debts = [];
	const accounts = [];
	const rules = [];

	for (const section of parseMarkdown(markdown)) {
		const { headers, rows, id, heading } = section;

		if (!headers.length) continue;

		const nameKey = headers[0];

		if (/^(debts?|loans?)$/i.test(heading)) {
			debts.push(...readHoldings(section, DEBT_COLUMNS));

			continue;
		}

		if (/^(rules|sorting|categories)$/i.test(heading)) {
			const lineKey = findHeader(headers, /line|category|budget/i) ?? headers[1];

			for (const row of rows) {
				const keywords = (row[nameKey] ?? '')
					.split(',')
					.map(word => word.trim())
					.filter(Boolean);

				if (keywords.length && row[lineKey]) rules.push({ keywords, line: row[lineKey] });
			}

			continue;
		}

		if (/^(accounts?|savings|assets|investments?)$/i.test(heading)) {
			accounts.push(...readHoldings(section, ACCOUNT_COLUMNS));

			continue;
		}

		if (/^totals?$/i.test(heading)) {
			for (const row of rows) stated.push({ section: id, name: row[nameKey], ...parseCell(row[headers[1]] ?? '') });

			continue;
		}

		const amountKey = findHeader(headers, /monthly/i) ?? findHeader(headers, /amount|total/i) ?? headers[1];
		const chargeKey = findHeader(headers, /amount/i, amountKey);
		const whenKey = findHeader(headers, /when|date|due/i);
		const autopayKey = findHeader(headers, /auto ?pay|account/i);
		const notesKey = findHeader(headers, /notes?/i);

		const items = [];

		for (const [index, row] of rows.entries()) {
			const amount = parseCell(row[amountKey] ?? '');
			const name = row[nameKey];

			if (!name) continue;

			if (amount.formula) {
				stated.push({ section: id, name, row: index + 1, ...amount });
				continue;
			}

			if (amount.value === null) continue;

			const item = { name, amount: amount.value, row: index + 1 };

			if (whenKey && row[whenKey]) Object.assign(item, { when: row[whenKey], ...parseWhen(row[whenKey]) });

			if (chargeKey && row[chargeKey]) {
				const charge = parseCell(row[chargeKey]);

				if (charge.value !== null)
					item.charge = { amount: charge.value, label: charge.note, every: chargeEvery(charge.note ?? '') };
			}

			if (autopayKey && row[autopayKey]) item.autopay = row[autopayKey];

			if (notesKey && row[notesKey]) item.note = row[notesKey];

			const seasons = parseSeasons([...(item.notes ?? []), ...bracketed(item.note ?? '')]);

			if (seasons) item.seasons = seasons;

			delete item.notes;

			items.push(item);
		}

		if (id === 'income' || /income/i.test(heading)) income.push(...items);
		else groups.push({ id, name: heading.replace(/\s*\([^)]*\)\s*$/, ''), items });
	}

	return { income, groups, stated, debts, accounts, rules };
};
