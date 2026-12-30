import {
	Button,
	Component,
	EmptyState,
	FormDialog,
	List,
	Notify,
	Select,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { assignSpending, assignTransactions, monthPace } from '../shared/actuals';
import { isPeerOrCash, isTransfer } from '../shared/ledger';

import { backVersion } from '../shared/budgetVersions';

import { getBudget, getTransactions, plan } from './api';
import { miniColumns } from './charts/miniColumns';
import { openLineDetail } from './LineDetail';
import { dateLabel, daysAwayLabel, escape, money } from './format';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const monthName = key => new Date(`${key}-01T00:00`).toLocaleString('en-US', { month: 'short' });

const monthYear = key => new Date(`${key}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' });

/** What the actual column covers: one month, a year, or a span of months */
const periodLabel = months => {
	if (months.length === 1) return monthYear(months[0]);

	if (months.length >= 10 && months[0].slice(0, 4) === months.at(-1).slice(0, 4) && months[0].endsWith('-01'))
		return months[0].slice(0, 4);

	return `${monthName(months[0])}–${monthName(months.at(-1))}`;
};

const pad = number => String(number).padStart(2, '0');

/** The periods to look back at: the last three months, each of the last two years' months, and each year */
const periodOptions = (today = new Date()) => {
	const months = Array.from({ length: 24 }, (_, index) => {
		const date = new Date(today.getFullYear(), today.getMonth() - 1 - index, 1);

		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
	});
	const years = Array.from({ length: today.getFullYear() - 2014 }, (_, index) => String(today.getFullYear() - index));

	return [
		{ label: 'The last 3 months', value: '' },
		{ label: 'A month', options: months.map(month => ({ label: monthYear(month), value: month })) },
		{
			label: 'A year',
			options: years.map(year => ({
				label: year === String(today.getFullYear()) ? `${year} so far` : year,
				value: year,
			})),
		},
	];
};

const words = list => (list ?? []).join(', ');

const toList = value =>
	String(value ?? '')
		.split(',')
		.map(word => word.trim())
		.filter(Boolean);

const toNumber = value => (value === '' || value === null || value === undefined ? '' : Number(value));

const numberInput = (key, label, extra = {}) => ({
	key,
	label,
	type: 'number',
	step: 'any',
	parse: toNumber,
	...extra,
});

const required = value => (String(value ?? '').trim() ? null : 'Give it a name');

/** A quick write from a row's button: a failure says what and why, success shows in the refreshed page */
const write = async (what, request) => {
	const refused = failureReason(await request);

	if (refused) new Notify({ intent: 'danger', content: `${what}: ${refused}` });

	return !refused;
};

// No match in the bank data isn't zero spending: the line may be bought inside another (diapers in groceries)
const actualHtml = (actual, tracked) => {
	if (actual === undefined) return '';

	if (!tracked) return `<span class="unseen">not seen${actual.lumpy ? ' this year' : ''}</span>`;

	return `${money(actual.monthly)}${actual.lumpy ? '<small>year avg</small>' : ''}`;
};

const MATCH_HINT = { placeholder: 'payee words or BECU categories, comma separated' };

/** The fields each kind of record is edited with */
const forms = {
	income: () => [
		{ key: 'name', validate: required },
		numberInput('amount', 'Monthly amount'),
		{ key: 'when', label: 'When it lands', placeholder: '1st, 15th, Last' },
		{ key: 'match', label: 'Matches', ...MATCH_HINT },
	],
	lines: groups => [
		{ key: 'name', validate: required },
		{ key: 'group', suggestions: groups, placeholder: 'Bills, Regular Costs, ...' },
		numberInput('amount', 'Monthly amount'),
		{ key: 'when', label: 'When it lands', placeholder: '1st, Oct 12, Last (Every 6m Dec/May)' },
		{ key: 'match', label: 'Matches', ...MATCH_HINT },
		numberInput('charge', 'The real charge, when it is not monthly'),
		numberInput('chargeEvery', 'Charged every (months); 2 or more measures it over a year'),
		numberInput('rentalShare', 'Percent of it the little house uses (its side of a shared bill)'),
		{ key: 'autopay', label: 'Autopay from' },
		{ key: 'note' },
	],
	accounts: () => [
		{ key: 'name', validate: required },
		numberInput('balance', 'Balance'),
		numberInput('rate', 'Rate or expected return (% a year)'),
		numberInput('contribution', 'You add each month'),
		numberInput('match', 'Employer adds each month'),
		{ key: 'asOf', label: 'Balance as of', placeholder: '2026-11' },
		{ key: 'note' },
	],
	debts: () => [
		{ key: 'name', validate: required },
		numberInput('balance', 'Balance'),
		numberInput('rate', 'Rate (% a year)'),
		numberInput('payment', 'Monthly payment'),
		numberInput('escrow', 'Escrow in that payment'),
		{ key: 'asOf', label: 'Balance as of', placeholder: '2026-11' },
		{ key: 'note' },
	],
	rules: lineNames => [
		{
			key: 'keywords',
			label: 'Words',
			placeholder: 'litter, cat food',
			validate: value => (toList(value).length ? null : 'Give it a word'),
		},
		{
			key: 'line',
			label: 'Budget line',
			InputComponent: Select,
			options: lineNames,
			validate: value => (value ? null : 'Pick a line'),
		},
	],
};

const LIST_FIELDS = { income: ['match'], lines: ['match'], rules: ['keywords'] };

const NAMES = { income: 'income', lines: 'budget line', accounts: 'account', debts: 'debt', rules: 'rule' };

export default class Budget extends styled(
	View,
	theme => `
		.versions li[pressable], .versions li.pressable { cursor: pointer; }

		.actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }

		${viewStyles(theme)}

		.nameButton .history { display: block; width: 100%; max-width: 220px; height: 22px; margin-top: 4px; }

		.nameButton .history svg { width: 100%; height: 100%; display: block; }

		.planRows {
			display: flex;
			flex-direction: column;
		}

		.planRow {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 6em 6em 11.5em;
			align-items: center;
			gap: ${theme.space.sm} ${theme.space.md};
			padding: ${theme.space.sm} 0;
			border-top: 1px solid ${theme.colors.border};

			&:first-child { border-top: none; }

			small {
				display: block;
				color: ${theme.colors.muted};
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}

			.number {
				text-align: right;
				font-variant-numeric: tabular-nums;
			}

			.unseen { color: ${theme.colors.muted}; font-size: 0.85em; }

			.actions {
				display: flex;
				gap: ${theme.space.xs};
				justify-content: flex-end;
			}

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) 5em 5em;

				.actions { grid-column: 1 / -1; justify-content: flex-start; }
			}
		}

		.planHead {
			color: ${theme.colors.muted};
			font-size: 0.8em;
			border-top: none;
			padding-bottom: 0;
		}

		.over { color: ${theme.colors.warning}; }

		.nameButton {
			display: block;
			min-width: 0;
			padding: 0;
			background: none;
			color: inherit;
			text-align: left;
			font: inherit;
			cursor: pointer;

			&:hover { text-decoration: underline; }
		}

		.pace li { grid-template-columns: minmax(0, 1fr) auto; row-gap: ${theme.space.xs}; }

		.pace .track {
			grid-column: 1 / -1;
			position: relative;
			height: 8px;
			border-radius: 4px;
			background: ${theme.colors.border};
		}

		.pace .fill { position: absolute; inset: 0 auto 0 0; border-radius: 4px; background: ${moneyIn}; }

		.pace .fill.behind { background: #c98500; }

		.pace .fill.spent { background: ${moneyOut}; }

		.pace .mark { position: absolute; top: -3px; bottom: -3px; width: 2px; background: ${theme.colors.white}; }

				.cardActions {
			display: flex;
			flex-wrap: wrap;
			gap: ${theme.space.sm};
			margin-top: ${theme.space.md};
		}
	`,
) {
	build() {
		this.body = pageShell(this, 'plan-edit');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.period = '';
		this.load();
	}

	/** The budget for the period picked; a refresh from an earlier pick, still arriving, is ignored */
	load() {
		const { period } = this;

		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		getBudget({
			...(period && { searchParameters: { period }, cacheId: `budget-${period}` }),
			onSuccess: ({ body }) => period === this.period && this.show(body),
			onError: response => {
				this.content.empty();
				new EmptyState({
					appendTo: this.content,
					icon: 'triangle-exclamation',
					title: 'Could not read the budget',
					message: failureReason(response),
					action: { textContent: 'Try again', onPointerPress: () => this.load() },
				});
			},
		});
	}

	edit(collection, record = {}, { title } = {}) {
		const groups = [...new Set(this.summary.plan.lines.map(line => line.group).filter(Boolean))];
		const inputs = forms[collection](collection === 'rules' ? this.summary.plan.lines.map(line => line.name) : groups);
		const data = { ...record };

		for (const key of LIST_FIELDS[collection] ?? []) data[key] = words(record[key]);

		new FormDialog({
			header: title ?? (record.id ? `Edit ${record.name ?? NAMES[collection]}` : `Add ${NAMES[collection]}`),
			inputs,
			data,
			onSave: ({ id: _id, _v, ...body }) => {
				for (const key of LIST_FIELDS[collection] ?? []) body[key] = toList(body[key]);

				return record.id ? plan[collection].update(record.id, body) : plan[collection].create(body);
			},
			...(record.id && {
				onDelete: () => plan[collection].delete(record.id),
				confirmDelete: {
					header: `Delete ${record.name ?? `this ${NAMES[collection]}`}?`,
					confirmLabel: 'Delete',
					intent: 'danger',
				},
			}),
		});
	}

	/** One row: what it is, what's planned, what really happened lately, and its buttons */
	row({ name, detail, planned, actual, history, onEdit, onUseActual, onOpen, editLabel = 'Edit' }) {
		const tracked = actual && actual.count > 0;
		const over = tracked && planned !== undefined && actual.monthly > planned * 1.1 + 5;
		const months = tracked ? actual.months.map(Math.round).map(money).join(' · ') : '';

		return new Component({
			addClass: ['planRow'],
			append: [
				onOpen
					? new Button({
							addClass: ['nameButton'],
							'aria-label': `${name}: its last two years`,
							innerHTML: `${escape(name)}${detail ? `<small>${escape(detail)}</small>` : ''}${history ? `<span class="history" title="The last two years, a column a month; the dashed line is the plan">${miniColumns(history, planned)}</span>` : ''}`,
							onPointerPress: onOpen,
						})
					: new Component({ innerHTML: `${escape(name)}${detail ? `<small>${escape(detail)}</small>` : ''}` }),
				new Component({ addClass: ['number'], textContent: planned === undefined ? '' : money(planned) }),
				new Component({
					addClass: ['number', ...(over ? ['over'] : [])],
					title: months,
					innerHTML: actualHtml(actual, tracked),
				}),
				new Component({
					addClass: ['actions'],
					append: [
						onUseActual && tracked && Math.abs(actual.monthly - (planned ?? 0)) >= 1
							? new Button({ textContent: 'Use actual', size: 'small', onPointerPress: onUseActual })
							: null,
						onEdit ? new Button({ textContent: editLabel, size: 'small', onPointerPress: onEdit }) : null,
					].filter(Boolean),
				}),
			],
		});
	}

	/** Plan a line at what it really averages, with Undo to put back what was planned */
	async useActual(collection, line, monthly) {
		const amount = Math.round(monthly);
		const was = line.amount ?? 0;

		if (!(await write(`Could not update ${line.name}`, plan[collection].update(line.id, { amount })))) return;

		new Notify({
			content: `Planned ${line.name} at ${money(amount)}`,
			timeout: 6000,
			actions: [
				{
					textContent: 'Undo',
					onPointerPress: () =>
						write(`Could not put ${line.name} back`, plan[collection].update(line.id, { amount: was })),
				},
			],
		});
	}

	head(first, second, third) {
		return new Component({
			addClass: ['planRow', 'planHead'],
			innerHTML: `<span>${first}</span><span class="number">${second}</span><span class="number">${third}</span><span></span>`,
		});
	}

	periodPicker() {
		return new Component({
			addClass: ['cardActions'],
			style: { margin: '0 0 12px' },
			append: [
				new Select({
					'aria-label': 'Compare the plan with',
					options: periodOptions(),
					value: this.period,
					onChange: event => {
						this.period = event.target.value;
						this.load();
					},
				}),
			],
		});
	}

	/** The transactions behind a line, an income line, a category no line takes, or income no line takes */
	open(title, planned, which) {
		const { plan: records } = this.summary;

		openLineDetail({
			title,
			planned,
			sign: which.income ? 1 : -1,
			pick: transactions => {
				const counted = transactions.filter(transaction => !isTransfer(transaction));

				if (which.income) {
					return assignTransactions(
						counted.filter(transaction => transaction.amount > 0),
						records.income,
					).get(which.id ?? null);
				}

				const assigned = assignSpending(counted, records.lines);

				if (which.id) return assigned.get(which.id);

				return assigned
					.get(null)
					.filter(
						transaction =>
							(isPeerOrCash(transaction) ? 'Venmo, Zelle & cash' : transaction.category || 'Uncategorized') ===
							which.category,
					);
			},
		});
	}

	/** The lines that land only some months, by when they land next */
	/** This month so far against each everyday target, with a mark where an even pace would be by today */
	paceCard(rows, latest = {}) {
		const today = new Date();
		const week = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7).toISOString().slice(0, 10);
		// The spending accounts whose newest charge is over a week old: this month is missing what they've had since
		const behind = Object.entries(latest)
			.filter(([account, date]) => date < week && date >= `${today.getFullYear() - 1}` && !/savings/i.test(account))
			.map(([account, date]) => `${account.replace(/^\d+\s*/, '')} (through ${dateLabel(date)})`);
		const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
		const left = days - today.getDate();
		const words = row => {
			if (!row.target) return row.spent ? `${money(row.spent)} so far, against nothing planned` : 'Nothing so far';

			if (row.left < 0) return `${money(-row.left)} over the month's ${money(row.target)}`;

			if (row.ahead > 0) return `${money(row.ahead)} faster than an even pace · ${money(row.left)} left`;

			return `On pace · ${money(row.left)} left`;
		};

		return section(
			`This month so far`,
			`Day ${today.getDate()} of ${days}, ${left} ${left === 1 ? 'day' : 'days'} left. The white mark is where an even pace would be by today${behind.length ? `. Behind: ${behind.join(', ')}; download fresh exports to fill in the month` : ''}`,
			new List({
				noStyle: true,
				addClass: ['upcoming', 'pace'],
				items: rows.map(row => {
					const scale = Math.max(row.target, row.spent, 1);
					const over = row.left < 0 || (!row.target && row.spent);
					let state = '';

					if (over) state = 'spent';
					else if (row.ahead > 0) state = 'behind';

					return {
						innerHTML: `
							<span>${escape(row.name)}<small>${words(row)}</small></span>
							<b>${money(row.spent)}<small>of ${money(row.target)}</small></b>
							<span class="track" role="img" aria-label="${escape(`${row.name}: ${money(row.spent)} of ${money(row.target)}`)}"><span class="fill ${state}" style="width: ${Math.min(100, (row.spent / scale) * 100)}%"></span>${row.target ? `<span class="mark" style="left: calc(${(row.pace / scale) * 100}% - 1px)"></span>` : ''}</span>`,
					};
				}),
			}),
		);
	}

	comingUpCard(upcoming) {
		return section(
			'Coming up',
			'Charges that land only some months',
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: upcoming.map(charge => ({
					innerHTML: `
						<span class="when">${dateLabel(charge.date)}</span>
						<span>${escape(charge.name)}<small>${daysAwayLabel(charge.daysAway)}</small></span>
						<b>${money(charge.amount)}</b>`,
				})),
			}),
		);
	}

	show(summary) {
		this.summary = summary;
		this.content.empty();

		const { actuals, plan: records } = summary;
		const window = periodLabel(actuals.months);
		const plannedIn = records.income.reduce((total, line) => total + (line.amount || 0), 0);
		const plannedOut = records.lines.reduce((total, line) => total + (line.amount || 0), 0);
		const actualIn =
			Object.values(actuals.income).reduce((total, line) => total + line.monthly, 0) + actuals.unplannedIncome.monthly;
		const actualOut =
			Object.values(actuals.lines).reduce((total, line) => total + line.monthly, 0) +
			actuals.unplanned.reduce((total, line) => total + line.monthly, 0);

		this.content.elem.append(
			section(
				'Your budget',
				`Planned, against what really happened ${window} (a monthly average), or over the year to then for lines that don't land every month. Transfers between your own accounts are left out; Venmo, Zelle and cash count as spending. Pick a line to see its last two years`,
				this.periodPicker(),
				new Component({
					addClass: ['headline'],
					innerHTML: `
						<div class="stat"><span>Coming in</span><b>${money(plannedIn)}</b><span>actual ${money(actualIn)}</span></div>
						<div class="stat"><span>Going out</span><b>${money(plannedOut)}</b><span>actual ${money(actualOut)}</span></div>
						<div class="stat"><span>Left over</span><b>${money(plannedIn - plannedOut, { signed: true })}</b><span>actual ${money(actualIn - actualOut, { signed: true })}</span></div>`,
				}),
			).elem,
		);

		const pace = monthPace(records.lines, summary.lineHistory);

		if (pace.length) this.content.elem.append(this.paceCard(pace, summary.transactions?.latest).elem);

		if (summary.upcoming.length) this.content.elem.append(this.comingUpCard(summary.upcoming).elem);

		this.content.elem.append(this.incomeCard(records.income, actuals, window).elem);

		const groups = [...new Set(records.lines.map(line => line.group || 'Bills'))];

		for (const group of groups) this.content.elem.append(this.groupCard(group, records.lines, actuals, window).elem);

		this.content.elem.append(this.unplannedCard(actuals, window).elem);

		this.content.elem.append(this.versionsCard(records).elem);

		this.content.elem.append(
			this.simpleCard('accounts', 'Accounts', records.accounts, account => [
				account.balance === '' || account.balance === undefined ? 'no balance yet' : money(account.balance),
				[
					account.rate !== '' && account.rate !== undefined && `${account.rate}%`,
					account.contribution && `+${money(account.contribution)}/mo`,
					account.match && `+${money(account.match)}/mo match`,
				]
					.filter(Boolean)
					.join(' · '),
			]).elem,
			this.simpleCard('debts', 'Debts', records.debts, debt => [
				debt.balance === '' || debt.balance === undefined ? 'no balance yet' : money(debt.balance),
				[
					debt.rate && `${debt.rate}%`,
					debt.payment && `${money(debt.payment)}/mo`,
					debt.escrow && `${money(debt.escrow)} escrow`,
					debt.asOf && `as of ${debt.asOf}`,
				]
					.filter(Boolean)
					.join(' · '),
			]).elem,
			this.simpleCard('rules', 'Sorting rules', records.rules, rule => [rule.line, words(rule.keywords)], {
				subtitle: 'Words that sort Amazon items into budget lines',
				name: rule => words(rule.keywords),
			}).elem,
		);
	}

	incomeCard(income, actuals, window) {
		const caught = actuals.unplannedIncome;

		return section(
			'Income',
			null,
			new Component({
				addClass: ['planRows'],
				append: [
					this.head('', 'Planned', window),
					...income.map(line =>
						this.row({
							name: line.name,
							detail: [line.when, words(line.match)].filter(Boolean).join(' · '),
							planned: line.amount || 0,
							actual: actuals.income[line.id],
							onOpen: () => this.open(line.name, line.amount || 0, { income: true, id: line.id }),
							onEdit: () => this.edit('income', line),
							onUseActual: () => this.useActual('income', line, actuals.income[line.id].monthly),
						}),
					),
					caught.count
						? this.row({
								name: 'Coming in that no line covers',
								detail: caught.payees.join(', '),
								actual: caught,
								onOpen: () => this.open('Coming in that no line covers', undefined, { income: true }),
								editLabel: 'Add as income',
								onEdit: () =>
									this.edit(
										'income',
										{ name: caught.payees[0], amount: Math.round(caught.monthly), match: [caught.payees[0]] },
										{ title: 'Add income' },
									),
							})
						: null,
				].filter(Boolean),
			}),
			new Component({
				addClass: ['cardActions'],
				append: new Button({ textContent: 'Add income', onPointerPress: () => this.edit('income') }),
			}),
		);
	}

	groupCard(group, lines, actuals, window) {
		const mine = lines.filter(line => (line.group || 'Bills') === group);
		const planned = mine.reduce((total, line) => total + (line.amount || 0), 0);
		const actual = mine.reduce((total, line) => total + actuals.lines[line.id].monthly, 0);

		return section(
			group,
			`${money(planned)} planned · ${money(actual)} a month ${window}`,
			new Component({
				addClass: ['planRows'],
				append: [
					this.head('', 'Planned', window),
					...mine.map(line =>
						this.row({
							name: line.name,
							detail: [
								line.when,
								line.match?.length ? words(line.match) : '',
								actuals.lines[line.id].payees.slice(0, 2).join(', '),
							]
								.filter(Boolean)
								.join(' · '),
							planned: line.amount || 0,
							actual: actuals.lines[line.id],
							history: this.summary.lineHistory?.lines[line.id],
							onOpen: () => this.open(line.name, line.amount || 0, { id: line.id }),
							onEdit: () => this.edit('lines', line),
							onUseActual: () => this.useActual('lines', line, actuals.lines[line.id].monthly),
						}),
					),
				],
			}),
			new Component({
				addClass: ['cardActions'],
				append: new Button({ textContent: `Add to ${group}`, onPointerPress: () => this.edit('lines', { group }) }),
			}),
		);
	}

	/**
	 * The budget over time: the one in use now, and each earlier version with the months it held; Months and its trends
	 * judge a month by the version that held then
	 */
	versionsCard(records) {
		const versions = [...(records.budgetVersions ?? [])].sort((a, b) => b.from.localeCompare(a.from));
		const nameOf = id => records.lines.find(line => line.id === id)?.name ?? 'a removed line';
		const total = targets => Object.values(targets ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
		const monthWords = month => (month ? new Date(`${month}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' }) : 'now');
		const nextMonth = month => {
			const [year, number] = month.split('-').map(Number);

			return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
		};
		const latest = versions.find(version => version.to)?.to;
		const live = records.lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
		const spanInputs = [
			{ key: 'name', label: 'Name', placeholder: 'The 2024 budget' },
			{ key: 'from', label: 'First month (YYYY-MM)' },
			{ key: 'to', label: 'Last month (YYYY-MM)' },
			{ key: 'note', label: 'Note' },
		];
		const fieldsOf = body => ({
			name: String(body.name ?? '').trim(),
			from: String(body.from ?? '').trim(),
			to: String(body.to ?? '').trim(),
			note: String(body.note ?? '').trim(),
		});
		const valid = fields => (/^\d{4}-\d{2}$/.test(fields.from) && /^\d{4}-\d{2}$/.test(fields.to) && fields.from <= fields.to && fields.name ? null : 'Give it a name and its months as YYYY-MM, first before last');
		const saved = response => (failureReason(response) ? response : (this.load(), response));
		const create = ({ header, targetsOf }) =>
			new FormDialog({
				header,
				inputs: spanInputs,
				data: { name: '', from: '', to: '', note: '' },
				onSave: async body => {
					const fields = fieldsOf(body);
					const wrong = valid(fields);

					if (wrong) return { error: wrong };

					return saved(await plan.budgetVersions.create({ ...fields, targets: await targetsOf(fields) }));
				},
			});

		return section(
			'Budget over time',
			'The budget changes; each version held for its months. Months and its trends judge a month by the budget that held then. Pick one to change its months or name',
			new List({
				noStyle: true,
				addClass: ['upcoming', 'versions'],
				items: [
					{
						innerHTML: `<span class="when">${latest ? `${monthWords(nextMonth(latest))} on` : 'all along'}</span><span><b>The budget now</b><small>the lines below</small></span><b>${money(live)}<small>a month</small></b>`,
					},
					...versions.map(version => ({
						pressable: true,
						onPointerPress: () =>
							new FormDialog({
								header: version.name,
								inputs: spanInputs,
								data: version,
								onDelete: () => plan.budgetVersions.delete(version.id).then(saved),
								onSave: async body => {
									const fields = fieldsOf(body);
									const wrong = valid(fields);

									return wrong ? { error: wrong } : saved(await plan.budgetVersions.update(version.id, fields));
								},
							}),
						innerHTML: `<span class="when">${monthWords(version.from)} – ${monthWords(version.to)}</span><span><b>${escape(version.name)}</b><small>${escape(
							Object.entries(version.targets ?? {})
								.sort((a, b) => b[1] - a[1])
								.slice(0, 5)
								.map(([id, amount]) => `${nameOf(id)} ${money(amount)}`)
								.join(' · '),
						)}${version.note ? ` · ${escape(version.note)}` : ''}</small></span><b>${money(total(version.targets))}<small>a month</small></b>`,
					})),
				],
			}),
			new Component({
				addClass: ['actions'],
				append: [
					new Button({
						textContent: 'Save the budget as it is now',
						size: 'small',
						onPointerPress: () =>
							create({
								header: 'Save the budget as a version',
								targetsOf: async () => Object.fromEntries(records.lines.filter(line => Number(line.amount) > 0).map(line => [line.id, Number(line.amount)])),
							}),
					}),
					new Button({
						textContent: 'Draw one from what was spent',
						size: 'small',
						onPointerPress: () =>
							create({
								header: 'A rough version from spending',
								targetsOf: async fields => {
									const response = await getTransactions();

									return failureReason(response) ? {} : backVersion(records.lines, response.body, fields.from, fields.to).targets;
								},
							}),
					}),
				],
			}),
		);
	}

	unplannedCard(actuals, window) {
		return section(
			'Not in the budget',
			actuals.unplanned.length
				? `Spending ${window} that no line matches, by BECU category: add a line, or give an existing line its words`
				: `Every dollar out ${window} is covered by a line`,
			new Component({
				addClass: ['planRows'],
				append: actuals.unplanned.map(entry =>
					this.row({
						name: entry.category,
						detail: entry.payees.join(', '),
						actual: entry,
						onOpen: () => this.open(entry.category, undefined, { category: entry.category }),
						editLabel: 'Add as a line',
						onEdit: () =>
							this.edit(
								'lines',
								{
									name: entry.category,
									group: 'Regular Costs',
									amount: Math.round(entry.monthly),
									match: [entry.category],
								},
								{ title: 'Add a budget line' },
							),
					}),
				),
			}),
		);
	}

	simpleCard(collection, title, records, describe, { subtitle, name = record => record.name } = {}) {
		return section(
			title,
			subtitle ?? null,
			new Component({
				addClass: ['planRows'],
				append: records.map(record => {
					const [value, detail] = describe(record);

					return new Component({
						addClass: ['planRow'],
						append: [
							new Component({
								innerHTML: `${escape(name(record))}${detail ? `<small>${escape(detail)}</small>` : ''}`,
							}),
							new Component({ addClass: ['number'], style: { gridColumn: 'span 2' }, textContent: value }),
							new Component({
								addClass: ['actions'],
								append: new Button({
									textContent: 'Edit',
									size: 'small',
									onPointerPress: () => this.edit(collection, record),
								}),
							}),
						],
					});
				}),
			}),
			new Component({
				addClass: ['cardActions'],
				append: new Button({ textContent: `Add ${NAMES[collection]}`, onPointerPress: () => this.edit(collection) }),
			}),
		);
	}
}
