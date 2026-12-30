import {
	Button,
	Component,
	EmptyState,
	List,
	SectionLabel,
	Select,
	Tabs,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { assignTransactions } from '../shared/actuals';
import { isTransfer } from '../shared/ledger';
import { findContracts } from '../shared/contracts';
import { targetFor, targetsOver, versionFor } from '../shared/budgetVersions';
import { monthDetail, monthRange, trendsOf } from '../shared/months';
import { timeSlice } from '../shared/timeSlice';

import { getBudget, getTransactions } from './api';
import BarList from './charts/BarList';
import ColumnChart from './charts/ColumnChart';
import LineChart from './charts/LineChart';
import { miniColumns } from './charts/miniColumns';
import { hoverTooltip } from './charts/tooltip';
import { dateLabel, escape, money, monthLabel } from './format';
import { onLabelsChanged } from './editTransaction';
import { openLineDetail } from './LineDetail';
import { sliceCards, sliceStyles } from './sliceCards';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const STORAGE_KEY = 'budget-visualizer:months';
const IN = moneyIn;
const OUT = moneyOut;
const NET = '#3987e5';

const pad = number => String(number).padStart(2, '0');

const isoMonth = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

const shiftMonth = (month, by) => {
	const [year, number] = month.split('-').map(Number);

	return isoMonth(new Date(year, number - 1 + by, 1));
};

const longMonth = month => new Date(`${month}-01T00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' });

const narrowMonth = month =>
	month.endsWith('-01')
		? month.slice(0, 4)
		: new Date(`${month}-01T00:00`).toLocaleString('en-US', { month: 'narrow' });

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
		// A private window keeps no storage: the page still works, it just starts fresh next time
	}
};

/** Up or down, the last three months against the window's average */
const trendWord = values => {
	if (values.length < 6) return '';

	const recent = values.slice(-3).reduce((sum, value) => sum + value, 0) / 3;
	const average = values.reduce((sum, value) => sum + value, 0) / values.length;

	if (average < 1 || Math.abs(recent - average) < Math.max(10, average * 0.15)) return '';

	return recent > average ? '<span class="up">▲</span>' : '<span class="down">▼</span>';
};

export default class Months extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.controls {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: ${theme.space.sm};

			select { width: auto; }
		}

		.modeTabs {
			width: auto;
			flex-wrap: nowrap;
		}

		.hero.short { color: ${theme.colors.warning}; }

		.dayArea:not(:empty) { margin-top: ${theme.space.md}; }

		${sliceStyles(theme)}

		.planRows, .trendRows {
			display: grid;
			gap: 2px;
		}

		.planRow {
			display: grid;
			grid-template-columns: minmax(7em, 11em) minmax(0, 1fr) 9.5em;
			align-items: center;
			gap: ${theme.space.sm};
			padding: 3px 4px;
			border-radius: 4px;
			cursor: pointer;
			font-size: 0.9em;

			&:hover { background: ${theme.colors.raised}; }

			.track {
				position: relative;
				height: 10px;
				background: ${theme.colors.border};
				border-radius: 4px;
			}

			.fill {
				position: absolute;
				inset: 0 auto 0 0;
				border-radius: 4px;
			}

			.mark {
				position: absolute;
				top: -3px;
				bottom: -3px;
				width: 2px;
				background: ${theme.colors.white};
			}

			.value { text-align: right; font-variant-numeric: tabular-nums; }
			.value small { color: ${theme.colors.muted}; }

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) 8.5em;

				.track { grid-column: 1 / -1; grid-row: 2; }
			}
		}

		.trendRow {
			display: grid;
			grid-template-columns: minmax(7em, 11em) minmax(0, 1fr) 6em 6em 1.2em;
			align-items: center;
			gap: ${theme.space.sm};
			padding: 3px 4px;
			border-radius: 4px;
			cursor: pointer;
			font-size: 0.9em;
			font-variant-numeric: tabular-nums;

			&:hover { background: ${theme.colors.raised}; }

			&.head {
				cursor: default;
				font-size: 0.75em;
				color: ${theme.colors.muted};

				&:hover { background: none; }
			}

			svg { width: 100%; height: 30px; display: block; }
			svg .plan { stroke: ${theme.colors.white}; stroke-width: 1; stroke-dasharray: 3 2; vector-effect: non-scaling-stroke; }
			.number { text-align: right; }
			.muted { color: ${theme.colors.muted}; }
			.up { color: ${OUT}; }
			.down { color: ${IN}; }

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) 5.5em 1.2em;

				svg { grid-column: 1 / -1; grid-row: 2; }
				.planned, .span { display: none; }
			}
		}

		.columnChart svg .column.hover { filter: brightness(1.25); }
	`,
) {
	build() {
		this.body = pageShell(this, 'months');

		const today = new Date();
		const saved = remembered();

		this.current = isoMonth(today);
		this.state = { mode: saved.mode ?? 'month', window: saved.window ?? '12', month: this.current };
		this.controls = new Component({ appendTo: this.body, addClass: ['controls'] });
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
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
				action: {
					textContent: 'Try again',
					onPointerPress: () => {
						this.content.empty();
						this.load();
					},
				},
			});

			return;
		}

		const summary = budget.body;
		const monthly = Object.fromEntries(
			summary.lines.groups.flatMap(group => group.items.map(item => [item.id, item.amount])),
		);

		this.summary = summary;
		this.transactions = transactions.body;
		this.lines = summary.plan.lines.map(line => ({ ...line, monthly: monthly[line.id] ?? (Number(line.amount) || 0) }));
		this.income = summary.plan.income;
		this.versions = summary.plan.budgetVersions ?? [];
		this.people = summary.plan.people ?? [];
		this.contracts = null;
		this.first = this.transactions.at(-1)?.date.slice(0, 7) ?? this.current;

		if (!this.transactions.length) {
			new EmptyState({
				appendTo: this.content,
				icon: 'file-import',
				title: 'No transactions yet',
				message: 'Drop a bank export into the transactions folder',
			});

			return;
		}

		this.show();
	}

	set(changes) {
		Object.assign(this.state, changes);
		remember({ mode: this.state.mode, window: this.state.window });
		this.show();
	}

	show() {
		this.showControls();
		this.content.empty();

		if (this.state.mode === 'trends') this.showTrends();
		else this.showMonth();
	}

	windowOptions() {
		const years = [];

		for (let year = Number(this.current.slice(0, 4)); year >= Number(this.first.slice(0, 4)); year--)
			years.push({
				label: year === Number(this.current.slice(0, 4)) ? `${year} so far` : String(year),
				value: String(year),
			});

		return [
			{
				label: 'Recent',
				options: ['6', '12', '24', '36'].map(count => ({ label: `Last ${count} months`, value: count })),
			},
			{ label: 'A year', options: years },
		];
	}

	/** The months a window covers: the last few whole ones, or one calendar year (its whole months so far) */
	windowMonths() {
		const { window } = this.state;
		const lastWhole = shiftMonth(this.current, -1);

		if (window.length === 4) {
			const end = window === this.current.slice(0, 4) ? lastWhole : `${window}-12`;

			return monthRange(`${window}-01` < this.first ? this.first : `${window}-01`, end);
		}

		const start = shiftMonth(lastWhole, 1 - Number(window));

		return monthRange(start < this.first ? this.first : start, lastWhole);
	}

	showControls() {
		const { state } = this;

		this.controls.empty();
		this.controls.elem.append(
			new Tabs({
				variant: 'segmented',
				addClass: ['modeTabs'],
				tabs: [
					{ id: 'month', label: 'A month' },
					{ id: 'trends', label: 'Trends' },
				],
				selected: state.mode,
				onChange: event => this.set({ mode: event.value }),
			}).elem,
		);

		if (state.mode === 'trends') {
			this.controls.elem.append(
				new Select({
					'aria-label': 'Which months to look across',
					options: this.windowOptions(),
					value: state.window,
					onChange: event => this.set({ window: event.target.value }),
				}).elem,
			);

			return;
		}

		const months = monthRange(this.first, this.current).reverse();

		this.controls.elem.append(
			new Button({
				icon: 'chevron-left',
				variant: 'flat',
				'aria-label': 'The month before',
				disabled: state.month <= this.first,
				onPointerPress: () => this.set({ month: shiftMonth(state.month, -1) }),
			}).elem,
			new Select({
				'aria-label': 'Which month',
				options: months.map(month => ({ label: longMonth(month), value: month })),
				value: state.month,
				onChange: event => this.set({ month: event.target.value }),
			}).elem,
			new Button({
				icon: 'chevron-right',
				variant: 'flat',
				'aria-label': 'The month after',
				disabled: state.month >= this.current,
				onPointerPress: () => this.set({ month: shiftMonth(state.month, 1) }),
			}).elem,
		);
	}

	/** A line's (or the unbudgeted's) transactions over two years, the way LineDetail opens them */
	openLine(id, name, planned) {
		openLineDetail({
			title: name,
			planned: planned || undefined,
			pick: transactions =>
				assignTransactions(
					transactions.filter(transaction => transaction.amount < 0 && !isTransfer(transaction)),
					this.lines,
				).get(id),
		});
	}

	showMonth() {
		const { month } = this.state;
		// Judged by the budget that held that month
		const version = versionFor(month, this.versions);
		const lines = version ? this.lines.map(line => ({ ...line, monthly: targetFor(line, month, this.versions) })) : this.lines;
		const detail = { ...monthDetail({ transactions: this.transactions, lines, income: this.income }, month), version };
		const underway = month === this.current;
		const today = new Date();
		const planned = this.summary.net;

		this.content.elem.append(
			section(
				longMonth(month),
				underway
					? `So far: day ${today.getDate()} of ${detail.days.length}`
					: `${detail.count.toLocaleString('en-US')} transactions, not counting transfers between your accounts`,
				new Component({
					addClass: ['headline'],
					innerHTML: `
						<div class="hero${detail.net < 0 ? ' short' : ''}">${money(detail.net, { signed: true })}</div>
						<div class="stat"><span>Came in</span><b>${money(detail.in)}</b></div>
						<div class="stat"><span>Went out</span><b>${money(detail.out)}</b></div>
						<div class="stat"><span>The plan</span><b>${money(planned, { signed: true })}</b></div>`,
				}),
			).elem,
			section(
				'Day by day',
				'Money out each day; pick a day to see it',
				new ColumnChart({
					color: OUT,
					bars: detail.days.map(day => ({
						key: day.day,
						label: String(day.day),
						short: String(day.day),
						value: day.out,
						detail: `<b>${dateLabel(`${month}-${pad(day.day)}`)}</b><br>${money(day.out)} out${day.in ? `<br>${money(day.in)} in` : ''}`,
					})),
					onPick: bar => this.showDay(`${month}-${pad(bar.key)}`),
				}),
				(this.dayArea = new Component({ addClass: ['dayArea'] })),
			).elem,
			this.planCard(detail).elem,
			...this.restOfMonth(detail),
			...this.sliceCards(month),
		);
	}

	/** The month across everything else: paychecks, bills, cards, people, the house, and what was worth a look */
	sliceCards(month) {
		this.contracts ??= findContracts(this.transactions, { people: this.people });

		const { pay, power, rentals } = this.summary;
		const slice = timeSlice({
			from: month,
			to: month,
			transactions: this.transactions,
			lines: this.lines,
			contracts: this.contracts,
			people: this.people,
			pay,
			power,
			rentals,
		});
		const cards = sliceCards(slice, ['pay', 'bills', 'cards', 'people', 'home', 'flags']);

		if (!cards.length) return [];

		return [new SectionLabel({ textContent: 'The month across everything' }).elem, ...cards];
	}


	showDay(date) {
		const list = this.transactions.filter(transaction => transaction.date === date && !isTransfer(transaction));

		this.dayArea.empty();
		this.dayArea.elem.append(
			new SectionLabel({ textContent: dateLabel(date) }).elem,
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: list.length
					? list.map(transaction => ({
							innerHTML: `<span class="when">${escape(transaction.account ?? '')}</span><span>${escape(transaction.payee)}<small>${escape(transaction.category ?? '')}</small></span><b>${money(transaction.amount, { signed: true })}</b>`,
						}))
					: ['Nothing that day'],
			}).elem,
		);
	}

	planCard(detail) {
		const rows = detail.lines
			.filter(line => line.actual > 0)
			.sort((a, b) => b.actual - a.actual || b.planned - a.planned);
		const longest = Math.max(...rows.map(line => Math.max(line.actual, line.planned)), 1);
		const over = rows.filter(line => line.planned && line.actual > line.planned);
		const element = new Component({ addClass: ['planRows'] });

		// Each line a row the pointer or the keyboard presses to open it
		element.elem.append(
			...rows.map(
				(line, index) =>
					new Component({
						addClass: ['planRow'],
						'data-index': index,
						pressable: true,
						onPointerPress: () => this.openLine(line.id, line.name, line.planned),
						innerHTML: `
							<span>${escape(line.name)}</span>
							<span class="track">
								<span class="fill" style="width: max(${line.actual ? 3 : 0}px, ${(line.actual / longest) * 100}%); background: ${line.planned && line.actual > line.planned ? OUT : NET}"></span>
								${line.planned ? `<span class="mark" style="left: calc(${(line.planned / longest) * 100}% - 1px)"></span>` : ''}
							</span>
							<span class="value">${money(line.actual)}<small> of ${money(line.planned)}</small></span>`,
					}).elem,
			),
		);
		hoverTooltip(element.elem, event => {
			const line = rows[event.target.closest('.planRow')?.dataset.index];

			if (!line) return null;

			const payees = [...new Set(line.transactions.map(transaction => transaction.payee))].slice(0, 4);

			return `<b>${escape(line.name)}</b><br>${money(line.actual)} of ${money(line.planned)} planned · ${line.transactions.length} charge${line.transactions.length === 1 ? '' : 's'}${payees.length ? `<br>${payees.map(escape).join(', ')}` : ''}`;
		});

		const unseen = detail.lines.filter(line => !line.actual && line.planned > 0);

		return section(
			'Against the plan',
			`Each line's spending this month; the white mark is its plan${detail.version ? ` in the ${detail.version.name} budget` : ''}${over.length ? ` · ${over.length} over (${money(over.reduce((sum, line) => sum + line.actual - line.planned, 0))})` : ''}`,
			element,
			unseen.length
				? new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `Nothing yet: ${unseen.map(line => `${line.name} (${money(line.planned)})`).join(', ')}`,
					})
				: null,
		);
	}

	restOfMonth(detail) {
		const cards = [];

		if (detail.unplanned.length) {
			cards.push(
				section(
					'Not in the budget',
					`${money(detail.unplanned.reduce((sum, entry) => sum + entry.actual, 0))} no line claims, by category`,
					new BarList({
						rows: detail.unplanned.map(entry => ({
							name: entry.category,
							amount: entry.actual,
							color: '#8f8f8f',
							key: entry.category,
							detail: `<b>${escape(entry.category)}</b><br>${entry.transactions
								.slice(0, 5)
								.map(transaction => `${escape(transaction.payee)} ${money(-transaction.amount)}`)
								.join('<br>')}`,
						})),
					}),
				),
			);
		}

		cards.push(
			section(
				'Biggest charges',
				null,
				new List({
					noStyle: true,
					addClass: ['upcoming'],
					items: detail.biggest.map(transaction => ({
						innerHTML: `<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape([transaction.category, transaction.account].filter(Boolean).join(' · '))}</small></span><b>${money(-transaction.amount)}</b>`,
					})),
				}),
			),
			section(
				'Money in',
				detail.income.map(line => `${line.name} ${money(line.actual)}`).join(' · ') || 'Nothing came in',
				new List({
					noStyle: true,
					addClass: ['upcoming'],
					items: detail.incoming.slice(0, 12).map(transaction => ({
						innerHTML: `<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape(transaction.account ?? '')}</small></span><b>${money(transaction.amount)}</b>`,
					})),
				}),
			),
		);

		return [
			new Component({ addClass: ['grid'], append: cards.slice(-2) }).elem,
			...cards.slice(0, -2).map(card => card.elem),
		];
	}

	showTrends() {
		const months = this.windowMonths();

		if (!months.length) {
			this.content.elem.append(
				new EmptyState({
					icon: 'chart-line',
					title: 'No whole months here yet',
					message: 'Trends start once a month of transactions is complete',
				}).elem,
			);

			return;
		}

		// Each line's plan is the average of what the budgets that held over these months gave it
		const targets = targetsOver(this.lines, months, this.versions);
		const trends = trendsOf(
			{ transactions: this.transactions, lines: this.lines.map(line => ({ ...line, monthly: this.versions.length ? targets[line.id].average : line.monthly })) },
			months,
		);
		const average = key => trends.months.reduce((sum, month) => sum + month[key], 0) / months.length;
		const short = trends.months.filter(month => month.net < 0).length;
		const worst = [...trends.months].sort((a, b) => a.net - b.net)[0];
		const best = [...trends.months].sort((a, b) => b.net - a.net)[0];
		const span = `${monthLabel(months[0])}–${monthLabel(months.at(-1))}`;

		this.content.elem.append(
			section(
				`A month on average, ${span}`,
				`${months.length} whole month${months.length === 1 ? '' : 's'}, not counting transfers between your accounts`,
				new Component({
					addClass: ['headline'],
					innerHTML: `
						<div class="hero${average('net') < 0 ? ' short' : ''}">${money(average('net'), { signed: true })}</div>
						<div class="stat"><span>Came in</span><b>${money(average('in'))}</b></div>
						<div class="stat"><span>Went out</span><b>${money(average('out'))}</b></div>
						<div class="stat"><span>Came up short</span><b>${short} of ${months.length} months</b></div>
						<div class="stat"><span>Best</span><b>${money(best.net, { signed: true })} · ${monthLabel(best.month)}</b></div>
						<div class="stat"><span>Worst</span><b>${money(worst.net, { signed: true })} · ${monthLabel(worst.month)}</b></div>`,
				}),
			).elem,
			section(
				'In and out',
				'Each month',
				new LineChart({
					label: 'Money in and out each month',
					events: this.summary.plan.events,
					series: [
						{ name: 'In', color: IN, points: trends.months.map(month => ({ month: month.month, value: month.in })) },
						{ name: 'Out', color: OUT, points: trends.months.map(month => ({ month: month.month, value: month.out })) },
					],
				}),
				new Component({
					tag: 'p',
					addClass: ['legend'],
					innerHTML: `<span><i style="background: ${IN}"></i>In</span><span><i style="background: ${OUT}"></i>Out</span>`,
				}),
			).elem,
			section(
				'Left over',
				'In less out, each month; pick one to look at it',
				new ColumnChart({
					color: NET,
					events: this.summary.plan.events,
					bars: trends.months.map(month => ({
						key: month.month,
						month: month.month,
						label: monthLabel(month.month),
						short: narrowMonth(month.month),
						value: month.net,
						detail: `<b>${longMonth(month.month)}</b><br>${money(month.in)} in, ${money(month.out)} out<br>${money(month.net, { signed: true })}`,
					})),
					onPick: bar => this.set({ mode: 'month', month: bar.key }),
				}),
			).elem,
			this.trendsCard(trends, months).elem,
		);
	}

	trendsCard(trends, months) {
		const rows = trends.lines
			.filter(line => line.average >= 1 || line.planned > 0)
			.sort((a, b) => b.average - a.average);
		const element = new Component({ addClass: ['trendRows'] });

		element.elem.innerHTML = `
			<div class="trendRow head"><span>Line</span><span class="span">${escape(monthLabel(months[0]))} → ${escape(monthLabel(months.at(-1)))}</span><span class="number">a month</span><span class="number planned">plan</span><span></span></div>`;
		// Each line a row the pointer or the keyboard presses to open it
		element.elem.append(
			...rows.map(
				(line, index) =>
					new Component({
						addClass: ['trendRow'],
						'data-index': index,
						pressable: true,
						onPointerPress: () => this.openLine(line.id, line.name, line.planned),
						innerHTML: `
							<span>${escape(line.name)}</span>
							${miniColumns(line.values, line.planned)}
							<span class="number">${money(line.average)}</span>
							<span class="number muted planned">${line.planned ? money(line.planned) : ''}</span>
							${trendWord(line.values)}`,
					}).elem,
			),
		);
		hoverTooltip(element.elem, event => {
			const line = rows[event.target.closest('.trendRow:not(.head)')?.dataset.index];
			const at = event.target.closest('rect')?.dataset.index;

			if (!line) return null;

			if (at !== undefined)
				return `<b>${escape(line.name)}</b> · ${longMonth(months[at])}<br>${money(line.values[at])}${line.planned ? ` of ${money(line.planned)} planned` : ''}`;

			return `<b>${escape(line.name)}</b><br>${money(line.average)} a month${line.planned ? `, plan ${money(line.planned)}` : ''}<br>pick to see every transaction`;
		});

		const unseen = trends.lines.filter(line => line.average < 1 && line.planned > 0);

		return section(
			'Every line, month by month',
			'Columns over the dashed plan line run orange; ▲ ▼ mark the last three months against the average',
			element,
			unseen.length
				? new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `Nothing in these months: ${unseen.map(line => `${line.name} (${money(line.planned)})`).join(', ')}`,
					})
				: null,
		);
	}
}
