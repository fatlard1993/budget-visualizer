import { parseCsvRecords } from './csv';
import { isHtml, parseHtmlTable } from './htmlTable';
import { readCostcoReceipt } from './costco';
import { joinEbay, readEbayPayments, readEbayPurchases } from './ebay';
import { readPaypalStatement } from './paypal';
import { readPaystub } from './paystub';
import { readVenmoStatement } from './venmo';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const pad = number => String(number).padStart(2, '0');

/** `11/10/2026`, `11/10/26`, `2026-11-10`, `Nov 10, 2026`, or an ISO timestamp, as `2026-11-10` */
export const parseDate = text => {
	const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
	const named = text.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i);

	if (iso) return `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}`;

	if (us) return `${us[3].length === 2 ? `20${us[3]}` : us[3]}-${pad(us[1])}-${pad(us[2])}`;

	if (named && MONTHS.includes(named[1].toLowerCase())) {
		return `${named[3]}-${pad(MONTHS.indexOf(named[1].toLowerCase()) + 1)}-${pad(named[2])}`;
	}
};

/** `$1,234.56`, `-12.34`, `(12.34)` as a number; parentheses and a leading minus are both money out */
export const parseAmount = text => {
	const cleaned = text.replace(/[$,\s]/g, '');
	const negative = /^\(.*\)$/.test(cleaned) || cleaned.startsWith('-');
	const value = Number(cleaned.replace(/[()+-]/g, ''));

	if (!cleaned || Number.isNaN(value)) return undefined;

	return negative ? -value : value;
};

const findColumn = (headers, ...patterns) => {
	for (const pattern of patterns) {
		const found = headers.find(header => pattern.test(header));

		if (found) return found;
	}
};

/** A workplace plan's history from Fidelity NetBenefits: one row per fund and money source on each date */
const isPlanHistory = headers =>
	headers.includes('Plan name') && headers.includes('Transaction type') && headers.includes('Shares/units');

const readPlanHistory = records => {
	const seen = new Map();

	return records
		.map(record => {
			const entry = {
				date: parseDate(record.Date ?? ''),
				plan: [record['Plan name'], record['Plan number']].filter(Boolean).join(' '),
				type: record['Transaction type'],
				description: record['Transaction description'],
				investment: record.Investment,
				source: record.Source,
				by: record['Contributed by'],
				shares: Number(record['Shares/units']) || 0,
				amount: parseAmount(record.Amount ?? '') ?? 0,
			};
			const key = [
				entry.plan,
				entry.date,
				entry.type,
				entry.description,
				entry.investment,
				entry.source,
				entry.shares,
				entry.amount,
			].join('|');
			const occurrence = seen.get(key) ?? 0;

			seen.set(key, occurrence + 1);

			return { id: `${Bun.hash(key).toString(36)}-${occurrence}`, ...entry };
		})
		.filter(entry => entry.date && entry.type);
};

/** A Betterment account's activity: contributions, dividends and fees, and the trades that invest them in funds */
const isBettermentActivity = headers =>
	['Date', 'Account', 'Description', 'Amount', 'Security'].every(header => headers.includes(header));

const bettermentType = description => {
	if (/contribution|deposit/i.test(description)) return 'Contribution';

	if (/dividend/i.test(description)) return 'Dividend';

	if (/fee/i.test(description)) return 'Fees';

	if (/trade/i.test(description)) return 'Trade';

	return description;
};

const readBettermentActivity = records => {
	const seen = new Map();

	return records
		.map(record => {
			const account = record.Account ?? '';
			const [kind, employer] = account
				.replace(/^.* - /, '')
				.split('|')
				.map(part => part.trim());
			const employerMoney = /employer|match/i.test(record.Description ?? '');
			const entry = {
				date: parseDate(record.Date ?? ''),
				plan: [employer, kind].filter(Boolean).join(' '),
				type: bettermentType(record.Description ?? ''),
				description: record.Description,
				investment: record.Security && record.Security !== '-' ? record.Security : '',
				source: employerMoney ? 'EMPLOYER' : 'EMPLOYEE',
				by: employerMoney ? 'Employer' : 'You',
				shares: 0,
				amount: parseAmount(record.Amount ?? '') ?? 0,
			};
			const key = [account, entry.date, entry.description, entry.investment, entry.amount].join('|');
			const occurrence = seen.get(key) ?? 0;

			seen.set(key, occurrence + 1);

			return { id: `${Bun.hash(key).toString(36)}-${occurrence}`, ...entry };
		})
		.filter(entry => entry.date && entry.amount);
};

/** A health savings account's history: each line with the cash balance after it */
const isHsaHistory = headers =>
	headers.some(header => /hsa/i.test(header)) && headers.includes('Transaction') && headers.includes('Amount');

const hsaType = description => {
	if (/contribution/i.test(description)) return 'Contribution';

	if (/^interest/i.test(description)) return 'Interest';

	if (/fee/i.test(description)) return 'Fees';

	return 'Spending';
};

const readHsaHistory = records => {
	const balanceKey = Object.keys(records[0] ?? {}).find(header => /balance/i.test(header));
	const seen = new Map();

	return records
		.map((record, order) => {
			const raw = record.Transaction ?? '';
			const description = raw
				.replace(/\s*\((card transaction id|tax year)[^)]*\)/gi, '')
				.replace(/,\s*$/, '')
				.trim();
			const employer = /employer/i.test(raw);
			const entry = {
				date: parseDate(record.Date ?? ''),
				plan: 'HSA',
				type: hsaType(raw),
				description,
				investment: '',
				source: employer ? 'EMPLOYER' : 'EMPLOYEE',
				by: employer ? 'Employer' : 'You',
				shares: 0,
				amount: parseAmount(record.Amount ?? '') ?? 0,
				...(balanceKey && { balance: parseAmount(record[balanceKey] ?? ''), order }),
			};
			const key = [entry.plan, entry.date, raw, entry.amount, entry.balance].join('|');
			const occurrence = seen.get(key) ?? 0;

			seen.set(key, occurrence + 1);

			return { id: `${Bun.hash(key).toString(36)}-${occurrence}`, ...entry };
		})
		.filter(entry => entry.date && entry.amount);
};

/**
 * A health savings account statement: deposits, interest accruals and spending, newest
 * first, each with the balance after it. The file's name names the plan: `work-hsa.csv` is "Work HSA"
 */
const isHsaStatement = headers =>
	['Transaction date', 'Transaction type', 'Final Transaction', 'Balance', 'Description'].every(header =>
		headers.includes(header),
	);

const planFromFile = name =>
	name
		.replace(/\.[a-z]+$/i, '')
		.split(/[-_ ]+/)
		.map(word => (word.length <= 3 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
		.join(' ');

const readHsaStatement = (records, name) => {
	const plan = planFromFile(name);

	return records
		.filter(record => !/declin|fail|cancel/i.test(record.Status ?? ''))
		.map((record, order) => {
			const description = record.Description ?? '';
			const employer = /employer/i.test(description);
			const amount = parseAmount(record['Final Transaction'] ?? '') ?? 0;
			const type = hsaType(description.replace(/^interest accrual/i, 'interest'));
			const entry = {
				date: parseDate(record['Transaction date'] ?? ''),
				plan,
				type,
				description,
				investment: '',
				source: employer ? 'EMPLOYER' : 'EMPLOYEE',
				by: employer ? 'Employer' : 'You',
				shares: 0,
				amount: type === 'Spending' || type === 'Fees' ? -Math.abs(amount) : amount,
				balance: parseAmount(record.Balance ?? ''),
				order,
			};
			const key = [plan, entry.date, description, entry.amount, entry.balance].join('|');

			return { id: `${Bun.hash(key).toString(36)}-0`, ...entry };
		})
		.filter(entry => entry.date && entry.amount);
};

/** Amazon's order history: one row per item, from the data Amazon sends on request */
const isAmazon = headers => headers.includes('Order ID') && headers.includes('Product Name');

const readAmazon = records =>
	records
		.filter(record => !/cancel/i.test(record['Order Status'] ?? ''))
		.map(record => ({
			order: record['Order ID'],
			date: parseDate(record['Order Date'] ?? ''),
			item: record['Product Name'],
			quantity: Number(record.Quantity) || 1,
			total:
				parseAmount(record['Total Owed'] ?? '') ??
				(parseAmount(record['Unit Price'] ?? '') ?? 0) * (Number(record.Quantity) || 1),
			asin: record.ASIN,
		}))
		.filter(item => item.date && item.item);

/**
 * A bank export: whatever its columns are called, a date, words saying who, and an amount (or a debit and a credit
 * column, or an always-positive amount and a Debit/Credit type, as BECU's Money Manager writes); money out comes back
 * negative. Pending lines are left out: they post later under different words
 */
const readBank = (headers, records, account) => {
	const date = findColumn(headers, /^post(ed|ing)? ?date$/i, /^(transaction )?date$/i, /date/i);
	const payee = findColumn(headers, /^(description|payee|merchant|name)$/i, /description|payee|merchant|memo|name/i);
	const original = findColumn(headers, /original/i);
	const amount = findColumn(headers, /^amount$/i, /amount/i);
	const debit = findColumn(headers, /debit|withdrawal|money out/i);
	const credit = findColumn(headers, /credit|deposit|money in/i);
	const type = findColumn(headers, /^(transaction )?type$/i);
	const category = findColumn(headers, /^category$/i, /category/i);
	const parent = findColumn(headers, /parent category/i);
	const accountColumn = findColumn(headers, /^account( name)?$/i);
	const pending = findColumn(headers, /^pending$/i);

	if (!date || !payee || !(amount || debit || credit)) return [];

	return records
		.filter(record => !(pending && /^(true|yes|y|1)$/i.test(record[pending])))
		.map(record => {
			let value = amount
				? parseAmount(record[amount])
				: (parseAmount(record[credit] ?? '') ?? 0) - Math.abs(parseAmount(record[debit] ?? '') ?? 0);

			if (type && typeof value === 'number' && /debit/i.test(record[type])) value = -Math.abs(value);

			return {
				date: parseDate(record[date] ?? ''),
				payee: record[payee],
				amount: value,
				account: ((accountColumn && record[accountColumn]) || account).replace(/\s*\*\s*/, ' '),
				...(original && record[original] && { original: record[original].replace(/\s+/g, ' ').trim() }),
				...(category && record[category] && { category: record[category] }),
				...(parent && record[parent] && parent !== category && { parentCategory: record[parent] }),
			};
		})
		.filter(
			transaction =>
				transaction.date && transaction.payee && typeof transaction.amount === 'number' && transaction.amount !== 0,
		);
};

/**
 * Every export file as one ledger (with Amazon orders and retirement plan history kept apart), each transaction with an id made from what it is (account, day, amount, words) and
 * how many times that same line came before it in its file. The same download twice, or two overlapping ones, give the
 * same ids, so merging never double counts and real same-day repeats stay
 * @param {{ name: string, text: string }[]} files
 */
export const readTransactions = files => {
	const kept = new Map();
	const amazon = new Map();
	const investments = new Map();
	const venmo = new Map();
	const paystubs = new Map();
	const paypal = new Map();
	const receipts = new Map();
	const ebayPurchases = [];
	const ebayPayments = [];

	for (const { name, text } of files) {
		const paystub = readPaystub(text);

		if (paystub) {
			paystubs.set(paystub.id, paystub);

			continue;
		}

		const receiptItems = readCostcoReceipt(text);

		if (receiptItems) {
			receiptItems.forEach((item, index) => receipts.set(`${item.order}|${index}`, item));

			continue;
		}

		// eBay's purchase and payment reports, joined once every file is read
		const ebayItems = readEbayPurchases(text);

		if (ebayItems) {
			ebayPurchases.push(...ebayItems);

			continue;
		}

		const ebayCharges = readEbayPayments(text);

		if (ebayCharges) {
			ebayPayments.push(...ebayCharges);

			continue;
		}

				const paypalEntries = readPaypalStatement(text);

		if (paypalEntries) {
			for (const entry of paypalEntries) paypal.set(entry.id, entry);

			continue;
		}

		if (/\.pdf$/i.test(name)) continue;

		const venmoEntries = readVenmoStatement(text);

		if (venmoEntries) {
			for (const entry of venmoEntries) venmo.set(entry.id, entry);

			continue;
		}

		const { headers, records } = isHtml(text) ? parseHtmlTable(text) : parseCsvRecords(text);

		if (isBettermentActivity(headers)) {
			for (const entry of readBettermentActivity(records)) investments.set(entry.id, entry);

			continue;
		}

		if (isHsaHistory(headers)) {
			for (const entry of readHsaHistory(records)) investments.set(entry.id, entry);

			continue;
		}

		if (isHsaStatement(headers)) {
			for (const entry of readHsaStatement(records, name)) investments.set(entry.id, entry);

			continue;
		}

		if (isPlanHistory(headers)) {
			for (const entry of readPlanHistory(records)) investments.set(entry.id, entry);

			continue;
		}

		if (isAmazon(headers)) {
			for (const item of readAmazon(records)) amazon.set(`${item.order}|${item.asin}|${item.item}`, item);

			continue;
		}

		const account = name.replace(/\.csv$/i, '').replace(/[-_ ]?\d{4}(-\d{2})?(-\d{2})?$/, '');
		const seen = new Map();

		for (const transaction of readBank(headers, records, account)) {
			const key = [
				transaction.account,
				transaction.date,
				transaction.amount.toFixed(2),
				transaction.original ?? transaction.payee,
			].join('|');
			const occurrence = seen.get(key) ?? 0;
			const id = `${Bun.hash(key).toString(36)}-${occurrence}`;

			seen.set(key, occurrence + 1);

			if (!kept.has(id)) kept.set(id, { id, ...transaction });
		}
	}

	for (const item of joinEbay(ebayPurchases, ebayPayments)) receipts.set(`${item.order}|${item.item}`, item);

	return {
		transactions: [...kept.values()].sort((a, b) => a.date.localeCompare(b.date)),
		amazon: [...amazon.values()].sort((a, b) => a.date.localeCompare(b.date)),
		investments: [...investments.values()].sort((a, b) => a.date.localeCompare(b.date)),
		venmo: [...venmo.values()].sort((a, b) => a.date.localeCompare(b.date)),
		paystubs: [...paystubs.values()].sort((a, b) => a.date.localeCompare(b.date)),
		paypal: [...paypal.values()].sort((a, b) => a.date.localeCompare(b.date)),
		receipts: [...receipts].map(([key, item]) => ({ key, ...item })).sort((a, b) => a.date.localeCompare(b.date)),
	};
};
