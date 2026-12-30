// Who is on the other side of each transaction (a person by their Venmo or Zelle name, or a place by its name), and
// everything that went back and forth with each of them: what you paid, what came back, and the difference

import { isPeerOrCash, isTransfer } from './ledger';

const ZELLE = /zelle\s+(?:to\s+|from\s+)?([a-z][a-z'.-]*(?:\s+[a-z][a-z'.-]*){1,4}?)[\s.]*(?:\(|\+|$|\son\s)/i;

const BUSINESS = /\b(llc|inc|corp|co|company|ltd|engines?|repair|supply|farm|feed|shop|store|services?)\b/i;

/** "KIM J DOE" is Kim Doe: a middle initial doesn't make someone else */
const withoutInitials = name =>
	name
		.split(/\s+/)
		.filter(word => word.replace(/\./g, '').length > 1)
		.join(' ');

const titled = name =>
	name
		.toLowerCase()
		.split(/\s+/)
		.map(word => word[0].toUpperCase() + word.slice(1))
		.join(' ');

/** A place by the first words of its name: "Corner Market" and "Corner Market 0213" are one */
const placeKey = payee =>
	payee
		.toLowerCase()
		.replace(/^pending\s+/, '')
		.replace(/[^a-z\s]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.join(' ') || payee.toLowerCase();

/** A person's name as the people list knows it, through any other name they go by */
const knownAs = people => {
	const names = new Map();

	for (const person of people)
		for (const name of [person.name, ...(person.match ?? [])]) {
			const key = withoutInitials(name).toLowerCase();

			names.set(key, [...(names.get(key) ?? []), person]);
		}

	// Someone who took over another's account (a `since` day on their other names) is who's behind it from then on
	return (name, date = '') => {
		const found = names.get(withoutInitials(name).toLowerCase()) ?? [];
		const taken = found
			.filter(person => person.since && person.since <= date && person.name.toLowerCase() !== name.toLowerCase())
			.sort((a, b) => b.since.localeCompare(a.since))[0];

		return taken ?? found.find(person => !person.since) ?? found[0];
	};
};

/**
 * Who a transaction was with
 * @returns {{ key: string, name: string, person: boolean, entry?: object }}
 */
export const counterpartyOf = (transaction, people = []) => {
	// Labeled a purchase or a place: it's the thing bought, under the name you gave it, whoever was paid
	if (transaction.kind === 'purchase' || transaction.kind === 'place')
		return { key: `place:${placeKey(transaction.payee)}`, name: transaction.payee, person: false };

	const lookUp = knownAs(people);
	const zelle = /zelle/i.test(transaction.original ?? '') && transaction.original.match(ZELLE)?.[1];
	// Labeled as money with a person (a check or cash deposit you named): it's them, by the name you gave
	const labeled = transaction.kind === 'person' && transaction.label && transaction.payee;
	const named =
		labeled || transaction.venmo?.person || transaction.peer?.name || (zelle && titled(withoutInitials(zelle)));

	if (named && BUSINESS.test(named)) return { key: `place:${placeKey(named)}`, name: named, person: false };

	if (named) {
		const entry = lookUp(named, transaction.date);

		return { key: `person:${(entry?.name ?? named).toLowerCase()}`, name: entry?.name ?? named, person: true, entry };
	}

	if (isPeerOrCash(transaction)) {
		const how =
			(/zelle/i.test(`${transaction.payee} ${transaction.original}`) && 'Zelle') ||
			(/venmo/i.test(`${transaction.payee} ${transaction.original}`) && 'Venmo') ||
			'Cash';

		return { key: `unnamed:${how}`, name: `${how}, nobody named`, person: true, unnamed: true };
	}

	return { key: `place:${placeKey(transaction.payee)}`, name: transaction.payee, person: false };
};

/**
 * Everyone money went to or came from between two days (transfers between your own accounts left out), each with
 * what was paid, what came back, how often, and when
 * @param {object[]} transactions
 * @param {{ people?: object[], from?: string, to?: string }} [options]
 */
export const exchanges = (transactions, { people = [], from = '', to = '9999' } = {}) => {
	const byKey = new Map();

	for (const transaction of transactions) {
		if (transaction.date < from || transaction.date > to || isTransfer(transaction)) continue;

		const who = counterpartyOf(transaction, people);
		const entry = byKey.get(who.key) ?? {
			...who,
			relation: who.entry?.relation ?? '',
			group: who.entry?.group || '',
			paid: 0,
			received: 0,
			transactions: [],
			names: new Map(),
		};

		if (transaction.amount < 0) entry.paid -= transaction.amount;
		else entry.received += transaction.amount;

		entry.transactions.push(transaction);
		entry.names.set(transaction.payee, (entry.names.get(transaction.payee) ?? 0) + 1);
		byKey.set(who.key, entry);
	}

	return [...byKey.values()].map(({ names, ...entry }) => ({
		...entry,
		// A place goes by the name it most often appears under
		name: entry.person || entry.unnamed ? entry.name : [...names].sort((a, b) => b[1] - a[1])[0][0],
		net: entry.received - entry.paid,
		count: entry.transactions.length,
		first: entry.transactions.reduce((day, transaction) => (transaction.date < day ? transaction.date : day), '9999'),
		last: entry.transactions.reduce((day, transaction) => (transaction.date > day ? transaction.date : day), ''),
	}));
};
