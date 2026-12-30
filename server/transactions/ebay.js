// eBay's own reports from "Download your data": the purchase history names each item bought and from whom, the payment
// report what each order really charged the card (shipping and tax in). Joined, each payment becomes a receipt whose
// items share its total by what each cost, so a card charge to eBay says what it bought

import { parseHtmlTable } from './htmlTable';

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const DAY = 86_400_000;

const purchaseDay = text => {
	const [, month, day, year] = String(text).match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/) ?? [];

	return month ? `${year}-${String(MONTHS[month]).padStart(2, '0')}-${day.padStart(2, '0')}` : null;
};

const number = text => Number(String(text ?? '').replace(/[^0-9.-]/g, '')) || 0;
const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / DAY);
const hasAll = names => cells => names.every(name => cells.includes(name));

const PURCHASE_HEADERS = ['Purchase Date', 'Listing Title', 'Total Price', 'Seller Name'];
const PAYMENT_HEADERS = ['Transaction Id', 'Seller Name', 'Transaction Date', 'Total Transaction Amount'];

/** The items bought, from purchaseHistory.html, or null when the file isn't it */
export const readEbayPurchases = text => {
	if (!/Purchase History/.test(text) || !/Listing Title/.test(text)) return null;

	const { records } = parseHtmlTable(text, hasAll(PURCHASE_HEADERS));

	return records
		.map(record => ({
			date: purchaseDay(record['Purchase Date']),
			item: record['Listing Title'],
			cost: number(record['Total Price']) + number(record['Transaction Shipping Fee']),
			currency: record.Currency,
			seller: record['Seller Name'].toLowerCase(),
		}))
		.filter(item => item.date && item.item && item.currency === 'USD');
};

/** What each order charged, from paymentOrderInfo.html, or null when the file isn't it */
export const readEbayPayments = text => {
	if (!/Transaction History/.test(text) || !/Total Transaction Amount/.test(text)) return null;

	const { records } = parseHtmlTable(text, hasAll(PAYMENT_HEADERS));

	return records
		.filter(record => /payment/i.test(record['Transaction Type']) && record.Currency === 'USD')
		.map(record => ({
			id: record['Transaction Id'],
			date: String(record['Transaction Date']).slice(0, 10),
			total: number(record['Total Transaction Amount']),
			seller: record['Seller Name'].toLowerCase(),
		}))
		.filter(payment => payment.id && payment.total > 0);
};

/**
 * Each payment with the items bought from that seller in the days around it, its total shared among them by what each
 * cost; a payment no item matches is left out, since it can't say what it bought
 * @returns {{ order: string, date: string, item: string, total: number, store: string }[]}
 */
export const joinEbay = (purchases, payments) => {
	const used = new Set();
	const receipts = [];

	for (const payment of [...payments].sort((a, b) => a.date.localeCompare(b.date))) {
		const items = purchases.filter(
			(item, index) =>
				!used.has(index) && item.seller === payment.seller && Math.abs(daysBetween(item.date, payment.date)) <= 2,
		);

		if (!items.length) continue;

		for (const item of items) used.add(purchases.indexOf(item));

		const cost = items.reduce((total, item) => total + item.cost, 0);
		let left = payment.total;

		items.forEach((item, index) => {
			// The last item takes what rounding leaves, so the receipt adds up to the charge exactly
			const total = index === items.length - 1 ? left : Math.round((cost ? (payment.total * item.cost) / cost : payment.total / items.length) * 100) / 100;

			left = Math.round((left - total) * 100) / 100;
			receipts.push({ order: `ebay-${payment.id}`, date: payment.date, item: item.item, total, store: 'eBay' });
		});
	}

	return receipts;
};
