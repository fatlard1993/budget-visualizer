// A Costco receipt's text (pdftotext -layout), from the account's Orders & Purchases: each item with what it cost
// after its instant savings, its share of the tax, and a likely category. Washington doesn't tax food, so an item the
// receipt marks N (not taxed) is groceries; the taxed ones are read from their (shortened) names

import { guessCategory } from '../../shared/receipts';

const MONEY = /([\d,]+\.\d{2})/;

// Costco's shortened names for what isn't food, first match wins
const COSTCO = [
	['Subscriptions', /\b(goldstar|executive|member(ship)?|renew)/i],
	[
		'Alcohol & Bars',
		/(pacifico|modelo|corona|lager|\bipa\b|\bale\b|beer|wine|cabernet|merlot|prosecco|champagne|vodka|whiskey|tequila|\brum\b|seltzer|white ?claw|truly|fremont|deschutes|elysian|rainier|\bbud\b|reuben|coors|michelob)/i,
	],
	// Food Washington taxes anyway: soda, hot and prepared food
	[
		'Groceries',
		/(drpepp|soda|coke|pepsi|sprite|beef|chicken|alfredo|mac & cheese|pizza|jerky|bakery|cookie|candy|chips|gatorade|energy|redbull|monster|lacroix|sw wrap|gyro)/i,
	],
	['Pets', /(\bcat\b|\bdog\b|nylabone|litter|kibble|nutra|purina|\bpet\b|kirkland pet)/i],
	['Kids', /(diaper|wipes|huggies|\bhug\b|pampers|pull ?ups|\btoy|lego|\bkids?\b|baby|bestway|crayola|\d+t-\d+t)/i],
	['Personal Care', /(oral ?b|toothpaste|toothbrush|shampoo|conditioner|razor|gillette|deodorant|lotion|sunscreen)/i],
	[
		'Home',
		/(towel|sheets?|blnkt|blanket|pillow|topper|\brug\b|febreze|filters?|\bmatt|lasko|\bfan\b|frz|bags?|tide|detergent|ahoxi|bounty|charmin|\bbath\b|trustcare|kleenex|klnx|cleaner|\bdish|dawn|cascade|jet-dry|foil|plate|cups|\bscrub|bulb|batter(y|ies)|duracell|33g|sprinkler|showerhead|\bhose)/i,
	],
	['Shopping', /\b(short|legging|tank|shirt|tee|jean|sock|hoodie|jacket|pant|dress|shoe|sandal|boot)s?\b/i],
	['Health', /(vitamin|supplement|advil|tylenol|aleve|zyrtec|claritin|bandage|nexium|\bibu\b|omeprz|tums|olly)/i],
];

/** Health for what the receipt marks F (pharmacy and health-account eligible), groceries for what it doesn't tax */
const categoryOf = (name, taxed, mark) => {
	if (COSTCO[0][1].test(name)) return COSTCO[0][0];

	if (mark === 'F') return 'Health';

	return taxed ? (COSTCO.find(([, pattern]) => pattern.test(name))?.[0] ?? guessCategory(name)) : 'Groceries';
};

/** Whether a document's text is a Costco receipt this can read */
export const isCostcoReceipt = text =>
	/costco|kirkland|whse:/i.test(text) && /APPROVED/i.test(text) && /(TOTAL|Total Sale)/.test(text);

/**
 * One receipt as order items, or null when the text isn't one
 * @param {string} text
 * @returns {{ order: string, date: string, item: string, total: number, category: string, store: string }[] | null}
 */
export const readCostcoReceipt = text => {
	if (!isCostcoReceipt(text)) return null;

	// A fuel receipt: the pump, the gallons, the sale
	if (/Gallons/i.test(text)) {
		const day = text.match(/Date:\s+(\d{2})\/(\d{2})\/(\d{2})/);
		const sale = text.match(/Total Sale\s+\$([\d,]+\.\d{2})/);
		const invoice = text.match(/Invoice#\s+(\d+)/)?.[1];

		if (!day || !sale) return null;

		const date = `20${day[3]}-${day[1]}-${day[2]}`;

		return [
			{
				order: `costco-fuel-${date}-${invoice ?? sale[1]}`,
				date,
				item: 'Fuel',
				total: Number(sale[1].replace(/,/g, '')),
				category: 'Gas',
				store: 'Costco',
			},
		];
	}

	const day = text.match(/(\d{2})\/(\d{2})\/(\d{4}) \d{2}:\d{2}/);
	const total = text.match(/\*{4}\s+TOTAL\s+([\d,]+\.\d{2})(-)?/);

	if (!day || !total) return null;

	const date = `${day[3]}-${day[1]}-${day[2]}`;
	const tax = Number(text.match(/^\s*TAX\s+([\d,]+\.\d{2})/m)?.[1]?.replace(/,/g, '') ?? 0);
	const order = `costco-${text.match(/^\s*(\d{20,})\s*$/m)?.[1] ?? `${date}-${total[1]}`}`;
	const lines = text.split('\n');
	const items = [];

	lines.forEach((line, index) => {
		// Totals, payment lines and "2 @ 20.99" (the quantity, its total on the next line) aren't items
		if (/SUBTOTAL|\bTAX\b|TOTAL|AMOUNT|CHANGE|VISA|MASTERCARD|DEBIT|Cash| @ /i.test(line)) return;

		// A letter before the number marks the item: E not taxed, F pharmacy
		const found = line.match(/^\s*(?:([A-Z])\s+)?(\d{1,8})\s+(.*?)\s*([\d,]+\.\d{2})(-)?\s*([YN])?\s*$/);

		if (!found) return;

		const [, mark, number, words, value, minus, flag] = found;
		const amount = Number(value.replace(/,/g, '')) * (minus ? -1 : 1);

		// Instant savings: "/1284410 3.00-" comes off the item it names
		const savingsFor = words.match(/^\/\s*(\d+)/)?.[1];

		if (savingsFor) {
			const item = items.findLast(each => each.number === savingsFor);

			if (item) item.price += amount;

			return;
		}

		// A long name wraps around its number line: the words above and below are its name
		const near = offset => {
			const other = lines[index + offset] ?? '';

			return /^\s*[A-Z][A-Z0-9 &'/.-]*$/.test(other) && !MONEY.test(other) ? other.trim() : '';
		};
		const name = words.trim() || [near(-1), near(1)].filter(Boolean).join(' ') || `Item ${number}`;

		items.push({ number, name, price: amount, taxed: flag === 'Y', mark });
	});

	const taxedTotal = items.filter(item => item.taxed).reduce((sum, item) => sum + item.price, 0);

	return items.map(item => ({
		order,
		date,
		item: item.name,
		total: Math.round((item.price + (item.taxed && taxedTotal ? (tax * item.price) / taxedTotal : 0)) * 100) / 100,
		category: categoryOf(item.name, item.taxed, item.mark),
		// The receipt marks what a health account can pay for
		...(item.mark === 'F' && { hsa: true }),
		store: 'Costco',
	}));
};
