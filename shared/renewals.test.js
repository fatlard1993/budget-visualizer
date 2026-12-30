import { describe, expect, test } from 'bun:test';

import { renewalsAhead } from './renewals';

describe('renewalsAhead', () => {
	const lines = [
		{ id: 'tts', name: 'Voice app', match: ['voiceco'], charge: 240, chargeEvery: 12 },
		{ id: 'car', name: 'Car insurance', match: ['insurer'], charge: 714, chargeEvery: 6 },
		{ id: 'net', name: 'Internet', match: ['isp'] },
		{ id: 'vet', name: 'Vet', match: ['vet'], chargeEvery: 12 },
		{ id: 'prime', name: 'Prime', match: ['amazon prime'], charge: 140, chargeEvery: 12 },
	];
	const transactions = [
		{ id: 'a', date: '2025-12-11', payee: 'VoiceCo', amount: -240 },
		{ id: 'b', date: '2026-05-30', payee: 'Insurer', amount: -714 },
		{ id: 'c', date: '2026-10-29', payee: 'ISP', amount: -130 },
		{ id: 'd', date: '2026-01-20', payee: 'Vet clinic', amount: -400 },
		{ id: 'e', date: '2025-12-28', payee: 'Amazon Prime', amount: -140 },
		{ id: 'f', date: '2026-11-09', payee: 'Amazon Prime Video', amount: -5 },
	];

	test('lists the spaced-out charges coming up, soonest first, from when each last charged', () => {
		const ahead = renewalsAhead(lines, transactions, { today: '2026-11-19', months: 4 });

		expect(ahead.map(each => [each.line.name, each.next, each.amount])).toEqual([
			['Car insurance', '2026-11-30', 714],
			['Voice app', '2026-12-11', 240],
			['Prime', '2026-12-28', 140],
		]);
	});

	test('leaves out what is further off than the window', () => {
		expect(renewalsAhead(lines, transactions, { today: '2026-06-01', months: 3 })).toEqual([]);
	});
});
