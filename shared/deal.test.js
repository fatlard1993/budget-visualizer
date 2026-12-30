import { describe, expect, it } from 'bun:test';

import { judgeDeal } from './deal';

describe('judgeDeal', () => {
	it('takes a cheap trailer the plan already had coming, paid from cash above the cushion', () => {
		expect(judgeDeal({ price: 3000, planned: 5000, cash: 7000, cushion: 3000, interestChange: -120 })).toMatchObject({
			saving: 2000,
			fromCash: 3000,
			onCard: 0,
			verdict: 'buy',
		});
	});

	it('weighs the interest of borrowing the part the cushion has to keep', () => {
		const deal = judgeDeal({ price: 3000, planned: 5000, cash: 4000, cushion: 3000, interestChange: 150 });

		expect(deal).toMatchObject({ fromCash: 1000, onCard: 2000, net: 1850, verdict: 'buy, borrowing a little' });
	});

	it('passes when borrowing costs more than it saves, and waits on anything not planned', () => {
		expect(judgeDeal({ price: 4900, planned: 5000, cash: 0, cushion: 3000, interestChange: 400 }).verdict).toBe('pass');
		expect(judgeDeal({ price: 800, cash: 9000, cushion: 3000, interestChange: 0 }).verdict).toBe('wait');
	});

	it('counts selling the one it replaces: a better truck bought now, the old one sold later', () => {
		const deal = judgeDeal({ price: 6000, cash: 3500, cushion: 3000, interestChange: -300, sale: 9000 });

		expect(deal).toMatchObject({ saving: 3000, fromCash: 500, onCard: 5500, net: 3000, verdict: 'buy, borrowing a little' });
	});
});
