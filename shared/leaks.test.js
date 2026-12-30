import { describe, expect, it } from 'bun:test';

import { findLeaks, privateTerms } from './leaks';

const database = {
	people: { a: { name: 'Will Quillfeather', relation: "Zed's brother" } },
	transactions: {
		b: { date: '2026-03-04', payee: 'Zorble Garden', original: 'ZORBLE GARDEN', amount: -23.17, account: '9876 Checking' },
		c: { date: '2026-03-05', payee: 'Garden', amount: -40, account: '9876 Checking' },
		d: { date: '2026-03-06', payee: 'Garden', amount: -1234.56, account: '9876 Checking' },
	},
	venmo: { e: { id: 'venmo-5550001112223', person: 'Will Quillfeather', date: '2026-03-07', amount: -10 } },
	labels: { f: { note: 'Three geese and a gate' } },
};
const terms = privateTerms(database, new Set(['garden', 'will', 'brother', 'three', 'geese', 'and', 'gate']));
const keys = (text, accepted) => findLeaks([{ name: 'a.js', text }], terms, accepted).map(leak => leak.key);

describe('findLeaks', () => {
	it('finds people, places, notes, and account and payment numbers, saying where', () => {
		expect(findLeaks([{ name: 'a.js', text: '\n// QUILLFEATHER paid' }], terms)).toEqual([
			{ key: 'person: quillfeather', kind: 'person', found: 'quillfeather', at: ['a.js:2'] },
		]);
		expect(keys('/hay|quillfeather/i')).toEqual(['person: quillfeather']);
		expect(keys('Will paid')).toEqual(['person: will']);
		expect(keys("payee: 'Zorble Farm'")).toEqual(['word: zorble']);
		expect(keys("note: 'three geese and a gate'")).toEqual(['note: three geese and a gate']);
		expect(keys("'9876 * Checking', 5550001112223")).toEqual(['account: 9876', 'number: 5550001112223']);
	});

	it('finds an amount on its day however the day is written, and a large exact one anywhere', () => {
		expect(keys("t('2026-03-04', -23.17)")).toEqual(['charge: 2026-03-04 23.17']);
		expect(keys('3/4/26,PLACE,($23.17)')).toEqual(['charge: 2026-03-04 23.17']);
		expect(keys("'Mar 4, 2026', 23.17")).toEqual(['charge: 2026-03-04 23.17']);
		expect(keys('$1,234.56')).toEqual(['amount: 1234.56']);
	});

	it('passes ordinary words, small amounts off their day, round ones, and what was accepted', () => {
		expect(keys('it will find the garden, 23.17')).toEqual([]);
		expect(keys("t('2026-03-05', -40)")).toEqual([]);
		expect(keys("'Zorble'", new Set(['word: zorble']))).toEqual([]);
	});
});
