#!/usr/bin/env bun

import path from 'path';

import { crudRoutes, devConsole, handleExit, requestMatch, serve, serveApp } from '@vanilla-bean/components/app';
import Argi from 'argi-cli';

import { actuals } from '../shared/actuals';
import { householdNames, householdTransfers } from '../shared/ledger';
import { cardFlow } from '../shared/cardFlow';
import { hsaPayback } from '../shared/hsaPayback';
import { categoryTree, uncategorizedPlaces, withSplits, withTidyCategories } from '../shared/categories';
import { assignSpending } from '../shared/actuals';
import { isTransfer } from '../shared/ledger';
import { applyLabels } from '../shared/labels';
import { payFacts } from '../shared/pay';
import { loadEstimate, powerFacts } from '../shared/power';
import { rentalFacts } from '../shared/rental';
import { withPaypal } from '../shared/paypal';
import { receiptItemTree, withFiledItems, withReceipts } from '../shared/receipts';
import { withVenmo } from '../shared/venmo';

import { summarize } from './budget/summarize';
import { FIELDS, budgetFromDatabase, importFolder, moveRecipesUnderNeeds, openBudgetDatabase } from './database';
import { summarizeInvestments } from './transactions/investments';
import { summarizeLedger } from './transactions/summarizeTransactions';

handleExit();

const dataDir = path.join(import.meta.dir, '..', 'data');

const { options } = new Argi({
	options: {
		database: {
			type: 'string',
			alias: 'd',
			defaultValue: path.join(dataDir, 'budget.json'),
			description: 'Database json file: the plan and every imported transaction',
		},
		transactions: {
			type: 'string',
			alias: 't',
			defaultValue: path.join(dataDir, 'transactions'),
			description: 'Folder of bank and Amazon CSV exports to import',
		},
		port: {
			type: 'number',
			alias: 'p',
			defaultValue: 8034,
		},
		host: {
			type: 'string',
			defaultValue: '127.0.0.1',
			description: 'Address to listen on. There is no login: 0.0.0.0 shows everything to anyone on your network',
		},
	},
});

const { db, stores } = await openBudgetDatabase(options.database);

await moveRecipesUnderNeeds(stores);

const sorted = collection => Object.values(db.data[collection] ?? {}).sort((a, b) => a.date.localeCompare(b.date));

/**
 * Every transaction, oldest first: Venmo payments named from the Venmo statements (and the Venmo balance's own
 * comings and goings added), money moved between the household's own accounts marked as such, and your own labels
 * laid over it all
 */
const ledger = () => {
	const bank = withPaypal(sorted('transactions'), sorted('paypal'));
	const transactions = withVenmo(bank, sorted('venmo'), householdNames(bank, householdTransfers(bank)));
	const household = householdTransfers(transactions);
	// A kid's own savings account: their money, never your income or spending, kept to show what went to them
	const kidAccounts = stores.accounts.list().filter(account => account.owner && account.ends);
	const kidOf = transaction => {
		const number = String(transaction.account ?? '').match(/^\d+/)?.[0];

		return number && kidAccounts.find(account => number.endsWith(String(account.ends)))?.owner;
	};

	const places = stores.places.list();

	return withSplits(
		withReceipts(
			withTidyCategories(
			applyLabels(
			transactions.map(transaction => {
				const kid = kidOf(transaction);

				if (kid) return { ...transaction, household: true, kid };

				return household.has(transaction.id) ? { ...transaction, household: true } : transaction;
			}),
			stores.labels.list(),
		),
				stores.categories.list(),
				places,
			),
			[...sorted('amazon'), ...sorted('receipts')],
			stores.receiptItems.list(),
		),
		places,
	);
};

/** Each budget line's spending month by month over the last two years and this month so far */
const lineHistory = (transactions, lines) => {
	const now = new Date();
	const months = Array.from({ length: 25 }, (_, index) => {
		const date = new Date(now.getFullYear(), now.getMonth() - 24 + index, 1);

		return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
	});
	const spent = transactions.filter(transaction => !isTransfer(transaction) && transaction.date >= `${months[0]}-01`);
	const byLine = assignSpending(spent, lines);

	return {
		months,
		lines: Object.fromEntries(
			lines.map(line => {
				const totals = Object.fromEntries(months.map(month => [month, 0]));

				for (const transaction of byLine.get(line.id) ?? [])
					totals[transaction.date.slice(0, 7)] = (totals[transaction.date.slice(0, 7)] ?? 0) - transaction.amount;

				return [line.id, months.map(month => Math.round(totals[month]))];
			}),
		),
	};
};

// New exports dropped in the folder are picked up on the next load; unchanged files aren't read again
const budgetResponse = async ({ period } = {}) => {
	const imported = await importFolder(db, options.transactions);
	const budget = budgetFromDatabase(stores);
	const transactions = ledger();
	const power = powerFacts(stores.power.list(), transactions);

	return Response.json({
		...summarize(budget),
		transactions: summarizeLedger({ transactions, amazon: sorted('amazon') }, budget),
		retirement: summarizeInvestments(sorted('investments')),
		pay: payFacts(sorted('paystubs'), { accounts: [...new Set(transactions.map(transaction => transaction.account))] }),
		power,
		categoryTree: categoryTree(transactions),
		receiptItems: receiptItemTree(
			withFiledItems([...sorted('amazon'), ...sorted('receipts')], stores.receiptItems.list()).filter(
				item => item.total > 0,
			),
		),
		lineHistory: lineHistory(transactions, stores.lines.list()),
		uncategorized: (places => ({
			count: places.reduce((total, place) => total + place.count, 0),
			total: places.reduce((total, place) => total + place.total, 0),
			placeCount: places.length,
			places: places.slice(0, 60),
		}))(uncategorizedPlaces(transactions)),
		cards: cardFlow(transactions, {
			balances: Object.fromEntries(stores.debts.list().map(debt => [debt.name, Number(debt.balance) || 0])),
		}),
		hsaPayback: hsaPayback(transactions, sorted('investments'), [...sorted('amazon'), ...sorted('receipts')]),
		rentals: [...new Set(stores.tenants.list().map(tenant => tenant.house || 'Little house'))]
			.sort()
			.reverse()
			.map(house =>
				rentalFacts({
					tenants: stores.tenants.list(),
					transactions,
					people: stores.people.list(),
					power,
					house,
					lines: stores.lines.list(),
					loads: loadEstimate(stores.loads.list(), power).rows,
					// Counted from the day the place became yours, when Events has it
					since: stores.events
						.list()
						.filter(event => /^home$/i.test(event.kind ?? '') && /^bought the (place|house|property)/i.test(event.name))
						.map(event => event.date)
						.sort()[0],
				}),
			)
			.filter(Boolean),
		actuals: actuals({ transactions, lines: stores.lines.list(), income: stores.income.list() }, { period }),
		imported,
		plan: Object.fromEntries(Object.keys(FIELDS).map(collection => [collection, stores[collection].list()])),
		source: { updated: new Date().toISOString() },
	});
};

const planRoutes = Object.keys(FIELDS).map(collection =>
	crudRoutes(`/api/${collection}`, stores[collection], { list: true }),
);

await serve({
	port: options.port,
	hostname: options.host,
	router: async request => {
		const budgetRequest = requestMatch('GET', '/api/budget', request);

		if (budgetRequest) return budgetResponse(budgetRequest);

		if (requestMatch('GET', '/api/transactions', request)) {
			await importFolder(db, options.transactions);

			return Response.json(ledger().reverse());
		}

		for (const routes of planRoutes) {
			const response = await routes(request);

			if (response) return response;
		}

		return serveApp(request);
	},
});

devConsole();
