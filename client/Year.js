import { Button, Component, EmptyState, List, Select, View, failureReason, styled } from '@vanilla-bean/components';

import { yearReview } from '../shared/yearReview';

import { getBudget, getTransactions } from './api';
import BarList from './charts/BarList';
import ColumnChart from './charts/ColumnChart';
import { categoryCounts, editTransaction, onLabelsChanged } from './editTransaction';
import { dateLabel, escape, money, monthLabel, percent } from './format';
import { openLineDetail } from './LineDetail';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const STORAGE_KEY = 'budget-visualizer:year';
const OUT = moneyOut;
const IN = moneyIn;

const shortMonth = month => `${monthLabel(month).slice(0, 3)}`;

/** Up or down against the year before, in words and a sign */
const changeWords = (now, before) => {
	if (!before) return now ? 'new this year' : '';

	const change = now / before - 1;

	if (Math.abs(change) < 0.05) return 'about the same as the year before';

	return `${change > 0 ? '▲' : '▼'} ${percent(Math.abs(change))} from ${money(before)}`;
};

// What a pick can be: the last 12 months or a year; anything else saved (an older version once saved "undefined") is
// forgotten
const isPick = pick => pick === 'last12' || /^\d{4}$/.test(pick ?? '');

const remembered = () => {
	try {
		const pick = localStorage.getItem(STORAGE_KEY);

		return isPick(pick) ? pick : 'last12';
	} catch {
		return 'last12';
	}
};

const remember = pick => {
	try {
		localStorage.setItem(STORAGE_KEY, pick);
	} catch {
		// A private window keeps no storage: the page still works, it starts on the last 12 months next time
	}
};

const rows = items => new List({ noStyle: true, addClass: ['upcoming', 'picks'], items });

/** A row that opens what's behind it */
const pickRow = (innerHTML, onPick) => ({ innerHTML, pressable: true, title: 'Pick to see it', onPointerPress: onPick });

/** A year in review: where every dollar came from and went, and the details behind each */
export default class Year extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.controls select { width: auto; }

		.hero.short { color: ${theme.colors.warning}; }

		.categoryArea:not(:empty) { margin-top: ${theme.space.md}; }

		.categoryArea h3 { margin: 0 0 ${theme.space.xs}; font-size: 1em; }

		.headline .stat.pickable, .picks li { cursor: pointer; border-radius: 4px; }

		.headline .stat.pickable:hover, .picks li:hover { background: ${theme.colors.raised}; }

		.headline .stat.pickable { padding: 2px 6px; margin: -2px -6px; }

		.up { color: ${theme.colors.warning}; }

		.down { color: ${moneyIn}; }
	`,
) {
	build() {
		this.body = pageShell(this, 'year');
		this.pick = remembered();
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.load();
		onLabelsChanged(this, () => this.load());
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, budget] = await Promise.all([getTransactions(), getBudget()]);
		const refused = failureReason(transactions) ?? failureReason(budget);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the transactions',
				message: refused,
				action: { textContent: 'Try again', onPointerPress: () => this.load() },
			});

			return;
		}

		this.transactions = transactions.body;
		this.records = budget.body.plan ?? {};
		this.show();
	}

	picker() {
		const now = new Date().getFullYear();
		// The ledger comes newest first: the oldest year is whichever is earliest anywhere in it
		const first = this.transactions.reduce((earliest, transaction) => Math.min(earliest, Number(transaction.date.slice(0, 4))), now);
		const years = Array.from({ length: now - first + 1 }, (_, index) => String(now - index));

		return new Component({
			addClass: ['controls'],
			append: [
				new Select({
					value: this.pick,
					options: [
						{ label: 'The last 12 months', value: 'last12' },
						...years.map(year => ({ label: year === String(now) ? `${year} so far` : year, value: year })),
					],
					'aria-label': 'Which year',
					onChange: event => {
						if (!isPick(event.target.value)) return;

						this.pick = event.target.value;
						remember(this.pick);
						this.show();
					},
				}),
			],
		});
	}

	/** Every transaction behind a number, over the months it covers */
	detail(title, ids, sign = -1) {
		const wanted = new Set(ids);

		openLineDetail({ title, sign, months: this.span.months, pick: all => all.filter(transaction => wanted.has(transaction.id)) });
	}

	/** A headline number; given what's behind it, picking it shows them */
	stat(label, value, note, onPick) {
		return new Component({
			addClass: ['stat', ...(onPick ? ['pickable'] : [])],
			innerHTML: `<span>${label}</span><b>${value}</b>${note ? `<span>${note}</span>` : ''}`,
			...(onPick && { pressable: true, title: 'Pick to see the transactions', onPointerPress: onPick }),
		});
	}

	edit(transaction) {
		editTransaction(transaction, { categories: categoryCounts(this.transactions) });
	}

	show() {
		this.content.empty();

		const review = yearReview(this.transactions, {
			pick: this.pick,
			people: this.records.people ?? [],
			events: this.records.events ?? [],
		});
		const { totals, previous, span } = review;

		this.span = span;

		this.content.elem.append(
			section(
				span.label,
				`${monthLabel(span.from)} to ${monthLabel(span.to)}: every dollar in and out, transfers between your own accounts left out, refunds taken off what was spent`,
				this.picker(),
				new Component({
					addClass: ['headline'],
					append: [
						new Component({ addClass: ['hero', ...(totals.net < 0 ? ['short'] : [])], textContent: money(totals.net, { signed: true }) }),
						this.stat('Came in', money(totals.in), previous ? changeWords(totals.in, previous.in) : '', () =>
							this.detail(`Came in, ${span.label}`, review.ids.in, 1),
						),
						this.stat('Went out', money(totals.out), previous ? changeWords(totals.out, previous.out) : '', () =>
							this.detail(`Went out, ${span.label}`, review.ids.out),
						),
						this.stat('Kept', totals.kept == null ? '—' : percent(totals.kept), 'of what came in'),
						this.stat('A month', money(totals.out / span.months.length), 'went out on average'),
					],
				}),
			).elem,
			section(
				'Month by month',
				'Money out each month; hover for what came in, pick a month to see it',
				new ColumnChart({
					color: OUT,
					events: review.events,
					onPick: bar => {
						const month = review.months.find(each => each.month === bar.key);

						this.detail(`${monthLabel(month.month)}, money out`, month.ids);
					},
					bars: review.months.map(month => ({
						key: month.month,
						month: month.month,
						label: shortMonth(month.month),
						value: month.out,
						detail: `<b>${monthLabel(month.month)}</b><br>${money(month.out)} out<br>${money(month.in)} in<br><b>${money(month.net, { signed: true })}</b>`,
					})),
				}),
			).elem,
			this.categoryCard(review).elem,
			this.changesCard(review)?.elem,
			section(
				'Where it went most',
				'The 20 places that took the most; pick one to see its charges',
				new BarList({
					rows: review.places.map(place => ({
						name: place.name,
						amount: place.amount,
						color: OUT,
						key: place.key,
						detail: `<b>${escape(place.name)}</b><br>${escape(place.category)} · ${place.count} charges`,
					})),
					onPick: row => {
						const place = review.places.find(each => each.key === row.key);

						this.detail(place.name, place.ids);
					},
				}),
			).elem,
			section(
				'Biggest charges',
				'Everything but the house payment, one-time projects apart; pick one to relabel it',
				rows(
					review.biggest.map(transaction =>
						pickRow(
							`<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape([transaction.category, transaction.note].filter(Boolean).join(' · '))}</small></span><b>${money(-transaction.amount)}</b>`,
							() => this.edit(transaction),
						),
					),
				),
			).elem,
			review.once.length
				? section(
						'One-time projects',
						`${money(-review.once.reduce((total, each) => total + each.amount, 0))} on things that don't come back each year`,
						rows(
							review.once.map(transaction =>
								pickRow(
									`<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape([transaction.category, transaction.note].filter(Boolean).join(' · '))}</small></span><b>${money(-transaction.amount)}</b>`,
									() => this.edit(transaction),
								),
							),
						),
					).elem
				: null,
			section(
				'Where it came from',
				`${money(totals.in)} in; pick one to see each deposit`,
				new BarList({
					rows: review.income.map(source => ({
						name: source.name,
						amount: source.amount,
						color: IN,
						key: source.key,
						detail: `<b>${escape(source.name)}</b><br>${source.count} deposits`,
					})),
					onPick: row => {
						const source = review.income.find(each => each.key === row.key);

						this.detail(source.name, source.ids, 1);
					},
				}),
			).elem,
			review.people.length
				? section(
						'People',
						'Money sent to people by Venmo, Zelle, PayPal or cash you named; pick one to see each payment, both ways',
						new BarList({
							rows: review.people.map(person => ({
								name: person.received ? `${person.name} · ${money(person.received)} back` : person.name,
								amount: person.sent,
								color: OUT,
								key: person.key,
								detail: `<b>${escape(person.name)}</b><br>${money(person.sent)} sent in ${person.count}${person.received ? `<br>${money(person.received)} came back` : ''}`,
							})),
							onPick: row => {
								const person = review.people.find(each => each.key === row.key);

								this.detail(person.name, person.ids);
							},
						}),
					).elem
				: null,
			review.events.length
				? section(
						'What happened',
						'The events in this span',
						rows(
							review.events.map(event => ({
								innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span>${escape(event.name)}</span><b></b>`,
							})),
						),
					).elem
				: null,
		);
	}

	/** Every category, its share of the year, and a pick to see its places and months */
	categoryCard(review) {
		const area = new Component({ addClass: ['categoryArea'] });
		const open = category => {
			area.empty();
			area.elem.append(
				new Component({ tag: 'h3', textContent: `${category.name}: ${money(category.amount)}, ${changeWords(category.amount, category.previous)}` }).elem,
				new ColumnChart({
					color: OUT,
					onPick: bar => {
						const ids = new Set(category.ids);

						this.detail(
							`${category.name}, ${monthLabel(bar.key)}`,
							this.transactions.filter(transaction => ids.has(transaction.id) && transaction.date.startsWith(bar.key)).map(transaction => transaction.id),
						);
					},
					bars: review.span.months.map((month, index) => ({
						key: month,
						month,
						label: shortMonth(month),
						value: category.months[index],
						detail: `<b>${monthLabel(month)}</b><br>${money(category.months[index])}`,
					})),
				}).elem,
				new BarList({
					rows: category.places.map(place => ({
						name: place.name,
						amount: place.amount,
						color: OUT,
						key: place.key,
						detail: `<b>${escape(place.name)}</b><br>${place.count} charges`,
					})),
					onPick: row => {
						const place = category.places.find(each => each.key === row.key);

						this.detail(`${place.name}, ${category.name}`, place.ids);
					},
				}).elem,
				new Button({
					textContent: `Every ${category.name.toLowerCase()} charge`,
					size: 'small',
					onPointerPress: () => this.detail(category.name, category.ids),
				}).elem,
			);
		};
		const spent = review.categories.filter(category => category.amount > 0);

		return section(
			'Where it went',
			`${spent.length} categories; pick one to see its months and places`,
			new BarList({
				rows: spent.map(category => ({
					name: `${category.name} · ${percent(category.share)}`,
					amount: category.amount,
					color: OUT,
					key: category.key,
					detail: `<b>${escape(category.name)}</b><br>${money(category.amount)} · ${category.count} charges<br>${changeWords(category.amount, category.previous)}<br>${category.places
						.slice(0, 4)
						.map(place => `${escape(place.name)} ${money(place.amount)}`)
						.join('<br>')}`,
				})),
				onPick: row => open(spent.find(category => category.key === row.key)),
			}),
			area,
		);
	}

	/** What grew and what shrank against the same months a year before */
	changesCard(review) {
		if (!review.previous) return null;

		const moved = review.categories
			.filter(category => Math.abs(category.amount - category.previous) >= 300)
			.sort((a, b) => Math.abs(b.amount - b.previous) - Math.abs(a.amount - a.previous))
			.slice(0, 10);

		if (!moved.length) return null;

		return section(
			'Against the year before',
			"The categories that moved most; orange grew, green shrank, each bar as long as the change. Pick one to see this span's charges",
			new BarList({
				keepOrder: true,
				rows: moved.map(category => {
					const change = category.amount - category.previous;

					return {
						name: `${change > 0 ? '▲' : '▼'} ${category.name} · ${money(category.previous)} → ${money(category.amount)}`,
						amount: Math.abs(change),
						color: change > 0 ? OUT : IN,
						key: category.key,
						detail: `<b>${escape(category.name)}</b><br>${change > 0 ? 'Up' : 'Down'} ${money(Math.abs(change))} from the year before<br>${money(category.previous)} → ${money(category.amount)}`,
					};
				}),
				onPick: row => {
					const category = moved.find(each => each.key === row.key);

					this.detail(category.name, category.ids);
				},
			}),
		);
	}
}
