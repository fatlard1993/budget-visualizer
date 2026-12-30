#!/usr/bin/env bun
// One-time move of a markdown budget (income, bills and costs tables, debts, accounts, rules) into the database.
// Usage: bun scripts/seedFromMarkdown.js <budget.md> [database.json]; refuses a database whose plan isn't empty

import path from 'path';

import { openBudgetDatabase } from '../server/database';
import { readBudget } from '../server/budget/readBudget';

const [markdownPath, databasePath = path.join(import.meta.dir, '..', 'data', 'budget.json')] = process.argv.slice(2);

if (!markdownPath) {
	console.error('Usage: bun scripts/seedFromMarkdown.js <budget.md> [database.json]');
	process.exit(1);
}

const budget = readBudget(await Bun.file(markdownPath).text());
const { stores } = await openBudgetDatabase(databasePath);
const planned = ['income', 'lines', 'accounts', 'debts', 'rules'].filter(name => stores[name].list().length);

if (planned.length) {
	console.error(`The database already has ${planned.join(', ')}: nothing was copied`);
	process.exit(1);
}

for (const { name, amount, when } of budget.income) await stores.income.create({ name, amount, when });

for (const group of budget.groups) {
	for (const item of group.items) {
		await stores.lines.create({
			name: item.name,
			group: group.name,
			amount: item.amount,
			when: item.when,
			charge: item.charge?.amount,
			chargeEvery: item.charge?.every,
			chargeNote: item.charge?.label,
			autopay: item.autopay,
			note: item.note,
		});
	}
}

for (const { row: _row, ...account } of budget.accounts) await stores.accounts.create(account);

for (const { row: _row, ...debt } of budget.debts) await stores.debts.create(debt);

for (const rule of budget.rules) await stores.rules.create(rule);

console.log(
	`Copied ${budget.income.length} income lines, ${budget.groups.reduce((total, group) => total + group.items.length, 0)} budget lines, ${budget.accounts.length} accounts, ${budget.debts.length} debts and ${budget.rules.length} rules into ${databasePath}`,
);
