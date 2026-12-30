import { describe, expect, test } from 'bun:test';

import { readCostcoReceipt } from './costco';

const receipt = [
	'                  SPRINGFIELD #100',
	'               10000000000000000000001',
	'Member',
	'E                967892 MOZZARELLA       9.99 N',
	'                 1796258 DA TW BLNKT     20.00 Y',
	'                 379997 /1796258          5.00-',
	'2 @ 15.00',
	'                 1851476 CAT EXCAV RC    30.00 Y',
	'F                355400 KS IBU 2X500     10.00 Y',
	'E                2       WHOLE MILK       6.01 N',
	'                       SUBTOTAL        71.00',
	'                       TAX              5.50',
	'               ****    TOTAL           76.50',
	'APPROVED - PURCHASE',
	'05/05/2026 12:00 100 1 200 10',
	'     Whse: 100    Trm: 1',
].join('\n');

describe('readCostcoReceipt', () => {
	const items = readCostcoReceipt(receipt);

	test('reads each item after its savings, with its share of the tax, adding up to the total', () => {
		expect(items.map(item => [item.item, item.total, item.category])).toEqual([
			['MOZZARELLA', 9.99, 'Groceries'],
			['DA TW BLNKT', 16.5, 'Home'],
			['CAT EXCAV RC', 33, 'Pets'],
			['KS IBU 2X500', 11, 'Health'],
			['WHOLE MILK', 6.01, 'Groceries'],
		]);
		expect(items.reduce((sum, item) => sum + item.total, 0)).toBeCloseTo(76.5, 2);
		expect(items[0]).toMatchObject({ date: '2026-05-05', store: 'Costco', order: 'costco-10000000000000000000001' });
	});

	test('reads a fuel receipt as gas', () => {
		const fuel = readCostcoReceipt(
			'Costco Springfield\nInvoice#   12345\nDate:   11/05/25\nPump   Gallons   Price\nTotal Sale   $40.25\nApproved\nKirkland Signature Fuel',
		);

		expect(fuel).toEqual([expect.objectContaining({ date: '2025-11-05', total: 40.25, category: 'Gas' })]);
	});

	test('is null for anything else', () => {
		expect(readCostcoReceipt('EARNINGS STATEMENT')).toBeNull();
	});
});
