import {
	Button,
	Component,
	EmptyState,
	FormDialog,
	Notify,
	Select,
	Table,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { findContracts } from '../shared/contracts';
import { monthRange } from '../shared/months';
import { SLICE_KINDS, compareSlices, timeSlice } from '../shared/timeSlice';

import { getBudget, getTransactions, plan } from './api';
import { onLabelsChanged } from './editTransaction';
import { money, monthLabel } from './format';
import { sliceCards, sliceStyles } from './sliceCards';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const STORAGE_KEY = 'budget-visualizer:slices';

const remembered = () => {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
	} catch {
		return {};
	}
};

const remember = state => {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		// A private window keeps no storage: the slice starts on the last twelve months next time
	}
};

const pad = number => String(number).padStart(2, '0');

const monthOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

const monthsAgo = count => {
	const date = new Date();

	date.setMonth(date.getMonth() - count);

	return monthOf(date);
};

const spanWords = slice =>
	slice.from === slice.to
		? monthLabel(slice.from)
		: `${monthLabel(slice.from)} to ${monthLabel(slice.to)} · ${slice.months} months`;

const listOf = response => (Array.isArray(response.body) ? response.body : Object.values(response.body ?? {}));

/**
 * Any span of months across everything, with what's shown picked by kind; spans can be saved by name and put side by
 * side, a month's worth of each, so one stretch compares fairly with another (one tenant's stay against the next)
 */
export default class Slices extends styled(
	View,
	theme => `
		${viewStyles(theme)}
		${sliceStyles(theme)}

		.controls {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: ${theme.space.sm};

			select { width: auto; }
		}

		.saved .meta { align-self: center; margin-right: ${theme.space.xs}; }

		.picks, .kinds, .saved {
			display: flex;
			flex-wrap: wrap;
			gap: ${theme.space.xs};
			margin-top: ${theme.space.sm};
		}

		.compare table { width: 100%; font-variant-numeric: tabular-nums; }

		.compare th, .compare td { padding: ${theme.space.xs} ${theme.space.sm}; text-align: right; }

		.compare th:first-child, .compare td:first-child { text-align: left; }

		.compare .more { color: ${moneyOut}; }

		.compare .less { color: ${moneyIn}; }
	`,
) {
	build() {
		this.body = pageShell(this, 'slices');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.state = {
			from: monthsAgo(12),
			to: monthsAgo(1),
			show: SLICE_KINDS.map(kind => kind.key),
			compare: '',
			...remembered(),
		};
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, budget, saved] = await Promise.all([getTransactions(), getBudget(), plan.slices.list()]);
		// A server mid-restart can answer with something that isn't the budget: wait and ask again, a few times
		const incomplete = !budget.body?.plan || !Array.isArray(transactions.body);

		if (incomplete && (this.tries = (this.tries ?? 0) + 1) <= 3) {
			setTimeout(() => this.load(), 1500);

			return;
		}

		this.tries = 0;

		const refused =
			failureReason(transactions) ??
			failureReason(budget) ??
			failureReason(saved) ??
			(incomplete ? 'The server answered without the budget' : undefined);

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

		const summary = budget.body;

		this.summary = summary;
		this.transactions = transactions.body;
		this.saved = listOf(saved);
		this.people = summary.plan.people ?? [];
		this.contracts = findContracts(this.transactions, { people: this.people });
		this.first = this.transactions.at(-1)?.date.slice(0, 7) ?? monthsAgo(0);
		this.show();
	}

	set(changes) {
		Object.assign(this.state, changes);
		remember(this.state);
		this.show();
	}

	sliceOf({ from, to }) {
		const { pay, power, rentals, plan: records } = this.summary;

		return timeSlice({
			from,
			to,
			transactions: this.transactions,
			lines: records.lines,
			contracts: this.contracts,
			people: this.people,
			pay,
			power,
			rentals,
		});
	}

	/** Spans worth a tap: recent stretches, whole years, and each tenant's stay in the house you rent out */
	quickPicks() {
		const now = monthsAgo(0);
		const year = Number(now.slice(0, 4));
		const stays = (this.summary.rentals ?? []).flatMap(rental => rental.stays).map(stay => ({
			label: stay.name,
			from: stay.from.slice(0, 7),
			to: (stay.to || now).slice(0, 7),
		}));

		const shiftMonths = (month, count) => {
			const [y, m] = month.split('-').map(Number);
			const date = new Date(y, m - 1 + count, 1);

			return monthOf(date);
		};
		// Each event behind: the year before it and the year after, to save and put side by side
		const events = (this.summary.plan.events ?? [])
			.filter(event => event.date?.slice(0, 7) <= now)
			.sort((a, b) => b.date.localeCompare(a.date))
			.slice(0, 6)
			.flatMap(event => {
				const month = event.date.slice(0, 7);
				const after = shiftMonths(month, 11) < now ? shiftMonths(month, 11) : now;

				return [
					{ label: `Year before ${event.name}`, from: shiftMonths(month, -12), to: shiftMonths(month, -1) },
					{ label: `Since ${event.name}`, from: month, to: after },
				];
			});

		return [
			{ label: 'This month', from: now, to: now },
			{ label: 'Last month', from: monthsAgo(1), to: monthsAgo(1) },
			{ label: 'Last 3 months', from: monthsAgo(3), to: monthsAgo(1) },
			{ label: 'Last 12 months', from: monthsAgo(12), to: monthsAgo(1) },
			{ label: String(year), from: `${year}-01`, to: now },
			{ label: String(year - 1), from: `${year - 1}-01`, to: `${year - 1}-12` },
			...stays,
			...events,
		];
	}

	show() {
		const { state } = this;
		const months = monthRange(this.first, monthsAgo(0)).reverse();
		const options = months.map(month => ({ label: monthLabel(month), value: month }));
		const slice = this.sliceOf(state);
		const compared = this.saved.find(each => each.id === state.compare);

		this.content.empty();

		// What's shown, by kind: each one a filter that's on or off
		const kinds = new Component({
			addClass: ['kinds'],
			append: SLICE_KINDS.map(kind => {
				const on = state.show.includes(kind.key);

				return new Button({
					textContent: kind.label,
					variant: 'chip',
					pressed: on,
					onPointerPress: () =>
						this.set({
							show: on
								? state.show.filter(key => key !== kind.key)
								: SLICE_KINDS.map(each => each.key).filter(key => key === kind.key || state.show.includes(key)),
						}),
				});
			}),
		});

		this.content.elem.append(
			section(
				'Slices',
				'Any span of months across everything. Save one to come back to it, or to put another beside it',
				new Component({
					addClass: ['controls'],
					append: [
						new Select({
							'aria-label': 'First month',
							options,
							value: state.from,
							onChange: event => this.set({ from: event.target.value }),
						}),
						new Component({ tag: 'span', textContent: 'to' }),
						new Select({
							'aria-label': 'Last month',
							options,
							value: state.to,
							onChange: event => this.set({ to: event.target.value }),
						}),
						new Button({ textContent: 'Save this slice', onPointerPress: () => this.save() }),
					],
				}),
				new Component({
					addClass: ['picks'],
					append: this.quickPicks().map(
						pick =>
							new Button({
								textContent: pick.label,
								variant: 'chip',
								pressed: state.from === pick.from && state.to === pick.to,
								onPointerPress: () => this.set({ from: pick.from, to: pick.to }),
							}),
					),
				}),
				kinds,
				this.saved.length
					? new Component({
							addClass: ['saved'],
							append: [new Component({ tag: 'span', addClass: ['meta'], textContent: 'Saved:' }), ...this.saved.map(
								each =>
									new Button({
										textContent: each.name,
										variant: 'chip',
										pressed: state.from === each.from && state.to === each.to,
										tooltip: `${each.from} to ${each.to}${each.note ? ` · ${each.note}` : ''}`,
										onPointerPress: () =>
											this.set({ from: each.from, to: each.to, show: each.show?.length ? each.show : state.show }),
									}),
							)],
						})
					: null,
			).elem,
		);

		if (state.show.includes('money'))
			this.content.elem.append(
				section(
					spanWords(slice),
					`${slice.money.count.toLocaleString('en-US')} transactions, not counting transfers between your accounts`,
					new Component({
						addClass: ['headline'],
						innerHTML: [
							['Came in', slice.money.in],
							['Went out', slice.money.out],
							['Left over', slice.money.in - slice.money.out],
						]
							.map(
								([label, value]) =>
									`<div class="stat"><span>${label}</span><b>${money(value, { signed: label === 'Left over' })}</b>${slice.months > 1 ? `<span>${money(value / slice.months, { signed: label === 'Left over' })}/mo</span>` : ''}</div>`,
							)
							.join(''),
					}),
				).elem,
			);

		this.content.elem.append(...sliceCards(slice, state.show));

		if (this.saved.length) this.content.elem.append(this.compareCard(slice, compared).elem);
	}

	/** This slice beside a saved one, a month's worth of each */
	compareCard(slice, compared) {
		const { state } = this;
		const picker = new Select({
			'aria-label': 'Saved slice to compare with',
			options: [
				{ label: 'Pick a saved slice', value: '' },
				...this.saved.map(each => ({ label: `${each.name} (${each.from} to ${each.to})`, value: each.id })),
			],
			value: state.compare,
			onChange: event => this.set({ compare: event.target.value }),
		});
		const parts = [
			new Component({
				addClass: ['controls'],
				append: [
					picker,
					compared &&
						new Button({
							textContent: 'Forget this saved slice',
							size: 'small',
							onPointerPress: () => this.forget(compared),
						}),
				].filter(Boolean),
			}),
		];

		if (compared) {
			const other = this.sliceOf(compared);
			const shown = new Set(state.show);
			const rows = compareSlices(slice, other).filter(row => shown.has(row.kind));
			const format = (row, value) => {
				if (value == null) return '—';

				return /kWh/.test(row.name) ? `${Math.round(value).toLocaleString('en-US')}` : money(value);
			};
			const difference = row => {
				if (row.a == null || row.b == null) return '';

				const gap = row.a - row.b;

				if (Math.abs(gap) < 1) return 'same';

				// For money in, more is better; for everything that costs, less is
				const good = /came in|left over|pay landed|rent in|nets/i.test(row.name) ? gap > 0 : gap < 0;

				return `<span class="${good ? 'less' : 'more'}">${gap > 0 ? '+' : '−'}${format(row, Math.abs(gap))}</span>`;
			};

			parts.push(
				new Table({
					data: rows,
					columns: [
						{ key: 'name', content: "A month's worth" },
						{ key: 'a', content: 'This slice', dataColumn: ({ rowData }) => ({ textContent: format(rowData, rowData.a) }) },
						{ key: 'b', content: compared.name, dataColumn: ({ rowData }) => ({ textContent: format(rowData, rowData.b) }) },
						{ key: 'difference', content: 'Difference', dataColumn: ({ rowData }) => ({ innerHTML: difference(rowData) }) },
					],
				}),
			);
		}

		const card = section(
			'Compare',
			compared
				? `${spanWords(slice)} against ${compared.name} (${spanWords(this.sliceOf(compared))}), each a month at a time`
				: 'Put this slice beside one you saved, each a month at a time',
			...parts,
		);

		card.elem.classList.add('compare');

		return card;
	}

	async forget(saved) {
		const removed = await plan.slices.delete(saved.id);
		const refused = failureReason(removed);

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not forget it: ${refused}` });

			return;
		}

		this.saved = this.saved.filter(each => each.id !== saved.id);
		this.set({ compare: '' });
		new Notify({
			content: `Forgot ${saved.name}`,
			timeout: 6000,
			actions: [{ textContent: 'Undo', onPointerPress: () => this.restore(saved) }],
		});
	}

	/** Save a forgotten slice again, as it was */
	async restore({ name, note, from, to, show }) {
		const saved = await plan.slices.create({ name, note, from, to, show });
		const refused = failureReason(saved);

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not bring it back: ${refused}` });

			return;
		}

		this.saved = [...this.saved, saved.body];
		this.set({ compare: saved.body.id });
	}

	save() {
		const { state } = this;

		new FormDialog({
			header: 'Save this slice',
			inputs: [
				{
					key: 'name',
					label: 'Name',
					placeholder: 'Kim and Jo in the rental',
					validate: value => (String(value ?? '').trim() ? null : 'Give it a name'),
				},
				{ key: 'note', label: 'Note' },
			],
			data: { name: '', note: '' },
			onSave: async body => {
				const saved = await plan.slices.create({
					name: String(body.name ?? '').trim(),
					note: String(body.note ?? '').trim(),
					from: state.from,
					to: state.to,
					show: state.show,
				});
				// A refused save shows on the dialog's failure line
				if (failureReason(saved)) return saved;

				this.saved = [...this.saved, saved.body];
				this.show();

				return saved;
			},
		});
	}
}
