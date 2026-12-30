import { describe, expect, test } from 'bun:test';

import { suggestCategory } from './suggest';

describe('suggestCategory', () => {
	test('reads what a name usually means', () => {
		expect(suggestCategory('Valley Farm and Fence')).toMatchObject({ category: 'Home' });
		expect(suggestCategory('Bayside Refuse Remova Elm Ave')).toMatchObject({ category: 'Utilities' });
		expect(suggestCategory('Sunny Reptile E Ave Springfield')).toMatchObject({ category: 'Pets' });
		expect(suggestCategory('El Sol Tequila Inc Maple Way')).toMatchObject({ category: 'Eating out' });
		expect(suggestCategory('Import Engines Spri 100th St')).toMatchObject({ category: 'Car' });
	});

	test('or what places sharing a distinctive word were filed as', () => {
		const ledger = [
			{ payee: 'Greenbasket Supermarkets 12', amount: -50, category: 'Groceries' },
			{ payee: 'Greenbasket Supermarkets 40', amount: -20, category: 'Groceries' },
		];

		expect(suggestCategory('Greenbasket Anytown', ledger)).toMatchObject({ category: 'Groceries' });
		expect(suggestCategory('Zzyzx Holdings', ledger)).toBeNull();
	});
});

describe('suggestCategory slips', () => {
	test('reads whole words, a vet as pets, and never an address', () => {
		expect(suggestCategory('Nora Finch 12th Ave W Suite')).toBeNull();
		expect(suggestCategory('Anytown Cat Clinic 100 North Elm')).toMatchObject({ category: 'Pets' });
		expect(suggestCategory('Lic & Reg Springfield')).toMatchObject({ category: 'Car' });
		expect(
			suggestCategory('Main Street Mart Springfield', [
				{ payee: 'Main Street Diner', amount: -9, category: 'Eating out' },
				{ payee: 'Main Street Diner', amount: -9, category: 'Eating out' },
			]),
		).toBeNull();
	});
});
