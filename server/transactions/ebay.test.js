import { describe, expect, test } from 'bun:test';

import { joinEbay, readEbayPayments, readEbayPurchases } from './ebay';

const table = (title, headers, rows) =>
	`<html><body><h1>${title}</h1><table><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr>${rows
		// eBay closes its rows without opening them
		.map(row => `${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`)
		.join('')}</table></body></html>`;

const purchases = table(
	'Purchase History',
	['Purchase Date', 'Item Id', 'Listing Title', 'Individual Price', 'Quantity', 'Transaction Shipping Fee', 'Total Price', 'Currency', 'Seller Name'],
	[
		['Jun 22, 2026 10:50 AM', '1', 'Washer drain pump', '20.00', '1', '5.00', '20.00', 'USD', 'PartsCo'],
		['Jun 22, 2026 10:51 AM', '2', 'Pump gasket', '5.00', '1', '0.00', '5.00', 'USD', 'partsco'],
		['Mar 16, 2015 12:00 AM', '3', 'Charger board', '0.99', '5', '0.00', '4.95', 'CAD', 'tomtom'],
	],
);
const payments = table(
	'Transaction History',
	['Transaction Id', 'Seller Name', 'Transaction Date', 'Total Transaction Amount', 'Transaction Type', 'Transaction Amount', 'Currency', 'Payment Method'],
	[
		['77', 'partsco', '2026-06-22 10:53:22', '32.70', 'Payment', '32.70', 'USD', 'CC'],
		['78', 'nobody', '2026-06-01 09:00:00', '10.00', 'Payment', '10.00', 'USD', 'CC'],
	],
);

describe('eBay reports', () => {
	test('reads the items bought in dollars and the payments made', () => {
		expect(readEbayPurchases(purchases).map(item => [item.date, item.item, item.cost, item.seller])).toEqual([
			['2026-06-22', 'Washer drain pump', 25, 'partsco'],
			['2026-06-22', 'Pump gasket', 5, 'partsco'],
		]);
		expect(readEbayPayments(payments).map(payment => [payment.id, payment.date, payment.total])).toEqual([
			['77', '2026-06-22', 32.7],
			['78', '2026-06-01', 10],
		]);
		expect(readEbayPurchases(payments)).toBeNull();
	});

	test('shares each payment among its seller\'s items by what each cost, adding up to the charge', () => {
		const receipts = joinEbay(readEbayPurchases(purchases), readEbayPayments(payments));

		expect(receipts.map(item => [item.order, item.item, item.total])).toEqual([
			['ebay-77', 'Washer drain pump', 27.25],
			['ebay-77', 'Pump gasket', 5.45],
		]);
	});
});
