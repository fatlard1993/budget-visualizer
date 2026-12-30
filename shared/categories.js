import { isPeerOrCash } from './ledger';
import { payeeKey } from './payee';

// A smaller set of categories over the bank's ninety-odd: near-duplicates folded together (Fast Food, Restaurants and
// Coffee Shops are all eating out), the bank's own word kept on each transaction as `bankCategory` so anything
// matching on it still can. Your own choices (`categories` in the database) move a bank category or start a new one

/** The bank's categories folded into fewer; anything not named here keeps its own name */
export const TIDY = {
	'Food & Dining': 'Eating out',
	'Fast Food': 'Eating out',
	Restaurants: 'Eating out',
	'Coffee Shops': 'Eating out',
	Clothing: 'Shopping',
	'Electronics & Software': 'Shopping',
	Hobbies: 'Shopping',
	Books: 'Shopping',
	'Sporting Goods': 'Shopping',
	Toys: 'Kids',
	'Auto & Transport': 'Car',
	'Service & Parts': 'Car',
	Parking: 'Car',
	'Public Transportation': 'Car',
	'License & Registration': 'Car',
	'New Car': 'Car',
	'Auto Insurance': 'Insurance',
	'Home Insurance': 'Insurance',
	'Health Insurance': 'Insurance',
	'Bills & Utilities': 'Utilities',
	Power: 'Utilities',
	Internet: 'Utilities',
	Television: 'Utilities',
	Trash: 'Utilities',
	'Mobile Phone': 'Utilities',
	'Domain Names': 'Utilities',
	Hosting: 'Utilities',
	'Streaming Services': 'Subscriptions',
	Music: 'Subscriptions',
	AI: 'Subscriptions',
	'Newspapers & Magazines': 'Subscriptions',
	'Movies & DVDs': 'Entertainment',
	Amusement: 'Entertainment',
	Games: 'Entertainment',
	'Home Improvement': 'Home',
	'Home Services': 'Home',
	'Lawn & Garden': 'Home',
	Furnishings: 'Home',
	'Health & Fitness': 'Health',
	Pharmacy: 'Health',
	Doctor: 'Health',
	Dentist: 'Health',
	Eyecare: 'Health',
	Gym: 'Health',
	Sports: 'Health',
	Hair: 'Personal Care',
	'Spa & Massage': 'Personal Care',
	'Pet Food & Supplies': 'Pets',
	Veterinary: 'Pets',
	'Fees & Charges': 'Fees & interest',
	'ATM Fee': 'Fees & interest',
	'Finance Charge': 'Fees & interest',
	'Banking Fee': 'Fees & interest',
	'Late Fee': 'Fees & interest',
	'Air Travel': 'Travel',
	Hotel: 'Travel',
	'Rental Car & Taxi': 'Travel',
	'Gifts & Donations': 'Gifts & giving',
	Gift: 'Gifts & giving',
	Charity: 'Gifts & giving',
	'Federal Tax': 'Taxes',
	'Student Loan': 'Education',
	Tuition: 'Education',
	'Business Services': 'Business',
	Shipping: 'Business',
	'Office Supplies': 'Business',
	Suspiscious: 'Uncategorized',
};

/**
 * Where one bank category goes: your own choice first, then the folding above, else its own name
 * @param {string} category
 * @param {Record<string, string>} [chosen] bank category to the one it goes under
 */
export const tidyOf = (category, chosen = {}) => (category ? (chosen[category] ?? TIDY[category] ?? category) : category);

/**
 * Every transaction under its tidy category, the bank's kept beside it
 * @param {object[]} transactions
 * @param {{ name: string, into?: string }[]} [choices] from the database
 * @param {{ name: string, category?: string, rename?: string }[]} [places] a payee (by its key) filed under a
 *   category, or going by another name
 */
export const withTidyCategories = (transactions, choices = [], places = []) => {
	const chosen = Object.fromEntries(choices.filter(choice => choice.into).map(choice => [choice.name, choice.into]));
	const byPlace = new Map(places.filter(place => place.category).map(place => [place.name, place.category]));
	const renamed = new Map(places.filter(place => place.rename).map(place => [place.name, place.rename]));

	return transactions.map(transaction => {
		// A place you filed wins over the bank's word, for every charge from it; a transaction you labeled yourself, or
		// money with a person, keeps its own
		const filed =
			byPlace.size && !isPeerOrCash(transaction) && !(transaction.label && transaction.category !== transaction.bank?.category)
				? byPlace.get(payeeKey(transaction.payee ?? ''))
				: undefined;
		const category = filed ?? tidyOf(transaction.category, chosen);
		// The name a place goes by, the bank's words kept underneath
		const rename = !isPeerOrCash(transaction) ? renamed.get(payeeKey(transaction.payee ?? '')) : undefined;
		const named = rename
			? {
					payee: rename,
					bank: transaction.bank ?? { payee: transaction.payee, category: transaction.category },
				}
			: {};

		return category === transaction.category
			? { ...transaction, ...named, bankCategory: transaction.category }
			: { ...transaction, ...named, category, bankCategory: transaction.category };
	});
};

/**
 * The tidy categories with how many transactions each holds and which bank categories feed it, most used first
 * @param {object[]} transactions already tidied
 */
export const categoryTree = transactions => {
	const tree = new Map();

	for (const transaction of transactions) {
		if (!transaction.category) continue;

		const node = tree.get(transaction.category) ?? { name: transaction.category, count: 0, from: new Map() };
		const source = transaction.bankCategory ?? transaction.category;

		node.count += 1;
		node.from.set(source, (node.from.get(source) ?? 0) + 1);
		tree.set(transaction.category, node);
	}

	return [...tree.values()]
		.map(node => ({ ...node, from: [...node.from].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) }))
		.sort((a, b) => b.count - a.count);
};

// Places that sell all sorts, where one category can't fit every charge
const MIXED = /\b(paypal|square|sq|amazon|amzn|check|cash|venmo|zelle|walmart|target|costco|ebay)\b/i;

/** Whether a place (by its payee key) sells all sorts, so one category can't fit every charge from it */
export const sellsAllSorts = key => MIXED.test(key ?? '');

/**
 * Uncategorized charges by the place they're from, the most money first: file a place and every charge from it moves
 * @param {object[]} transactions already tidied
 */
export const uncategorizedPlaces = transactions => {
	const places = new Map();

	for (const transaction of transactions) {
		if (transaction.category !== 'Uncategorized' || transaction.amount >= 0 || isPeerOrCash(transaction)) continue;

		const key = payeeKey(transaction.payee ?? '') || transaction.payee;
		const place = places.get(key) ?? { key, names: new Map(), count: 0, total: 0, last: '' };

		place.count += 1;
		place.total -= transaction.amount;
		place.last = transaction.date > place.last ? transaction.date : place.last;
		place.names.set(transaction.payee, (place.names.get(transaction.payee) ?? 0) + 1);
		places.set(key, place);
	}

	return [...places.values()]
		.map(({ names, ...place }) => ({
			...place,
			name: [...names].sort((a, b) => b[1] - a[1])[0][0],
			mixed: MIXED.test(place.key),
		}))
		.sort((a, b) => b.total - a.total);
};

/**
 * A split as written ("Groceries 70, Home 30", or with colons): each category with its share, the shares made to add
 * up to one; nothing when it doesn't read
 * @param {string} text
 * @returns {{ category: string, share: number }[]}
 */
export const parseSplit = text => {
	const parts = String(text ?? '')
		.split(/[,;\n]/)
		.map(part => part.trim().match(/^(.+?)[\s:=]+(\d+(?:\.\d+)?)\s*%?$/))
		.filter(Boolean)
		.map(([, category, share]) => ({ category: category.replace(/:$/, '').trim(), share: Number(share) }))
		.filter(part => part.category && part.share > 0);
	const whole = parts.reduce((total, part) => total + part.share, 0);

	return parts.length > 1 ? parts.map(part => ({ ...part, share: part.share / whole })) : [];
};

/** A split written back the same way every time */
export const splitText = parts => parts.map(part => `${part.category} ${Math.round(part.share * 100)}`).join(', ');

/**
 * Charges shared across categories, as one part per category: a charge's own split (from a label) wins, else its
 * place's. Each part keeps the charge's id in `splitOf`, so relabeling a part relabels the charge
 * @param {object[]} transactions already tidied
 * @param {{ name: string, split?: string }[]} [places]
 */
export const withSplits = (transactions, places = []) => {
	const byPlace = new Map(
		places.filter(place => parseSplit(place.split).length).map(place => [place.name, parseSplit(place.split)]),
	);

	if (!byPlace.size && !transactions.some(transaction => transaction.split)) return transactions;

	return transactions.flatMap(transaction => {
		const own = parseSplit(transaction.split);
		const fromPlace = isPeerOrCash(transaction) ? [] : (byPlace.get(payeeKey(transaction.payee ?? '')) ?? []);
		const parts = own.length ? own : fromPlace;

		if (!parts.length) return [transaction];

		return parts.map((part, index) => ({
			...transaction,
			id: `${transaction.id}~${index}`,
			splitOf: transaction.id,
			share: part.share,
			amount: Math.round(transaction.amount * part.share * 100) / 100,
			category: part.category,
		}));
	});
};

/**
 * Charges filed differently from nearly every other charge at the same place: maybe a slip. Only where the place
 * mostly agrees with itself (three in four, at least four charges), and never what you filed yourself
 * @param {object[]} transactions already tidied
 * @param {{ share?: number, least?: number }} [options]
 */
export const suspectLabels = (transactions, { share = 0.75, least = 4 } = {}) => {
	const places = new Map();

	for (const transaction of transactions) {
		if (transaction.amount >= 0 || transaction.splitOf || isPeerOrCash(transaction) || !transaction.category) continue;

		const key = payeeKey(transaction.payee ?? '');

		if (!key) continue;

		places.set(key, [...(places.get(key) ?? []), transaction]);
	}

	const suspects = [];

	for (const [key, list] of places) {
		// A place that sells all sorts disagrees with itself honestly: it's a bill to split, not a slip
		if (list.length < least || sellsAllSorts(key)) continue;

		const counts = new Map();

		for (const transaction of list) counts.set(transaction.category, (counts.get(transaction.category) ?? 0) + 1);

		const [majority, count] = [...counts].sort((a, b) => b[1] - a[1])[0];

		if (count / list.length < share || majority === 'Uncategorized') continue;

		for (const transaction of list)
			if (transaction.category !== majority && !(transaction.label && transaction.category !== transaction.bank?.category))
				suspects.push({ key, transaction, majority, count, of: list.length });
	}

	return suspects.sort((a, b) => a.transaction.amount - b.transaction.amount);
};
