import { Component, List } from '@vanilla-bean/components';

import { KINDS } from '../shared/review';

import BarList from './charts/BarList';
import { dateLabel, escape, money } from './format';
import { section } from './viewStyles';
import { moneyOut } from './colors';

const rows = items => new List({ noStyle: true, addClass: ['upcoming', 'sliceRows'], items });

const row = (when, what, small, amount) => ({
	innerHTML: `<span class="when">${when}</span><span>${what}${small ? `<small>${small}</small>` : ''}</span><b>${amount}</b>`,
});

const oddities = bill =>
	[
		bill.missed && `${bill.missed} missed`,
		bill.odd && `${bill.odd} out of line`,
		bill.doubled && `${bill.doubled} charged twice`,
		...bill.steps.map(step => `price ${money(step.from, { cents: true })} → ${money(step.to, { cents: true })}`),
		bill.returned && `${money(bill.returned)} came back`,
	].filter(Boolean);

/**
 * A slice of time as cards, only the kinds asked for
 * @param {object} slice from timeSlice
 * @param {string[]} show keys of SLICE_KINDS
 * @returns {HTMLElement[]}
 */
export const sliceCards = (slice, show) => {
	const wanted = new Set(show);
	const span = slice.months;
	// Over more than a month, a total reads with what it comes to a month
	const amount = (total, over = span) =>
		over > 1 ? `${money(total)}<small>${money(total / over)}/mo</small>` : money(total);
	const cards = [];

	if (wanted.has('lines') && slice.lines.length)
		cards.push(
			section(
				'Spending by line',
				`${money(slice.lines.reduce((total, line) => total + line.total, 0))} out, by budget line`,
				new BarList({
					rows: slice.lines.slice(0, 15).map(line => ({
						name: line.name,
						amount: line.total,
						color: line.name === 'Not in the budget' ? '#8f8f8f' : moneyOut,
						detail: `<b>${escape(line.name)}</b><br>${money(line.total)}${span > 1 ? ` · ${money(line.total / span)}/mo` : ''}`,
					})),
				}),
			),
		);

	if (wanted.has('pay') && slice.pay.checks.length)
		cards.push(
			section(
				'Paychecks',
				`${money(slice.pay.net)} landed from ${money(slice.pay.gross)} of pay · ${slice.pay.checks.length} paychecks over ${slice.pay.months} month${slice.pay.months === 1 ? '' : 's'}`,
				rows(
					slice.pay.months > 2
						? [
								['Pay', slice.pay.gross, ''],
								['Taxes', slice.pay.taxes, ''],
								['Saved', slice.pay.saving, `work added ${money(slice.pay.adds)}`],
								['Insurance', slice.pay.benefits, ''],
								['Landed', slice.pay.net, ''],
							].map(([label, total, small]) => row('', label, small, amount(total, slice.pay.months)))
						: slice.pay.checks.map(check =>
								row(
									dateLabel(check.date),
									`${money(check.gross)} pay`,
									`${money(check.taxes)} taxes · ${money(check.saving)} saved · ${money(check.benefits)} insurance · work added ${money(check.adds)}`,
									money(check.net),
								),
							),
				),
			),
		);

	if (wanted.has('bills'))
		for (const [title, list] of [
			['Regular money in', slice.coming],
			['Bills and subscriptions', slice.bills],
		])
			if (list.length)
				cards.push(
					section(
						title,
						`${money(list.reduce((total, bill) => total + bill.total, 0))} across ${list.filter(bill => bill.count).length}`,
						rows(
							list.map(bill => {
								const odd = oddities(bill);

								return row(
									escape(bill.group),
									escape(bill.name),
									odd.length
										? `<em class="flag">${escape(odd.join(' · '))}</em>`
										: `${bill.count}× · usually ${money(bill.typical)}`,
									bill.count ? amount(bill.total) : '—',
								);
							}),
						),
					),
				);

	if (wanted.has('cards') && slice.cards.length)
		cards.push(
			section(
				'Cards',
				'What went on each card, what was paid, and its interest',
				rows(
					slice.cards.map(card =>
						row(
							'',
							escape(card.account),
							`${money(card.paid)} paid · ${money(card.interest)} interest`,
							`${money(card.charges)} on it`,
						),
					),
				),
			),
		);

	if (wanted.has('people') && slice.people.length)
		cards.push(
			section(
				'People',
				'Who money went to or came from',
				rows(
					slice.people.slice(0, 12).map(entry =>
						row(
							escape(entry.relation || ''),
							escape(entry.name),
							[entry.paid && `paid ${money(entry.paid)}`, entry.received && `got ${money(entry.received)}`]
								.filter(Boolean)
								.join(' · '),
							money(entry.net, { signed: true }),
						),
					),
				),
			),
		);

	if (wanted.has('home') && (slice.power || slice.rent)) {
		const parts = [];

		if (slice.power)
			parts.push(
				row(
					'Power',
					`${Math.round(slice.power.kwh).toLocaleString('en-US')} kWh`,
					`${Object.entries(slice.power.meters)
						.map(([meter, kwh]) => `${escape(meter)} ${Math.round(kwh).toLocaleString('en-US')}`)
						.join(' · ')}${slice.power.temp == null ? '' : ` · ${Math.round(slice.power.temp)}°F average`}`,
					slice.power.billed ? amount(slice.power.bills) : '—',
				),
			);

		if (slice.rent)
			parts.push(
				row(
					'Rent',
					escape(slice.rent.tenants.join(', ') || 'Nobody listed'),
					`${slice.rent.owed ? `${money(slice.rent.owed)} owed · ` : ''}its power about ${money(slice.rent.power)} · nets ${money(slice.rent.received - slice.rent.power, { signed: true })}`,
					amount(slice.rent.received),
				),
			);

		cards.push(section('Home', 'Power used (billed the month after) and the rental', rows(parts)));
	}

	if (wanted.has('flags') && slice.flags.length)
		cards.push(
			section(
				'Worth a look',
				`${slice.flags.length} · on the Review page`,
				rows(
					slice.flags.slice(0, 10).map(flag =>
						row(
							dateLabel(flag.date),
							escape(KINDS[flag.kind] ?? flag.kind),
							escape(flag.transactions.at(-1).payee),
							money(-flag.transactions.at(-1).amount, { cents: true }),
						),
					),
				),
			),
		);

	return cards.length ? [new Component({ addClass: ['grid'], append: cards }).elem] : [];
};

/** The row styles slices share */
export const sliceStyles = theme => `
	.sliceRows li { grid-template-columns: 7.5em minmax(0, 1fr) auto; }

	.sliceRows .when { overflow-wrap: anywhere; }

	.sliceRows b small { display: block; color: ${theme.colors.muted}; font-weight: normal; text-align: right; }
`;
