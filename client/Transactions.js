import {
	Button,
	Card,
	Component,
	EmptyState,
	Input,
	Select,
	Table,
	Tabs,
	View,
	debounce,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import {
	PERSPECTIVES,
	RANGES,
	filterTransactions,
	groupTransactions,
	rangeFor,
	sortTransactions,
	totalsOf,
} from '../shared/ledger';

import { getTransactions } from './api';
import { categoryCounts, editTransaction, onLabelsChanged } from './editTransaction';
import BarList from './charts/BarList';
import ColumnChart from './charts/ColumnChart';
import { escape, money } from './format';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const PAGE = 100;

const DIRECTIONS = { out: 'Money out', in: 'Money in', all: 'Both (net)' };

const COLORS = { out: moneyOut, in: moneyIn, all: '#3987e5' };

const DEFAULTS = {
	search: '',
	account: '',
	category: '',
	direction: 'out',
	range: '12m',
	transfers: false,
	perspective: 'month',
	sort: 'date',
	sortDirection: 'desc',
};

const monthName = key => new Date(`${key}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' });

// Under a column: a few months show each name, many show only each January; years show whole, weekdays shortened
const columnLabel = (perspective, key, count) => {
	if (perspective === 'year') return key;

	if (perspective === 'weekday') return key.slice(0, 3);

	if (count <= 14) return monthName(key).replace(/ \d{2}(\d{2})$/, " '$1");

	return key.endsWith('-01') ? key.slice(0, 4) : '';
};

const shortDay = iso =>
	new Date(`${iso}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });

export default class Transactions extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.filters {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: ${theme.space.sm};

			> input[type='search'] {
				flex: 1 1 100%;
			}

			> select {
				width: auto;
				flex: 1 1 150px;
				min-width: 0;
			}

			> button {
				flex: 0 0 auto;
			}
		}

		.pickable .row,
		.pickable .columnHit {
			cursor: pointer;
		}

		.columnChart svg {
			.columnHit { fill: transparent; }
			.column.hover { filter: brightness(1.25); }
		}

		.perspectiveTabs {
			margin: ${theme.space.sm} 0 ${theme.space.md};
			/* No width of its own to give, so a long row of choices scrolls instead of widening the card */
			width: 0;
			min-width: 100%;
			box-sizing: border-box;
			overflow-x: auto;
			flex-wrap: nowrap;
			scrollbar-width: none;
		}

		.ledger {
			overflow-x: auto;

			.items { display: block; color: ${theme.colors.muted}; font-size: 0.8em; max-width: 46ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

			table {
				width: 100%;
				border-collapse: collapse;
				font-size: 0.9em;
			}

			td, th {
				padding: ${theme.space.xs} ${theme.space.sm};
				text-align: left;
				white-space: nowrap;
			}

			td.payee {
				white-space: normal;
				min-width: 12em;
			}

			td.amount, th.amount {
				text-align: right;
				font-variant-numeric: tabular-nums;
			}

			td.in { color: ${theme.colors.success}; }

			tr + tr td {
				border-top: 1px solid ${theme.colors.border};
			}

			.muted { color: ${theme.colors.muted}; }
		}

		.more {
			margin-top: ${theme.space.md};
		}
	`,
) {
	build() {
		this.body = pageShell(this, 'transactions');
		this.load();
	}

	async load() {
		const loading = new EmptyState({ loading: true, appendTo: this.body });
		const response = await getTransactions();
		const refused = failureReason(response);

		loading.destroy();

		if (refused) {
			const failed = new EmptyState({
				appendTo: this.body,
				icon: 'triangle-exclamation',
				title: 'Could not read the transactions',
				message: refused,
				action: {
					textContent: 'Try again',
					onPointerPress: () => {
						failed.destroy();
						this.load();
					},
				},
			});

			return;
		}

		if (!response.body.length) {
			new EmptyState({
				appendTo: this.body,
				icon: 'file-import',
				title: 'No transactions yet',
				message: 'Drop a bank export (CSV) into the transactions folder and reload',
			});

			return;
		}

		this.all = response.body;
		this.state = { ...DEFAULTS, ...rangeFor(DEFAULTS.range) };
		onLabelsChanged(this, async () => {
			const fresh = await getTransactions();

			if (failureReason(fresh)) return;

			this.all = fresh.body;
			this.update();
		});
		this.buildFilters();
		this.stats = new Component({ appendTo: this.body });
		this.perspective = new Component({ appendTo: this.body });
		this.table = new Component({ appendTo: this.body });
		this.update();
	}

	set(changes) {
		Object.assign(this.state, changes);
		this.update();
	}

	buildFilters() {
		const { all, state } = this;
		const accounts = [...new Set(all.map(transaction => transaction.account))].sort();
		const groups = new Map();

		for (const { parentCategory, category } of all) {
			const parent = parentCategory || category || 'Uncategorized';

			if (!groups.has(parent)) groups.set(parent, new Set());

			if (category && category !== parent) groups.get(parent).add(category);
		}

		const categoryOptions = [
			{ label: 'Every category', value: '' },
			...[...groups.keys()].sort().map(parent => ({
				label: parent,
				options: [
					{ label: `All of ${parent}`, value: `parent:${parent}` },
					...[...groups.get(parent)].sort().map(category => ({ label: category, value: category })),
				],
			})),
		];

		this.filterControls = {
			search: new Input({
				type: 'search',
				placeholder: 'Search payees, categories, or an amount like 25.00',
				'aria-label': 'Search transactions',
				value: state.search,
				onInput: debounce(event => this.set({ search: event.target.value }), 200),
			}),
			range: new Select({
				'aria-label': 'Dates',
				options: [
					...Object.entries(RANGES).map(([value, label]) => ({ label, value })),
					{ label: 'Picked dates', value: 'custom' },
				],
				value: state.range,
				onChange: event =>
					this.set({
						range: event.target.value,
						...rangeFor(event.target.value),
						...(event.target.value === 'all' && { from: '', to: '' }),
					}),
			}),
			direction: new Select({
				'aria-label': 'Money out or in',
				options: Object.entries(DIRECTIONS).map(([value, label]) => ({ label, value })),
				value: state.direction,
				onChange: event => this.set({ direction: event.target.value }),
			}),
			account: new Select({
				'aria-label': 'Account',
				options: [
					{ label: 'Every account', value: '' },
					...accounts.map(account => ({ label: account, value: account })),
				],
				value: state.account,
				onChange: event => this.set({ account: event.target.value }),
			}),
			transfers: new Select({
				'aria-label': 'Transfers between your own accounts',
				options: [
					{ label: 'Transfers hidden', value: '' },
					{ label: 'Transfers shown', value: 'shown' },
				],
				value: state.transfers ? 'shown' : '',
				onChange: event => this.set({ transfers: event.target.value === 'shown' }),
			}),
			category: new Select({
				'aria-label': 'Category',
				options: categoryOptions,
				value: state.category,
				onChange: event => this.set({ category: event.target.value }),
			}),
		};

		new Card({
			appendTo: this.body,
			append: new Component({
				addClass: ['filters'],
				append: [
					...Object.values(this.filterControls),
					new Button({
						textContent: 'Clear',
						variant: 'flat',
						onPointerPress: () => {
							this.body.empty();
							this.load();
						},
					}),
				],
			}),
		});
	}

	/** Narrow to what was picked in a chart, and say so in the filter it lands in */
	narrow(perspective, key) {
		const { filterControls } = this;

		if (perspective === 'month') {
			const [year, month] = key.split('-').map(Number);
			const last = new Date(year, month, 0).getDate();

			filterControls.range.options.value = 'custom';
			this.set({ range: 'custom', from: `${key}-01`, to: `${key}-${last}`, perspective: 'category' });
		} else if (perspective === 'year') {
			filterControls.range.options.value = 'custom';
			this.set({ range: 'custom', from: `${key}-01-01`, to: `${key}-12-31`, perspective: 'month' });
		} else if (perspective === 'parent' || perspective === 'category') {
			const value = perspective === 'parent' ? `parent:${key}` : key;

			filterControls.category.options.value = value;
			this.set({ category: value, perspective: perspective === 'parent' ? 'category' : 'payee' });
		} else if (perspective === 'account') {
			filterControls.account.options.value = key;
			this.set({ account: key, perspective: 'category' });
		} else if (perspective === 'payee') {
			filterControls.search.options.value = key;
			this.set({ search: key, perspective: 'month' });
		}
	}

	update() {
		const { state } = this;
		const filtered = filterTransactions(this.all, state);
		const totals = totalsOf(filtered, state.direction);

		this.renderStats(totals);
		this.renderPerspective(filtered);
		this.renderTable(filtered, PAGE);
	}

	renderStats({ total, count, months, perMonth }) {
		const { direction } = this.state;

		this.stats.empty();
		this.stats.elem.append(
			section(
				direction === 'all' ? 'Net' : DIRECTIONS[direction],
				null,
				new Component({
					addClass: ['headline'],
					innerHTML: `
						<div class="hero">${money(total, { signed: direction === 'all' })}</div>
						<div class="stat"><span>Transactions</span><b>${count.toLocaleString('en-US')}</b></div>
						<div class="stat"><span>A month on average</span><b>${money(perMonth)}</b></div>
						<div class="stat"><span>Months</span><b>${months}</b></div>`,
				}),
			).elem,
		);
	}

	renderPerspective(filtered) {
		const { perspective, direction } = this.state;
		const color = COLORS[direction];
		const groups = groupTransactions(filtered, perspective, { direction, limit: 20 });
		const label = key => (perspective === 'month' ? monthName(key) : key);
		const detail = group =>
			`<b>${escape(label(group.key))}</b><br>${money(group.total, { signed: direction === 'all' })} · ${group.count.toLocaleString('en-US')} transaction${group.count === 1 ? '' : 's'}${group.other ? '' : '<br><em>click to narrow to this</em>'}`;

		let chart;

		if (!groups.length) {
			const { search, category, account } = this.state;
			const searched = [search && `“${search}”`, category.replace(/^parent:/, 'all of '), account].filter(Boolean);

			chart = new EmptyState({
				icon: 'magnifying-glass',
				title: 'Nothing matches',
				message: `Nothing ${searched.length ? `for ${searched.join(', ')} ` : ''}in these dates: loosen a filter to see more`,
			});
		} else if (perspective === 'month' || perspective === 'year' || perspective === 'weekday') {
			chart = new ColumnChart({
				color,
				bars: groups.map(group => ({
					label: label(group.key),
					short: columnLabel(perspective, group.key, groups.length),
					value: group.total,
					detail: detail(group),
					key: group.key,
				})),
				onPick: perspective === 'weekday' ? undefined : bar => this.narrow(perspective, bar.key),
			});
		} else {
			chart = new BarList({
				keepOrder: true,
				rows: groups.map(group => ({
					name: group.key,
					amount: Math.abs(group.total),
					color: group.other ? '#8f8f8f' : color,
					detail: detail(group),
					key: group.key,
					fixed: group.other,
				})),
				onPick: row => this.narrow(perspective, row.key),
			});
		}

		this.perspective.empty();
		this.perspective.elem.append(
			section(
				'Looked at by',
				null,
				new Tabs({
					variant: 'segmented',
					addClass: ['perspectiveTabs'],
					tabs: Object.entries(PERSPECTIVES).map(([id, text]) => ({ id, label: text })),
					selected: perspective,
					onChange: event => this.set({ perspective: event.value }),
				}),
				chart,
			).elem,
		);
	}

	renderTable(filtered, shown) {
		const { sort, sortDirection } = this.state;
		const rows = sortTransactions(filtered, sort, sortDirection);

		this.table.empty();

		if (!rows.length) return;

		const table = new Table({
			sortProperty: sort,
			sortDirection,
			onSort: (property, direction) => {
				this.state.sort = property;
				this.state.sortDirection = direction;
				this.renderTable(filtered, shown);
			},
			columns: [
				{
					key: 'date',
					content: 'Date',
					sort: true,
					dataColumn: ({ rowData }) => ({ textContent: shortDay(rowData.date) }),
				},
				{
					key: 'payee',
					content: 'Payee',
					sort: true,
					// An order's items under its charge, from its receipt
					dataColumn: ({ rowData }) => ({
						addClass: ['payee'],
						innerHTML: `${escape(rowData.payee)}${rowData.receipt?.items?.length ? `<small class="items">${escape(rowData.receipt.items.slice(0, 3).join(' · '))}${rowData.receipt.items.length > 3 ? ` +${rowData.receipt.items.length - 3}` : ''}</small>` : ''}`,
					}),
				},
				{
					key: 'category',
					content: 'Category',
					sort: true,
					dataColumn: ({ rowData }) => ({ addClass: ['muted'], textContent: rowData.category ?? '' }),
				},
				{ key: 'account', content: 'Account', sort: true, dataColumn: { addClass: ['muted'] } },
				{
					key: 'amount',
					content: 'Amount',
					sort: true,
					addClass: ['amount'],
					dataColumn: ({ rowData }) => ({
						addClass: ['amount', ...(rowData.amount > 0 ? ['in'] : [])],
						textContent: money(rowData.amount, { signed: true }),
					}),
				},
				{
					key: 'edit',
					content: '',
					dataColumn: ({ rowData }) => ({
						append: new Button({
							textContent: 'Relabel',
							size: 'small',
							'aria-label': `Relabel ${rowData.payee} on ${rowData.date}`,
							onPointerPress: () =>
								editTransaction(rowData, {
									categories: categoryCounts(this.all),
								}),
						}),
					}),
				},
			],
			data: rows.slice(0, shown),
		});

		this.table.elem.append(
			section(
				'Transactions',
				`${rows.length.toLocaleString('en-US')} matching${rows.length > shown ? `, showing ${shown}` : ''}`,
				new Component({ addClass: ['ledger'], append: table }),
				rows.length > shown
					? new Button({
							addClass: ['more'],
							textContent: `Show ${Math.min(PAGE * 5, rows.length - shown)} more`,
							onPointerPress: () => this.renderTable(filtered, shown + PAGE * 5),
						})
					: null,
			).elem,
		);
	}
}
