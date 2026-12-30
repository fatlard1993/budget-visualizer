// A likely category for a place nobody has filed, from the words in its name: first what those words usually mean,
// then what places sharing a distinctive word were filed as

import { payeeKey } from './payee';

/** What words in a place's name usually mean, first match wins */
const MEANINGS = [
	['Eating out', /restaurant|grill|taco|taqueria|tequila|pizza|burger|diner|cafe|coffee|espresso|bakery|brew|pub|tavern|sushi|thai|teriyaki|bbq|kitchen|bistro|cantina|donut|deli\b/i],
	['Gas', /\b(conoco|chevron|shell|exxon|arco|texaco|valero|sinclair|cenex|fuel|gas station|76)\b/i],
	['Car', /repair|engines?|\bauto|tires?\b|muffler|transmission|towing|car wash|\bparts\b|\blube|oil change|motors?\b|lic & reg|license|\bdmv\b|\bdol\b/i],
	['Pets', /\b(vet|veterinar|animal|avian|exotic|reptile|pets?|kennel|grooming|feed store|cat clinic|dog)/i],
	['Home', /farm|fence|feed|hardware|lumber|supply|glass|inspection|plumbing|electric(al)?|roofing|septic|pest|nursery|garden|propane|appliance|furniture|mattress/i],
	['Utilities', /refuse|disposal|garbage|sanitation|water district|sewer|power|electric co|internet|wireless/i],
	['Health', /doctor|dental|dentist|eye|optom|clinic|medical|health|pharmacy|chiropract|therapy|counsel/i],
	['Entertainment', /guitar|music|cardkingdom|card kingdom|games?|cinema|theat(er|re)|bowling|arcade|steam|nintendo|playstation|xbox/i],
	['Gifts & giving', /church|mission|charity|donat|foundation|goodwill industries|food bank/i],
	['Shopping', /goodwill|thrift|outlet|boutique|clothing|apparel|shoes?|birkenstock|old navy/i],
	['Education', /school|college|university|tuition|academy|driving/i],
	['Travel', /\b(hotel|motel|inn|airlines?|airport|lodge|resort)\b/i],
	['Subscriptions', /subscription|membership|\.com\/bill|patreon/i],
];

const STOP = new Set([
	'the',
	'and',
	'inc',
	'llc',
	'store',
	'shop',
	'company',
	'services',
	'service',
	'center',
	'pos',
	'withdrawal',
	'main',
	'street',
	'north',
	'south',
	'east',
	'west',
	'avenue',
	'broadway',
	'parkway',
	'square',
	'paypal',
]);

/**
 * @param {string} payee
 * @param {object[]} transactions the ledger, for what places sharing a word were filed as
 * @returns {{ category: string, why: string } | null}
 */
export const suggestCategory = (payee, transactions = []) => {
	const meaning = MEANINGS.find(([, pattern]) => pattern.test(payee ?? ''));

	if (meaning) return { category: meaning[0], why: 'from its name' };

	// The business's own name leads a bank line; the street and town that follow say nothing about what it sells
	const [word] = payeeKey(payee ?? '').split(' ');

	if (!word || word.length < 4 || STOP.has(word)) return null;

	const counts = new Map();

	for (const transaction of transactions) {
		if (!transaction.category || /^(uncategorized|transfer)$/i.test(transaction.category) || transaction.amount >= 0) continue;

		if (payeeKey(transaction.payee ?? '').split(' ')[0] === word)
			counts.set(transaction.category, (counts.get(transaction.category) ?? 0) + 1);
	}

	const [best] = [...counts].sort((a, b) => b[1] - a[1]);

	return best && best[1] >= 2 ? { category: best[0], why: `like ${best[1]} other charges from places named alike` } : null;
};
