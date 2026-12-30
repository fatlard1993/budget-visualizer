// Medical bills paid out of pocket since an HSA opened: the HSA can pay you back for them tax-free, any time, as long
// as the receipts are kept. What its own card already paid isn't counted twice: that never touched a bank account

import { isTransfer } from './ledger';

const CATEGORY = /^(pharmacy|doctor|dentist|eyecare)$/i;
const WORDS =
	/midwif|clinic|hospital|medical|pediatr|chiro|therap|\blab\b|optom|dental|orthodon|urgent care|physician|healthcare|vision source|drugs?\b|pharmacy|walgreens|rite aid|cvs/i;
// Look medical, aren't: animals, and what a hospital sells besides care
const NOT = /vet|animal|cat clinic|pet|gift|cafe|grill|bar\b|parking|restaurant|fast food|coffee/i;
// A pharmacy sells more than prescriptions: check the receipt
const MIXED = /pharmacy|drug|walgreens|rite aid|cvs/i;

// What a health account pays for off the shelf: medicine, first aid, sunscreen, menstrual and eye care, tests
const ELIGIBLE =
	/(\bibu\b|ibuprofen|acetaminophen|tylenol|advil|aleve|naproxen|omeprz|omeprazole|prilosec|nexium|famotidine|pepcid|\btums\b|antacid|zyrtec|claritin|allegra|cetirizine|loratadine|fexofenadine|benadryl|mucinex|nyquil|dayquil|cough|cold (and|&) flu|bandage|band-aid|first aid|thermometer|sunscreen|\bspf\b|tampon|\bpads?\b|always|playtex|contact (lens|solution)|reading glasses|hydrocortisone|neosporin|ointment|nasal|saline|pregnancy test|ovulation|heating pad|blood pressure|peroxide|cough drops|electrolyte|pedialyte|zinc lozenge)/i;

/** Whether an order item is one a health account pays for: the store marked it, or its name says so */
export const isHsaItem = item => Boolean(item.hsa) || ELIGIBLE.test(item.item ?? '');

/**
 * @param {object[]} transactions the ledger
 * @param {object[]} investments every imported plan entry
 * @param {object[]} [orderItems] every store's order items, for what receipts show was bought that qualifies
 * @returns {{ since: string, items: object[], fromReceipts: object[], total: number, toCheck: number, byYear: Record<string, number> } | null}
 */
export const hsaPayback = (transactions, investments, orderItems = []) => {
	const opened = investments
		.filter(entry => /hsa/i.test(entry.plan ?? ''))
		.map(entry => entry.date)
		.sort()[0];

	if (!opened) return null;

	const items = transactions
		.filter(
			transaction =>
				transaction.date >= opened &&
				transaction.amount < 0 &&
				!isTransfer(transaction) &&
				!NOT.test(`${transaction.payee} ${transaction.category ?? ''}`) &&
				(CATEGORY.test(transaction.bankCategory ?? transaction.category ?? '') || WORDS.test(transaction.payee ?? '')),
		)
		.map(transaction => ({
			id: transaction.id,
			date: transaction.date,
			payee: transaction.payee,
			category: transaction.category,
			account: transaction.account,
			amount: -transaction.amount,
			check: MIXED.test(`${transaction.payee} ${transaction.category ?? ''}`),
		}))
		.sort((a, b) => b.date.localeCompare(a.date));
	// What receipts show was bought that qualifies, from a store that isn't a pharmacy already counted above
	const fromReceipts = orderItems
		.filter(item => item.date >= opened && item.total > 0 && isHsaItem(item))
		.map(item => ({ date: item.date, item: item.item, store: item.store ?? '', amount: item.total }))
		.sort((a, b) => b.date.localeCompare(a.date));
	const byYear = {};

	for (const item of [...items, ...fromReceipts])
		byYear[item.date.slice(0, 4)] = (byYear[item.date.slice(0, 4)] ?? 0) + item.amount;

	return {
		since: opened,
		items,
		fromReceipts,
		total: [...items, ...fromReceipts].reduce((total, item) => total + item.amount, 0),
		toCheck: items.filter(item => item.check).reduce((total, item) => total + item.amount, 0),
		byYear,
	};
};
