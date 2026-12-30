// A paystub's text (pdftotext -layout), read for what a paycheck becomes: the pay, each tax, each deduction with what
// the employer adds beside it, and where the take-home landed. Stubs lay their tables side by side in more than one
// arrangement, so rows are found by their shape, not their place on the page

const MONEY = /\$[\d,]+\.\d{2}/g;

const amount = text => Number(text.replace(/[$,]/g, ''));

const usDate = text => {
	const [month, day, year] = text.split('/');

	return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
};

const TAXES = [
	{ name: 'Federal income tax', pattern: /Federal Income Tax/ },
	{ name: 'Social Security', pattern: /Social Security(?: Tax - Employee)?/ },
	{ name: 'Medicare', pattern: /Medicare Tax(?: - Employee)?/ },
	{ name: 'WA paid family leave', pattern: /Washington Paid Family(?: &(?: Medical)?)?/ },
	{ name: 'WA long-term care', pattern: /Washington Long-Term Care/ },
	{ name: 'State income tax', pattern: /State Income Tax/ },
];

/** A row's label, alone at the start of a line or after a gap, followed by `count` amounts and nothing between them */
const row = (lines, label, count) => {
	const pattern = new RegExp(`(?:^|\\s{2,})${label.source}((?:\\s+\\$[\\d,]+\\.\\d{2}){${count}})`);

	for (const line of lines) {
		const found = line.match(pattern);

		if (found) return found[1].match(MONEY).map(amount);
	}
};

/** Deduction rows: a name and four amounts (yours this check, the employer's, and both so far this year) */
const deductions = lines => {
	const found = [];

	lines.forEach((line, index) => {
		const match = line.match(/(?:^|\s{2,})([A-Za-z0-9][A-Za-z0-9 &-]*?)\s+((?:\$[\d,]+\.\d{2}\s+){3}\$[\d,]+\.\d{2})/);

		if (!match) return;

		const column = line.indexOf(match[1]);
		let name = match[1];

		// A long name wraps onto the lines below, starting where it started
		for (const next of lines.slice(index + 1, index + 3)) {
			const word = next.slice(column).match(/^([A-Za-z][A-Za-z -]*?)(?:\s{2,}|$)/);

			if (next.slice(0, column).trim() || !word || next.slice(column, column + 80).includes('$')) break;

			name = `${name} ${word[1]}`;
		}

		const [you, company, youYear, companyYear] = match[2].match(MONEY).map(amount);

		found.push({ name: name.replace(/\s+Deductions$/i, '').trim(), you, company, youYear, companyYear });
	});

	return found;
};

/** The employer's name, without its "Inc": labeled on some stubs, the line under the title on others */
const employerOf = lines => {
	const labeled = lines.findIndex(line => /EMPLOYER:/.test(line));
	const at = labeled >= 0 ? labeled : lines.findIndex(line => /EARNINGS STATEMENT/.test(line));
	const column = labeled >= 0 ? lines[labeled].indexOf('EMPLOYER:') : 0;
	const raw =
		lines
			.slice(at + 1)
			.find(line => line.slice(column).trim())
			?.slice(column)
			.trim()
			.split(/\s{2,}/)[0] ?? '';
	const name = raw.replace(/,?\s+(inc|llc|corp|co)\.?$/i, '');

	return name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase()) : name;
};

/** Whether a document's text is a paystub this can read */
export const isPaystub = text => /EARNINGS STATEMENT/.test(text) && /Net Pay/.test(text) && /PAY DATE/.test(text);

/**
 * One paystub, or null when the text isn't one
 * @param {string} text
 * @returns {object | null}
 */
export const readPaystub = text => {
	if (!isPaystub(text)) return null;

	const lines = text.split('\n');
	const period = text.match(/PAY PERIOD:[\s\S]*?(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/);
	const paid = text.slice(text.indexOf('PAY DATE')).match(/\d{1,2}\/\d{1,2}\/\d{4}/);
	const gross = row(lines, /Gross Pay/, 2);
	const net = row(lines, /Net Pay/, 2);

	if (!paid || !gross || !net) return null;

	const employer = employerOf(lines);
	const id = text.match(/PAYSTUB ID:\s*(\w+)/)?.[1] ?? `${usDate(paid[0])}-${gross[0]}`;
	const taxes = TAXES.map(({ name, pattern }) => {
		const found = row(lines, pattern, 2);

		return found && { name, amount: found[0], year: found[1] };
	}).filter(Boolean);
	const deposits = [...text.matchAll(/Acct#\s*\.*(\d+)[^\n$]*?(\$[\d,]+\.\d{2})/g)].map(([, account, value]) => ({
		account,
		amount: amount(value),
	}));
	const imputed = row(lines, /Imputed Pay/, 2);

	return {
		id: `paystub-${id}`,
		employer,
		date: usDate(paid[0]),
		from: period && usDate(period[1]),
		to: period && usDate(period[2]),
		gross: gross[0],
		grossYear: gross[1],
		// Life insurance over the tax-free amount counts as pay for taxes, but it never reaches you
		imputed: imputed?.[0] ?? 0,
		net: net[0],
		netYear: net[1],
		taxes,
		deductions: deductions(lines),
		deposits,
	};
};
