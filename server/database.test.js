import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, describe, expect, it } from 'bun:test';

import { budgetFromDatabase, importFolder, moveRecipesUnderNeeds, openBudgetDatabase } from './database';

const dir = await mkdtemp(path.join(os.tmpdir(), 'budget-visualizer-'));
const exports = path.join(dir, 'transactions');

afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the database', async () => {
	const { db, stores } = await openBudgetDatabase(path.join(dir, 'budget.json'));

	it('gives the plan back in the shape the summaries read', async () => {
		await stores.income.create({ name: 'Paycheck', amount: 2600, when: '15th' });
		await stores.lines.create({ name: 'Power', group: 'Bills', amount: 650, when: '19th (650-800 w) (240 s)' });
		await stores.lines.create({ name: 'Groceries', group: 'Regular Costs', amount: 1100 });
		await stores.lines.create({
			name: 'Prime',
			group: 'Bills',
			amount: 15,
			when: 'End of Year',
			charge: 140,
			chargeEvery: 12,
		});

		const budget = budgetFromDatabase(stores);

		expect(budget.income).toMatchObject([{ name: 'Paycheck', amount: 2600, day: 15 }]);
		expect(budget.groups.map(group => [group.id, group.items.map(item => item.name)])).toEqual([
			['bills', ['Power', 'Prime']],
			['regular', ['Groceries']],
		]);
		expect(budget.groups[0].items[0]).toMatchObject({ day: 19, seasons: { winter: [650, 800], summer: [240] } });
		expect(budget.groups[0].items[1]).toMatchObject({
			date: { month: 12, day: 31 },
			charge: { amount: 140, every: 12 },
		});
	});

	it('moves a recipe that carried its store side under a need of its own, once', async () => {
		db.data.recipes.old = { id: 'old', name: 'Mac kits', replaces: 'Boxed mac', store: 12, storeServings: 30, match: ['MAC & CHEESE'], makes: 12 };

		await moveRecipesUnderNeeds(stores);
		await moveRecipesUnderNeeds(stores);

		const [need] = stores.needs.list();

		expect(stores.needs.list()).toHaveLength(1);
		expect(need).toMatchObject({ name: 'Boxed mac', unit: 'serving' });
		expect(stores.products.list()).toMatchObject([{ name: 'Boxed mac', price: 12, servings: 30, match: ['MAC & CHEESE'], need: need.id }]);
		expect(stores.recipes.list()[0]).toMatchObject({ need: need.id, makes: 12 });
	});

	it('imports an export once, and adds only what is new from an overlapping one', async () => {
		await Bun.write(
			path.join(exports, 'checking.csv'),
			'Date,Description,Amount\n11/01/2026,RENT,-1800\n11/02/2026,COFFEE,-4.50\n',
		);

		expect((await importFolder(db, exports)).added).toBe(2);
		expect((await importFolder(db, exports)).files).toEqual([]);

		await writeFile(
			path.join(exports, 'checking-2026-12.csv'),
			'Date,Description,Amount\n11/02/2026,COFFEE,-4.50\n11/03/2026,GAS,-40\n',
		);

		expect((await importFolder(db, exports)).added).toBe(1);
		expect(Object.keys(db.data.transactions)).toHaveLength(3);
	});
});
