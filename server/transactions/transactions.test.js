import { describe, expect, it, test } from 'bun:test';

import { readBudget } from '../budget/readBudget';

import { payeeKey } from '../../shared/payee';
import { compileRules, lineFor, sortAmazon } from './categorize';
import { parseCsv } from './csv';
import { parseAmount, parseDate, readTransactions } from './readTransactions';

describe('parseCsv', () => {
	it('keeps commas, quotes and newlines inside quoted cells', () => {
		expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\r\n')).toEqual([
			['a', 'b'],
			['x, y', 'say "hi"\nthere'],
		]);
	});
});

describe('reading values', () => {
	it.each([
		['11/10/2026', '2026-11-10'],
		['1/5/26', '2026-01-05'],
		['2026-11-10T08:00:00Z', '2026-11-10'],
		['Nov 10, 2026', '2026-11-10'],
	])('reads the date %p', (text, expected) => {
		expect(parseDate(text)).toBe(expected);
	});

	it.each([
		['$1,234.56', 1234.56],
		['-12.34', -12.34],
		['(12.34)', -12.34],
		['', undefined],
	])('reads the amount %p', (text, expected) => {
		expect(parseAmount(text)).toBe(expected);
	});
});

describe('readTransactions', () => {
	const checking =
		'Date,Description,Amount\n11/01/2026,MORTGAGE CO,-3800.00\n11/06/2026,YOUTUBE MUSIC,-25.00\n11/06/2026,COFFEE,-4.50\n11/06/2026,COFFEE,-4.50\n';
	const later =
		'Date,Description,Amount\n11/06/2026,COFFEE,-4.50\n11/06/2026,COFFEE,-4.50\n11/14/2026,PHONE CO,-190.00\n';

	it('merges overlapping exports without doubling, keeping real same-day repeats', () => {
		const { transactions } = readTransactions([
			{ name: 'checking-2026-11.csv', text: checking },
			{ name: 'checking-2026-12.csv', text: later },
		]);

		expect(transactions.map(transaction => transaction.payee)).toEqual([
			'MORTGAGE CO',
			'YOUTUBE MUSIC',
			'COFFEE',
			'COFFEE',
			'PHONE CO',
		]);
		expect(transactions[0]).toMatchObject({ date: '2026-11-01', amount: -3800, account: 'checking' });
		expect(new Set(transactions.map(transaction => transaction.id)).size).toBe(5);
	});

	it("reads BECU's Money Manager export: a Debit type is money out, pending lines wait", () => {
		const text =
			'Date,Description,Original Description,Amount,Type,Parent Category,Category,Account,Tags,Memo,Pending\n' +
			'11/11/26,Pending Coffee,PENDING - SQ *COFFEE,6.6,Debit,Food & Dining,Coffee Shops,4321 * Checking,,,true\n' +
			'10/1/14,Payroll,External Deposit - ACME   PAYROLL,1000.25,Credit,Income,Paycheck,4321 * Checking,,,false\n' +
			'10/2/14,Netflix,NETFLIX.COM   CA,7.99,Debit,Entertainment,Movies & DVDs,1234 * Visa Credit Card,,,false\n';
		const { transactions } = readTransactions([{ name: 'transactions.csv', text }]);

		expect(transactions).toHaveLength(2);
		expect(transactions[1]).toMatchObject({
			date: '2014-10-02',
			payee: 'Netflix',
			original: 'NETFLIX.COM CA',
			amount: -7.99,
			account: '1234 Visa Credit Card',
			category: 'Movies & DVDs',
			parentCategory: 'Entertainment',
		});
		expect(transactions[0].amount).toBe(1000.25);
	});

	it('reads separate debit and credit columns', () => {
		const { transactions } = readTransactions([
			{
				name: 'savings.csv',
				text: 'Posted Date,Payee,Debit,Credit\n2026-11-15,PAYROLL,,3470.00\n2026-11-16,TRANSFER,500.00,\n',
			},
		]);

		expect(transactions.map(transaction => transaction.amount)).toEqual([3470, -500]);
	});

	it('reads Amazon order history as items, leaving cancelled ones out', () => {
		const text =
			'Order ID,Order Date,Product Name,Quantity,Unit Price,Total Owed,ASIN,Order Status\n' +
			'111-1,2026-10-03T12:00:00Z,"Cat Litter, 40 lb",1,15.99,17.27,B01,Closed\n' +
			'111-2,2026-10-09T12:00:00Z,Toy,1,9.99,10.79,B02,Cancelled\n';
		const { amazon, transactions } = readTransactions([{ name: 'Retail.OrderHistory.1.csv', text }]);

		expect(transactions).toEqual([]);
		expect(amazon).toEqual([
			{ order: '111-1', date: '2026-10-03', item: 'Cat Litter, 40 lb', quantity: 1, total: 17.27, asin: 'B01' },
		]);
	});
});

describe('payeeKey', () => {
	it.each([
		['NETFLIX.COM 866-579-7172 CA', 'netflix'],
		['Netflix.com 12/03', 'netflix'],
		['POS DEBIT YOUTUBE MUSIC 650-253-0000', 'youtube music'],
		['SQ *CORNER CUP COFFEE 1234', 'sq corner cup'],
	])('reads %p as %p', (description, expected) => {
		expect(payeeKey(description)).toBe(expected);
	});
});

describe('sorting Amazon into lines', () => {
	const rules = [
		{ keywords: ['litter', 'cat food'], line: 'Cat Food & Liter' },
		{ keywords: ['rat', 'mice'], line: 'Snake Food' },
	];
	const items = [
		{ date: '2026-07-04', item: 'Cat Litter 40 lb', total: 18 },
		{ date: '2026-09-03', item: 'Cat Litter 40 lb', total: 18 },
		{ date: '2026-10-09', item: 'Frozen Rats, 10 count', total: 30 },
		{ date: '2026-11-02', item: 'Decorative Pillow', total: 24 },
		{ date: '2026-11-12', item: 'Decorative Pillow', total: 24 },
		{ date: '2026-11-15', item: 'Purina Cat Food 16 lb', total: 42 },
	];

	it('matches a keyword at the start of a word only', () => {
		const compiled = compileRules(rules);

		expect(lineFor('Frozen Rats, 10 count', compiled)).toBe('Snake Food');
		expect(lineFor('Decorative Pillow', compiled)).toBeUndefined();
	});

	it('averages each line over the last three months and lists what no rule sorted', () => {
		const sorted = sortAmazon(items, rules);

		expect(sorted.lines).toEqual([
			{ line: 'Cat Food & Liter', monthly: 20 },
			{ line: 'Snake Food', monthly: 10 },
		]);
		expect(sorted.unsortedMonthly).toBe(16);
		expect(sorted.unsorted).toEqual([{ item: 'Decorative Pillow', count: 2, total: 48 }]);
	});

	it('reads the rules table, keywords split on commas', () => {
		const { rules: read } = readBudget(
			'## Rules\n| Match | Line |\n|-|-|\n| litter, cat food | Cat Food & Liter |\n| | Nothing |',
		);

		expect(read).toEqual([{ keywords: ['litter', 'cat food'], line: 'Cat Food & Liter' }]);
	});
});

describe('payeeKey through an app store', () => {
	test('reads the same with and without the billing address', () => {
		expect(payeeKey('Google Chatgpt Mountain View')).toBe(payeeKey('Google Chatgpt'));
		expect(payeeKey('Google Calm Meditation Amphitheatre Pkwy')).toBe('google calm meditation');
	});
});
