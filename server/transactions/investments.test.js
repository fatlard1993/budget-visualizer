import { describe, expect, it } from 'bun:test';

import { summarizeInvestments } from './investments';
import { readTransactions } from './readTransactions';

const header =
	'﻿Date,Plan name,Plan number,Transaction type,Transaction description,Investment,Source,Contributed by,Shares/units,Amount\n';
const rows = [
	'1/10/2022,ACME,123,Balance Forward,Balance Forward,TARGET 2050,EMPLOYEE DEFERRAL,You,50,1500',
	'1/10/2022,ACME,123,Contribution,Contributions: Employee,TARGET 2050,EMPLOYEE DEFERRAL,You,12.9,400',
	'1/10/2022,ACME,123,Contribution,Contributions: Employer,TARGET 2050,MATCH - SAFE HARBOR,Employer,5.7,200',
	'2/7/2022,ACME,123,Fees,RECORDKEEPING FEE,TARGET 2050,EMPLOYEE DEFERRAL,You,-0.007,-0.25',
	'3/15/2022,ACME,123,Contribution,Contributions: Employee,TARGET 2050,ROTH DEFERRAL,You,2,60',
	'3/30/2022,ACME,123,Dividend,Dividend,TARGET 2050,EMPLOYEE DEFERRAL,You,1,30',
	'4/1/2022,ACME,123,Exchange Out,Exchanges,TARGET 2050,EMPLOYEE DEFERRAL,You,-10,-300',
	'4/1/2022,ACME,123,Exchange In,Exchanges,NASDAQ INDEX,EMPLOYEE DEFERRAL,You,3,300',
];

describe('Fidelity plan history', () => {
	const { investments, transactions } = readTransactions([
		{ name: 'transactionHistory-20261111.csv', text: header + rows.join('\n') },
	]);

	it('is read apart from spending, each row with a stable id', () => {
		expect(transactions).toEqual([]);
		expect(investments).toHaveLength(8);
		expect(investments[1]).toMatchObject({
			date: '2022-01-10',
			plan: 'ACME 123',
			type: 'Contribution',
			source: 'EMPLOYEE DEFERRAL',
			shares: 12.9,
			amount: 400,
		});
		expect(new Set(investments.map(entry => entry.id)).size).toBe(8);
	});

	it('adds up what you and your employer put in, dividends, fees and holdings', () => {
		const [plan] = summarizeInvestments(investments, new Date(2022, 3, 10));

		expect(plan).toMatchObject({
			plan: 'ACME 123',
			you: 460,
			roth: 60,
			employer: 200,
			dividends: 30,
			fees: -0.25,
			carriedIn: 1500,
			lastContribution: '2022-03-15',
			stopped: false,
		});
		expect(plan.byYear).toEqual([{ year: '2022', you: 460, employer: 200 }]);
		expect(plan.holdings.map(holding => holding.investment)).toEqual(['TARGET 2050', 'NASDAQ INDEX']);
	});

	it('says when contributions have stopped', () => {
		expect(summarizeInvestments(investments, new Date(2022, 6, 1))[0].stopped).toBe(true);
	});
});

describe('HSA history saved as an HTML table', () => {
	const html =
		'<style> .text { } </style> <table><tr><td colspan=5><b>Completed Transactions</b></td></tr>' +
		'<tr><td><b>Date</b></td><td><b>Transaction</b></td><td><b>Amount</b></td><td><b>HSA Cash Balance</b></td><td><b>Attachments</b></td></tr>' +
		'<tr><td>10/31/2026</td><td>Interest for Oct-26</td><td>$3.00</td><td>$5,003.00</td><td><div></div></td></tr>' +
		'<tr><td>10/2/2026</td><td>Main St Drug, Anytown, WA (Card Transaction ID: abc)</td><td>($20.50)</td><td>$5,000.00</td><td></td></tr>' +
		'<tr><td>3/1/2022</td><td>Employee Contribution (Tax year: 2022) (Tax year: 2022)</td><td>$100.00</td><td>$340.00</td><td></td></tr>' +
		'<tr><td>3/1/2022</td><td>Employer Contribution (Tax year: 2022)</td><td>$40.00</td><td>$240.00</td><td></td></tr>' +
		'</table>';
	const { investments } = readTransactions([{ name: 'TransactionHistory.xls', text: html }]);

	it('reads contributions, interest and card spending, with the words cleaned', () => {
		expect(investments.map(entry => [entry.type, entry.description, entry.amount, entry.by])).toEqual([
			['Contribution', 'Employee Contribution', 100, 'You'],
			['Contribution', 'Employer Contribution', 40, 'Employer'],
			['Spending', 'Main St Drug, Anytown, WA', -20.5, 'You'],
			['Interest', 'Interest for Oct-26', 3, 'You'],
		]);
	});

	it('knows its balance now, from the newest line', () => {
		const [hsa] = summarizeInvestments(investments, new Date(2026, 10, 1));

		expect(hsa).toMatchObject({
			plan: 'HSA',
			you: 100,
			employer: 40,
			interest: 3,
			spent: -20.5,
			balance: 5003,
			holdings: [],
		});
	});
});

describe('Betterment activity', () => {
	const text =
		'Date,Account,Description,Amount,Security,Status\n' +
		'2026-11-06,Retirement - Tax-Coordinated Portfolio - Traditional 401(k) | Acme,Trade Activity,$0.80,FUNDA,\n' +
		'2026-11-06,Retirement - Tax-Coordinated Portfolio - Traditional 401(k) | Acme,Dividend Payment,$0.50,FUNDB,\n' +
		'2026-11-04,Retirement - Tax-Coordinated Portfolio - Traditional 401(k) | Acme,10/30/2026 Payroll Contribution,$400.00,-,\n' +
		'2026-11-05,Retirement - Tax-Coordinated Portfolio - Traditional 401(k) | Acme,Trade Activity,$399.20,FUNDA,\n' +
		'2026-10-02,Retirement - Tax-Coordinated Portfolio - Traditional 401(k) | Acme,Recordkeeping Fee,-$10.00,-,\n';
	const { investments } = readTransactions([{ name: 'activity_csv_export.csv', text }]);

	it('reads contributions, dividends, fees and trades under the employer and account', () => {
		expect(investments.map(entry => [entry.plan, entry.type, entry.amount])).toEqual([
			['Acme Traditional 401(k)', 'Fees', -10],
			['Acme Traditional 401(k)', 'Contribution', 400],
			['Acme Traditional 401(k)', 'Trade', 399.2],
			['Acme Traditional 401(k)', 'Trade', 0.8],
			['Acme Traditional 401(k)', 'Dividend', 0.5],
		]);
	});

	it('counts trades once, and says how many dollars went into each fund', () => {
		const [plan] = summarizeInvestments(investments, new Date(2026, 10, 11));

		expect(plan).toMatchObject({ you: 400, employer: 0, dividends: 0.5, fees: -10, net: 390.5 });
		expect(plan.holdings).toEqual([{ investment: 'FUNDA', shares: 0, invested: 400 }]);
	});
});

describe('an HSA statement', () => {
	it('reads deposits and interest newest first, naming the plan after its file', () => {
		const text = [
			'"Transaction date","Transaction settlement date","Transaction type","Attempted Amount","Final Transaction","Status","Balance","Merchant","Description"',
			'"11/01/2026","11/01/2026","--","$0.05","$0.05","Approved","$400.05",,"Interest accrual for Oct 2026"',
			'"10/31/2026","10/31/2026","Deposit","$150","$150","Approved","$400",,"Pre-tax contribution for 10/31/2026"',
			'"10/16/2026","10/16/2026","Deposit","$250","$250","Approved","$250",,"Pre-tax contribution for 10/16/2026"',
		].join('\n');
		const { investments } = readTransactions([{ name: 'acme-hsa.csv', text }]);
		const [plan] = summarizeInvestments(investments, new Date(2026, 10, 11));

		expect(investments.map(entry => entry.type).sort()).toEqual(['Contribution', 'Contribution', 'Interest']);
		expect(plan).toMatchObject({ plan: 'Acme HSA', balance: 400.05, you: 400, interest: 0.05 });
	});
});
