#!/usr/bin/env bun
// A made-up household to look around with: the example budget, and thirty months of invented bank transactions up to
// today, in data/example/. Usage: bun scripts/seedExample.js

import { existsSync } from 'fs';
import { mkdir } from 'fs/promises';
import path from 'path';

import { openBudgetDatabase } from '../server/database';

const data = path.join(import.meta.dir, '..', 'data');
const folder = path.join(data, 'example');
const databasePath = path.join(folder, 'budget.json');
const transactionsPath = path.join(folder, 'transactions');

if (existsSync(folder)) {
	console.error('data/example is already there: remove it to make a new one');
	process.exit(1);
}

await mkdir(transactionsPath, { recursive: true });

const seeded = Bun.spawnSync(
	[process.execPath, path.join(import.meta.dir, 'seedFromMarkdown.js'), path.join(data, 'budget.example.md'), databasePath],
	{ stdout: 'inherit', stderr: 'inherit' },
);

if (!seeded.success) process.exit(1);

// The same numbers every run
let state = 7;
const random = () => {
	state = (state * 48271) % 2147483647;

	return state / 2147483647;
};
const between = (low, high) => low + random() * (high - low);
const pick = list => list[Math.floor(random() * list.length)];

const MONTHS = 30;
const today = new Date();
const rows = [];

const add = (date, payee, amount, parent, category, original = payee.toUpperCase()) => {
	if (date > today) return;

	const day = `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;

	rows.push({
		date,
		cells: [day, payee, original, Math.abs(amount).toFixed(2), amount < 0 ? 'Debit' : 'Credit', parent, category, '1234 * Checking', '', '', 'false'],
	});
};

const OFTEN = [
	{ places: ['Corner Market', 'Greenbasket'], times: 7, low: 45, high: 150, parent: 'Food & Dining', category: 'Groceries' },
	{ places: ['Noodle House', 'Taco Cart', 'Slice Pizza'], times: 6, low: 14, high: 52, parent: 'Food & Dining', category: 'Restaurants' },
	{ places: ['Fuel Stop'], times: 4, low: 32, high: 48, parent: 'Auto & Transport', category: 'Gas' },
	{ places: ['Pet Pantry'], times: 1, low: 35, high: 62, parent: 'Pets', category: 'Pet Food & Supplies' },
	{ places: ['Everything Store', 'Home Goods Depot', 'Thread & Co'], times: 5, low: 15, high: 110, parent: 'Shopping', category: 'Shopping' },
];

for (let back = MONTHS - 1; back >= 0; back--) {
	const on = day => new Date(today.getFullYear(), today.getMonth() - back, day);
	const month = on(1).getMonth();
	const winter = [10, 11, 0, 1, 2].includes(month);
	const raised = back < 14;

	add(on(1), 'Maple Court Rent', back < 18 ? -1800 : -1700, 'Home', 'Mortgage & Rent');
	add(on(1), 'Side Gig', between(250, 550), 'Income', 'Income');
	add(on(8), 'Tunebox Music', back < 5 ? -11.99 : -9.99, 'Entertainment', 'Music');
	add(on(12), 'Bluebird Phone', -80, 'Bills & Utilities', 'Mobile Phone');
	add(on(15), 'Acme Payroll', raised ? 2600 : 2450, 'Income', 'Paycheck');
	add(on(18), 'Student Loan Servicer', -210, 'Education', 'Student Loan');
	add(on(20), 'Valley Power', -(winter ? between(160, 205) : between(80, 105)), 'Bills & Utilities', 'Power');
	add(on(22), 'Roadway Car Loan', -298, 'Auto & Transport', 'Auto Payment');
	add(on(25), 'Swift Internet', -70, 'Bills & Utilities', 'Internet');
	add(on(28), 'Acme Payroll', raised ? 2600 : 2450, 'Income', 'Paycheck');

	if (month === 0 || month === 6) add(on(27), 'Steady Car Insurance', -660, 'Auto & Transport', 'Auto Insurance');

	if (month === 2) add(on(3), 'Domain Registrar', -20, 'Bills & Utilities', 'Domain Names');

	if (month === 5) add(on(16), 'Lakeside Cabins', -between(600, 800), 'Travel', 'Hotel');

	if (month === 9) add(on(9), 'Tire Barn', -between(380, 520), 'Auto & Transport', 'Service & Parts');

	if (back % 2 === 0) add(on(10), 'Zelle Transfer', -between(20, 90), 'Transfer', 'Transfer', 'Transfer Withdrawal - Zelle To KIM DOE');

	if (back % 5 === 0) add(on(19), 'Zelle Transfer', between(40, 120), 'Transfer', 'Transfer', 'Transfer Deposit - Zelle From KIM DOE');

	for (const { places, times, low, high, parent, category } of OFTEN) {
		const festive = month === 11 && category === 'Shopping' ? 1.6 : 1;

		for (let time = 0; time < times; time++)
			add(on(1 + Math.floor(random() * 28)), pick(places), -between(low, high) * festive, parent, category);
	}

	// Something for Review to find: the same charge twice, a fee, a first visit that cost a lot
	if (back === 1) {
		add(on(5), 'Tire Barn', -148.5, 'Auto & Transport', 'Service & Parts');
		add(on(6), 'Tire Barn', -148.5, 'Auto & Transport', 'Service & Parts');
		add(on(14), 'Overdraft Fee', -30, 'Fees & Charges', 'Banking Fee');
		add(on(21), 'Lantern Electronics', -389, 'Shopping', 'Electronics & Software');
	}
}

rows.sort((a, b) => a.date - b.date);

const header = 'Date,Description,Original Description,Amount,Type,Parent Category,Category,Account,Tags,Memo,Pending';

await Bun.write(path.join(transactionsPath, 'example.csv'), `${[header, ...rows.map(row => row.cells.join(','))].join('\n')}\n`);

const { stores } = await openBudgetDatabase(databasePath);
const MATCHES = {
	Shopping: ['Shopping', 'Electronics & Software'],
	'Eating Out': ['Restaurants'],
	Gas: ['Gas'],
	'Pet Food': ['Pet Food & Supplies'],
};

for (const line of stores.lines.list())
	if (MATCHES[line.name]) await stores.lines.update({ id: line.id, update: { match: MATCHES[line.name] } });

for (const line of stores.income.list())
	if (line.name === 'Paycheck') await stores.income.update({ id: line.id, update: { match: ['Paycheck'] } });

for (const [name, payment, when] of [['Student Loan', 210, '18th'], ['Car Loan', 298, '22nd']])
	await stores.lines.create({ name, group: 'Bills', amount: payment, when });

const monthFrom = ahead => {
	const date = new Date(today.getFullYear(), today.getMonth() + ahead, 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

await stores.events.create({ name: 'Raise at work', date: monthFrom(-13), kind: 'Job', monthly: -300, likely: 'expected' });
await stores.events.create({ name: 'New laptop', date: monthFrom(3), kind: 'Home', cost: 1100, likely: 'expected' });
await stores.events.create({ name: 'A puppy', date: monthFrom(7), kind: 'Pet', cost: 400, monthly: 60, likely: 'maybe' });

console.log(`Made ${rows.length} transactions. To see them:

  bun start --database data/example/budget.json --transactions data/example/transactions`);
process.exit(0);
