import {
	Button,
	Component,
	EmptyState,
	Input,
	List,
	Notify,
	SectionLabel,
	Select,
	Table,
	Tabs,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { payrollShift, throughWorkOrDebt, workMatch } from '../shared/payroll';
import { judgeDeal } from '../shared/deal';
import { debtFreeDate, fastestOrder, project } from '../shared/project';
import { startingPoint } from '../shared/startingPoint';

import { getBudget, plan as planApi } from './api';
import LineChart from './charts/LineChart';
import { accountColors, debtColors, moneyIn, moneyOut } from './colors';
import { escape, money, monthLabel } from './format';
import { impactWords } from './Events';
import { pageShell, section, viewStyles } from './viewStyles';

const STORAGE_KEY = 'budget-visualizer:plan';

const DEFAULTS = {
	from: 'actual',
	years: 20,
	growth: 6,
	cuts: {},
	debtExtra: 0,
	order: 'fastest',
	rollover: true,
	payroll: {},
	bracket: 22,
	spareToDebt: true,
	// Fill savings to a month of spending once the cards are paid, before extra goes at the house; how much (empty: a
	// month of spending) and whether to start now
	growCushion: true,
	cushionAmount: 0,
	cushionNow: false,
	// Which events ahead count: by id, over the event's own expected-or-maybe
	lifeEvents: {},
	// Yearly: raises and cost-of-living adjustments on income, inflation on spending that isn't a fixed debt payment
	raise: 3,
	inflation: 3,
	// The few-months grid: what each line will be in a month, extra take-home, one-time money, and the debt it goes to
	ahead: {},
};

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
		// A private window keeps no storage: the levers still work, they just don't survive a reload
	}
};

const thisMonth = () => new Date().toISOString().slice(0, 7);

/** `YYYY-MM` some months from now */
const monthLabelKey = ahead => {
	const date = new Date();
	const shifted = new Date(date.getFullYear(), date.getMonth() + ahead, 1);

	return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
};

const whenLabel = month => {
	if (month === null || month === undefined) return 'not in this span';

	return month === 'already' ? 'already' : monthLabel(month);
};

const monthsBetween = (from, to) => {
	const [a, b] = [from, to].map(iso => iso.split('-').map(Number));

	return (b[0] - a[0]) * 12 + b[1] - a[1];
};

const NEVER = '9999-12';

/** "4 months sooner", "2 yr 3 mo later": how far one date moved against another */
const shiftLabel = (now, before) => {
	if (!now || !before || now === 'already' || before === 'already' || now === before) return '';

	// A plan that never gets there stands in as the far future: say what changed, not a gap of thousands of years
	if (before === NEVER) return 'makes it in time';

	if (now === NEVER) return 'puts it out of reach';

	const gap = monthsBetween(now, before);
	const size = Math.abs(gap);
	const years = Math.floor(size / 12);
	const text = [years && `${years} yr`, size % 12 && `${size % 12} mo`].filter(Boolean).join(' ');

	return `${text} ${gap > 0 ? 'sooner' : 'later'}`;
};

const isWorse = shift => shift.endsWith('later') || shift === 'puts it out of reach';

/** How a milestone with these levers compares with carrying on as you are */
const milestoneNote = (month, before) => {
	if (month && !before) return { text: 'newly within reach', tone: 'better' };

	if (!month || !before) return { text: `as you are: ${whenLabel(before)}`, tone: before ? 'worse' : '' };

	const shift = shiftLabel(month, before);

	if (!shift) return { text: 'same as you are', tone: '' };

	return { text: shift, tone: month < before ? 'better' : 'worse' };
};

const firstMonth = (months, test) => months.find(test)?.month ?? null;

export default class Plan extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.planGrid {
			display: grid;
			grid-template-columns: minmax(300px, 400px) minmax(0, 1fr);
			gap: ${theme.space.md};
			align-items: start;

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr);
			}
		}

		.levers, .results { min-width: 0; }

		.lever, .holding {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 7em;
			align-items: center;
			gap: ${theme.space.sm};
			padding: 3px 0;
			font-size: 0.9em;
			line-height: 1.3;

			small {
				display: block;
				color: ${theme.colors.muted};
			}

			input, select {
				width: 100%;
				box-sizing: border-box;
				text-align: right;
			}

			.chip { justify-self: start; margin-top: 2px; }
		}

		.holding {
			grid-template-columns: minmax(0, 1fr) 7em 5.5em;

			&.wanted input { outline: 1px solid ${theme.colors.warning}; }
		}

		.holdingHead {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 7em 5.5em;
			gap: ${theme.space.sm};
			font-size: 0.75em;
			color: ${theme.colors.muted};
			text-align: right;
			margin-top: ${theme.space.sm};

			> :first-child { text-align: left; }
		}

		.levers .card + .card { margin-top: ${theme.space.md}; }

		.wayOut { margin-bottom: ${theme.space.md}; }

		.steps { display: grid; margin-top: ${theme.space.md}; }

		.step {
			display: grid;
			grid-template-columns: 2em minmax(0, 1fr) auto;
			gap: ${theme.space.sm};
			align-items: start;
			padding: ${theme.space.sm} 0;
			border-top: 1px solid ${theme.colors.border};
			cursor: pointer;
			line-height: 1.4;

			small { display: block; color: ${theme.colors.muted}; }
			em { color: ${theme.colors.muted}; font-style: normal; white-space: nowrap; }
			.mark { text-align: center; color: ${theme.colors.muted}; }
			input { width: 1.1em; height: 1.1em; margin: 0.15em 0 0; cursor: pointer; }

			@media ${theme.media.phone} {
				grid-template-columns: 2em minmax(0, 1fr);

				em { grid-column: 2; white-space: normal; }
			}

			&.on em { color: ${moneyIn}; }
			&.on.cost em { color: ${theme.colors.warning}; }
			&.info { cursor: default; }
			&.info.on .mark { color: ${moneyIn}; }
			&.info:not(.on) .mark { color: ${theme.colors.warning}; }
		}

		.stat em.less { color: ${moneyIn}; font-style: normal; }

		.dealInputs { display: grid; grid-template-columns: 2fr 1fr 3fr; gap: 6px; margin-bottom: 8px; }

		.dealInputs > :nth-child(4) { grid-column: 2; }

		@media ${theme.media.phone} { .dealInputs { grid-template-columns: 1fr; } }

		.dealVerdict { margin: 0 0 4px; }

		.dealSale { margin: 10px 0 2px; color: ${theme.colors.muted}; font-size: 0.85em; }

		.dealVerdict.less b { color: ${moneyIn}; }

		.dealVerdict.more b { color: ${theme.colors.warning}; }
		.stat em.more { color: ${moneyOut}; font-style: normal; }

		.fromTabs { max-width: 100%; overflow-x: auto; }

		.aheadControls {
			display: flex;
			flex-wrap: wrap;
			gap: ${theme.space.sm};
			align-items: center;

			select { width: auto; max-width: 100%; }
		}

		.aheadResult { margin: ${theme.space.sm} 0; line-height: 1.5; }
		.aheadResult em.less, table.ahead small.less { color: ${moneyIn}; font-style: normal; }
		.aheadResult em.more, table.ahead small.more { color: ${moneyOut}; font-style: normal; }

		table.ahead input {
			width: 6.5em;
			text-align: right;
			padding: 2px 4px;
		}

		table.ahead input:not(:placeholder-shown) { border-color: ${theme.colors.white}; }

		table.ahead td.computed { color: ${theme.colors.white}; }

		table.ahead td.computed:first-child { color: ${theme.colors.muted}; }

		.tableScroll { overflow-x: auto; margin-top: ${theme.space.sm}; }

		table.ahead {
			width: 100%;
			border-collapse: collapse;
			font-variant-numeric: tabular-nums;

			th, td {
				padding: ${theme.space.xs} ${theme.space.sm};
				border-top: 1px solid ${theme.colors.border};
				text-align: right;
				white-space: nowrap;
			}

			th:first-child, td:first-child { text-align: left; }
			thead th { border-top: none; color: ${theme.colors.muted}; font-weight: normal; }
			small { display: block; color: ${theme.colors.muted}; font-size: 0.8em; }
			small.less { color: ${moneyIn}; }
			small.more { color: ${moneyOut}; }
		}

		.fineTune > summary {
			cursor: pointer;
			padding: ${theme.space.sm} 0;
			color: ${theme.colors.muted};
			margin-bottom: ${theme.space.sm};
		}

		.fromTabs {
			margin-bottom: ${theme.space.sm};
			/* No width of its own to give, so the two choices scroll instead of widening the card on a phone */
			width: 0;
			min-width: 100%;
			box-sizing: border-box;
			overflow-x: auto;
			flex-wrap: nowrap;
			scrollbar-width: none;
		}

		.leftover {
			font-size: 1.6em;
			font-weight: 700;
			font-variant-numeric: tabular-nums;

			&.short { color: ${theme.colors.warning}; }
		}

		.compare {
			color: ${theme.colors.muted};
			margin-top: ${theme.space.xs};

			b { color: ${theme.colors.white}; }
		}

		.milestone {
			display: flex;
			justify-content: space-between;
			align-items: baseline;
			gap: ${theme.space.md};
			padding: ${theme.space.xs} 0;
			border-top: 1px solid ${theme.colors.border};

			&:first-child { border-top: none; }

			small { display: block; color: ${theme.colors.muted}; }
			small.better { color: ${moneyIn}; }
			small.worse { color: ${theme.colors.warning}; }
			b { white-space: nowrap; font-variant-numeric: tabular-nums; }
		}

		.lever.wide { grid-template-columns: minmax(0, 1fr) 11em; }
	`,
) {
	build() {
		this.body = pageShell(this, 'plan');
		this.content = new Component({ appendTo: this.body });
		this.load();
	}

	async load() {
		new EmptyState({ loading: true, appendTo: this.content });

		const response = await getBudget();
		const refused = failureReason(response);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the budget',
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

		this.summary = response.body;
		// Only what was changed is remembered, so the budget moving still moves everything left alone
		this.changed = remembered();
		this.state = { ...DEFAULTS, ...this.changed };
		this.start = startingPoint(this.summary, this.state);

		this.hero = new Component({ appendTo: this.content, addClass: ['stack', 'wayOut'] });

		const fineTune = new Component({
			tag: 'details',
			appendTo: this.content,
			addClass: ['fineTune'],
			innerHTML: '<summary>Fine-tune: where you start, rates, and every lever</summary>',
		});
		const grid = new Component({ appendTo: fineTune, addClass: ['planGrid'] });

		this.levers = new Component({ appendTo: grid, addClass: ['levers'] });
		this.results = new Component({ appendTo: grid, addClass: ['results', 'stack'] });
		this.buildLevers();
		this.update();
	}

	set(changes, { rebuild = false } = {}) {
		Object.assign(this.state, changes);
		Object.assign(this.changed, changes);
		remember(this.changed);

		if ('from' in changes || 'growth' in changes) {
			const typed = this.start;

			this.start = startingPoint(this.summary, this.state);
			// Balances typed here since the page loaded are already saved; keep them rather than the stale summary's
			for (const kind of ['accounts', 'debts'])
				for (const entry of this.start[kind])
					Object.assign(entry, typed[kind].find(old => old.name === entry.name)?.typed);
		}

		if (rebuild) this.buildLevers();
		else if ('growth' in changes) this.startCardElem.replaceWith((this.startCardElem = this.startCard().elem));

		this.update();
	}

	numberInput({ value, label, step = 25, onInput, onChange, placeholder = '0' }) {
		return new Input({
			type: 'number',
			min: 0,
			step,
			value: value || value === 0 ? value : '',
			placeholder,
			'aria-label': label,
			...(onInput && { onInput: event => onInput(Math.max(0, Number(event.target.value) || 0)) }),
			...(onChange && { onChange: event => onChange(event.target.value) }),
		});
	}

	lever(name, hint, value, onInput, extra) {
		return new Component({
			addClass: ['lever'],
			append: [
				new Component({
					append: [
						new Component({ innerHTML: `${escape(name)}${hint ? `<small>${hint}</small>` : ''}` }),
						extra,
					].filter(Boolean),
				}),
				this.numberInput({ value, label: name, onInput }),
			],
		});
	}

	/** A balance or rate typed into the starting point is written to the database, so every page sees it */
	async saveHolding(entry, kind, field, raw) {
		const value = raw === '' ? undefined : Number(raw);

		if (value !== undefined && !Number.isFinite(value)) return;

		const body = { [field]: value, ...(field === 'balance' && { asOf: thisMonth() }) };
		const store = planApi[kind];
		const saved = entry.id
			? await store.update(entry.id, body)
			: await store.create({
					name: entry.saveAs,
					...(kind === 'accounts' && entry.kind === 'home' && { rate: 3 }),
					...body,
				});
		const refused = failureReason(saved);

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not save ${entry.name}: ${refused}` });

			return;
		}

		entry.id = saved.body.id;
		entry[field] = value ?? 0;

		if (field === 'balance') entry.unset = value === undefined;

		if (kind === 'debts') {
			const missing = (entry.missing ?? []).filter(name => name !== field);

			entry.missing = value === undefined ? [...missing, field] : missing;
		}

		entry.typed = { ...entry.typed, id: entry.id, [field]: value ?? 0, missing: entry.missing, unset: entry.unset };

		if (entry.kind === 'home' && !this.start.accounts.includes(entry)) this.start.accounts.push(entry);

		this.update();
	}

	holding(entry, kind, hint) {
		const wanted = entry.unset || entry.missing?.length;

		return new Component({
			addClass: ['holding', ...(wanted ? ['wanted'] : [])],
			append: [
				new Component({ innerHTML: `${escape(entry.name)}<small>${hint}</small>` }),
				this.numberInput({
					value: entry.unset || entry.missing?.includes('balance') ? '' : Math.round(entry.balance),
					placeholder: 'balance',
					step: 100,
					label: `${entry.name} balance`,
					onChange: raw => this.saveHolding(entry, kind, 'balance', raw),
				}),
				this.numberInput({
					value: entry.missing?.includes('rate') ? '' : entry.rate,
					placeholder: '%',
					step: 0.25,
					label: `${entry.name} ${kind === 'debts' ? 'interest rate' : 'yearly growth'} %`,
					onChange: raw => this.saveHolding(entry, kind, 'rate', raw),
				}),
			],
		});
	}

	startCard() {
		const { accounts, debts } = this.start;
		const accountHint = entry => {
			const parts = [
				entry.kind === 'retirement' && 'retirement',
				entry.kind === 'investment' && 'investments, taxable',
				entry.kind === 'home' && 'what it would sell for',
				entry.unset && 'no balance yet',
				entry.estimated && 'contributions so far, not its market value',
				entry.contribution + entry.match > 0 &&
					(entry.match > 0
						? `+${money(entry.contribution)}/mo yours, +${money(entry.match)} from work`
						: `+${money(entry.contribution)}/mo`),
				entry.paystub && 'from your paystub',
			];

			return escape(parts.filter(Boolean).join(' · ') || 'cash');
		};
		const debtHint = debt => {
			if (debt.missing?.length) return escape(`needs its ${debt.missing.join(' and ')}, left out until then`);

			return escape(
				debt.revolving
					? 'card: its spending is already in your spending'
					: `${money(debt.payment)}/mo${debt.escrow ? `, ${money(debt.escrow)} of it escrow` : ''}`,
			);
		};
		const home = accounts.find(account => account.kind === 'home') ?? {
			name: 'Home',
			kind: 'home',
			saveAs: 'Home',
			balance: 0,
			unset: true,
			rate: 3,
			contribution: 0,
			match: 0,
		};

		return section(
			'Where you start',
			'Type what each holds today; it saves to your budget',
			new Component({
				addClass: ['holdingHead'],
				append: [
					new SectionLabel({ textContent: 'Have', inRow: true }),
					new Component({ tag: 'span', textContent: 'balance' }),
					new Component({ tag: 'span', textContent: '% / yr' }),
				],
			}),
			...accounts
				.filter(account => account.kind !== 'home')
				.map(account => this.holding(account, 'accounts', accountHint(account))),
			this.holding(home, 'accounts', accountHint(home)),
			debts.length
				? new Component({
						addClass: ['holdingHead'],
						append: [
							new SectionLabel({ textContent: 'Owe', inRow: true }),
							new Component({ tag: 'span', textContent: 'balance' }),
							new Component({ tag: 'span', textContent: 'APR' }),
						],
					})
				: null,
			...debts.map(debt => this.holding(debt, 'debts', debtHint(debt))),
		);
	}

	monthCard() {
		const { state, start } = this;
		const span = start.months.length ? `${monthLabel(start.months[0])}–${monthLabel(start.months.at(-1))}` : '';

		return section(
			'Each month',
			null,
			new Tabs({
				variant: 'segmented',
				addClass: ['fromTabs'],
				tabs: [
					{ id: 'actual', label: 'What really happens' },
					{ id: 'plan', label: 'What the budget plans' },
				],
				selected: state.from,
				onChange: event => this.set({ from: event.value }, { rebuild: true }),
			}),
			new Component({
				innerHTML: `
					<div class="leftover${start.leftover < 0 ? ' short' : ''}">${money(start.leftover, { signed: true })}/mo</div>
					<p class="note">${money(start.income)} in, ${money(start.spending)} out${state.from === 'actual' ? `, averaged over ${span}` : ' as planned'}. ${
						start.leftover < 0
							? 'Coming up short goes on your highest-rate card.'
							: 'What is left lands in the account picked below.'
					}</p>`,
			}),
			this.lever('Years ahead', null, state.years, years => this.set({ years })),
			this.lever('Income grows', '% a year: raises, cost-of-living adjustments', state.raise, raise =>
				this.set({ raise }),
			),
			this.lever(
				'Prices grow',
				"% a year: inflation on spending, not the fixed debt payments (a fixed mortgage doesn't rise)",
				state.inflation,
				inflation => this.set({ inflation }),
			),
			this.lever(
				'Investments grow',
				'% a year, for retirement accounts without a rate of their own',
				state.growth,
				growth => this.set({ growth }),
			),
			new Button({
				textContent: 'Clear every lever',
				size: 'small',
				style: { marginTop: '8px' },
				onPointerPress: () => {
					try {
						localStorage.removeItem(STORAGE_KEY);
					} catch {
						// Nothing stored to clear
					}

					this.content.empty();
					this.load();
				},
			}),
		);
	}

	cutsCard() {
		const { state, start } = this;
		const isActual = state.from === 'actual';
		const amountOf = line => (isActual ? line.actual : line.planned);
		// A debt's payment (or a card's interest) isn't trimmed here: paying the debt down is what frees it
		const debtNames = start.debts.map(debt => debt.name.toLowerCase());
		const paidByDebt = line =>
			/interest/i.test(line.name) ||
			debtNames.some(name => name.includes(line.name.toLowerCase()) || line.name.toLowerCase().includes(name));
		const rows = [...start.lines, { name: 'Not in the budget', planned: 0, actual: start.unplanned }]
			.filter(line => amountOf(line) >= 20 && !paidByDebt(line))
			.sort((a, b) => amountOf(b) - amountOf(a));

		return section(
			'Spend less',
			isActual
				? 'Take this off a line each month; lines over plan can go back to plan'
				: 'Take this off a line each month',
			...rows.map(line => {
				const over = isActual && line.planned > 0 ? Math.round(line.actual - line.planned) : 0;
				const hint = isActual
					? `${money(line.actual)}/mo spent${line.planned ? `, plan ${money(line.planned)}` : ''}`
					: `${money(line.planned)}/mo`;
				const setCut = cut => {
					const cuts = { ...state.cuts, [line.name]: cut };

					if (!cut) delete cuts[line.name];

					this.set({ cuts });
				};

				const back =
					over >= 20
						? new Button({
								textContent: `Cut back to plan: −${money(over)}`,
								size: 'small',
								addClass: ['chip'],
								onPointerPress: event => {
									event.target.closest('.lever').querySelector('input').value = over;
									setCut(over);
								},
							})
						: null;
				const row = this.lever(line.name, escape(hint), state.cuts[line.name], setCut, back);

				return row;
			}),
		);
	}

	debtCard() {
		const { state } = this;
		const owing = this.start.debts.filter(debt => !debt.missing?.length && debt.balance > 0);

		if (!owing.length) return null;

		return section(
			'Pay down debt',
			'Extra each month, on top of the payments',
			this.lever('Extra toward debts', 'a month', state.debtExtra, debtExtra => this.set({ debtExtra })),
			new Component({
				addClass: ['lever', 'wide'],
				append: [
					new Component({ innerHTML: 'Which first' }),
					new Select({
						'aria-label': 'Which debt the extra goes to first',
						options: [
							{ label: 'Whatever ends them soonest', value: 'fastest' },
							{ label: 'Highest rate', value: 'rate' },
							{ label: 'Smallest balance', value: 'balance' },
						],
						value: state.order,
						onChange: event => this.set({ order: event.target.value }),
					}),
				],
			}),
			new Component({
				addClass: ['lever', 'wide'],
				append: [
					new Component({ innerHTML: "A paid-off debt's payment goes to" }),
					new Select({
						'aria-label': "Where a paid-off debt's payment goes",
						options: [
							{ label: 'The next debt', value: 'next' },
							{ label: 'Savings', value: 'savings' },
						],
						value: state.rollover ? 'next' : 'savings',
						onChange: event => this.set({ rollover: event.target.value === 'next' }),
					}),
				],
			}),
		);
	}

	/** What goes in through each paycheck, from the paystub: less there frees take-home, which goes to the top debt */
	payrollCard() {
		const { state } = this;
		const shift = payrollShift(this.start.accounts, state.payroll, state.bracket);

		if (!shift.length) return null;

		const freed = shift.reduce((total, plan) => total + plan.takeHome, 0);

		return section(
			'Saving through work',
			'A month through your paycheck, from your paystub. Less here comes back as take-home (less tax) and goes to the debts until all but the mortgage are paid, then goes back to the paystub amount; more comes out of the month',
			...shift.map(plan =>
				this.lever(
					`Into ${plan.name}`,
					`paystub: ${money(plan.was)}${plan.match ? ` (+${money(plan.match)} from work)` : ''}`,
					plan.now,
					amount => {
						const payroll = { ...state.payroll, [plan.name]: amount };

						if (amount === plan.was) delete payroll[plan.name];

						this.set({ payroll });
						this.payrollNote.elem.innerHTML = this.payrollWords();
					},
				),
			),
			this.lever('Federal tax bracket', '% · married filing together, ~$100k-$210k taxable is 22%', state.bracket, bracket => {
				this.set({ bracket: bracket || 0 });
				this.payrollNote.elem.innerHTML = this.payrollWords();
			}),
			(this.payrollNote = new Component({ tag: 'p', addClass: ['note'], innerHTML: this.payrollWords(freed) })),
		);
	}

	payrollWords() {
		const freed = payrollShift(this.start.accounts, this.state.payroll, this.state.bracket).reduce(
			(total, plan) => total + plan.takeHome,
			0,
		);

		if (Math.abs(freed) < 1) return 'As your paystub has it.';

		return freed > 0
			? `Frees <b>${money(freed)}</b> a month of take-home, sent to the debts.`
			: `Takes <b>${money(-freed)}</b> a month more out of take-home.`;
	}

	saveCard() {
		const { state } = this;
		const names = this.start.accounts.filter(account => account.kind !== 'home').map(account => account.name);

		if (!names.length) return null;

		const destination = names.includes(state.destination)
			? state.destination
			: (names.find(name => /sav/i.test(name)) ?? names[0]);

		this.state.destination = destination;

		return section(
			'Save more',
			null,
			new Component({
				addClass: ['lever', 'wide'],
				append: [
					new Component({ innerHTML: "What's left lands in<small>and anything a lever frees up</small>" }),
					new Select({
						'aria-label': "Account what's left lands in",
						options: names,
						value: destination,
						onChange: event => this.set({ destination: event.target.value }),
					}),
				],
			}),
			...this.start.accounts
				.filter(account => account.kind === 'retirement')
				.map(account =>
					this.lever(
						`More into ${account.name}`,
						"a month, out of what's left",
						state.extraAccount?.[account.name],
						amount => {
							const extraAccount = { ...state.extraAccount, [account.name]: amount };

							if (!amount) delete extraAccount[account.name];

							this.set({ extraAccount });
						},
					),
				),
		);
	}

	buildLevers() {
		this.levers.empty();
		this.startCardElem = this.startCard().elem;
		this.levers.elem.append(
			this.startCardElem,
			...[this.monthCard(), this.cutsCard(), this.debtCard(), this.payrollCard(), this.saveCard()]
				.filter(Boolean)
				.map(card => card.elem),
		);
	}

	projections(overrides = {}) {
		const { start } = this;
		const state = { ...this.state, ...overrides };
		const accounts = start.accounts.map(({ name, balance, rate, contribution, match }) => ({
			name,
			balance,
			rate,
			contribution,
			match,
		}));
		// Investments sold toward the debts: their value comes off the costliest debts today, and they hold nothing after
		const sold = state.sellInvestments
			? start.accounts.filter(account => account.kind === 'investment').reduce((total, a) => total + a.balance, 0)
			: 0;
		const shift = payrollShift(start.accounts, state.payroll, state.bracket);
		const payrollFreed = shift.reduce((total, plan) => total + plan.takeHome, 0);
		const withPayroll = accounts.map((account, index) => {
			const plan = shift.find(each => each.name === account.name);

			if (sold && start.accounts[index].kind === 'investment') return { ...account, balance: 0 };

			return plan ? { ...account, contribution: plan.now } : account;
		});
		const debts = start.debts.filter(debt => !debt.missing?.length && debt.balance > 0);
		let toPay = sold;
		const paidDown = [...debts]
			.sort((a, b) => b.rate - a.rate)
			.map(debt => {
				const paid = Math.min(toPay, debt.balance);

				toPay -= paid;

				return { ...debt, balance: debt.balance - paid };
			});
		const years = Math.min(Math.max(state.years || 1, 1), 50);
		const counted = this.eventsAhead()
			.filter(event => state.lifeEvents?.[event.id] ?? event.likely !== 'maybe')
			.map(event => ({
				month: event.date.slice(0, 7),
				cost: event.cost,
				every: event.every,
				monthly: event.monthly,
				months: event.months,
				...(event.loan && !event.from && { loan: event.loan, rate: event.rate, term: event.term, rolled: event.rolled === 'yes' }),
				...(event.from && {
					consolidate: {
						from: event.from.split(',').map(name => name.trim()),
						name: event.name,
						rate: Number(event.rate) || 0,
						term: Number(event.term) || 5,
						limit: Number(event.limit) || undefined,
					},
				}),
			}));
		const shared = {
			accounts,
			debts,
			destination: state.destination,
			years,
			saved: start.leftover,
			drift: {
				income: start.income,
				raise: state.raise,
				spending: Math.max(0, start.spending - this.fixedSpending(state)),
				inflation: state.inflation,
			},
		};
		// Life's events are what happens either way, so carrying on as you are meets them too
		const asIs = project({ ...shared, levers: { events: counted } });
		const cutTotal = Object.values(state.cuts ?? {}).reduce((total, cut) => total + (cut || 0), 0);
		// What each month leaves, and what spending less frees, goes to the debts rather than sitting in savings
		const spare = state.spareToDebt ? Math.max(0, start.leftover + cutTotal) : 0;
		const levers = {
			// Ways being compared (a card balance moved into a new loan) ride along without being saved
			events: [...counted, ...this.aheadEvents(state.ahead), ...(state.extraEvents ?? [])],
			poolToDebt: Boolean(state.spareToDebt),
			cuts: Math.abs(payrollFreed) >= 1 ? { ...state.cuts, 'Less through work': payrollFreed } : state.cuts,
			debtExtra: (Number(state.debtExtra) || 0) + Math.max(0, payrollFreed) + spare,
			resume: Object.fromEntries(
				shift
					.filter(plan => plan.takeHome > 0)
					.map(plan => [plan.name, { contribution: plan.was, takeHome: plan.takeHome }]),
			),
			order: state.order === 'fastest' ? 'rate' : state.order,
			rollover: state.rollover,
			extraAccount: state.extraAccount,
			...(state.growCushion && this.cushionAccount() && { cushion: { account: this.cushionAccount(), target: state.cushionAmount || this.cushionTarget(), floor: 3000, now: Boolean(state.cushionNow) } }),
		};
		const changed = {
			...shared,
			accounts: withPayroll,
			debts: sold ? debts.map(debt => paidDown.find(each => each.name === debt.name)) : debts,
		};

		const fastest = state.order === 'fastest' ? fastestOrder({ ...changed, levers }) : null;

		return {
			spare,
			asIs,
			order: fastest?.order,
			scenario: fastest ? fastest.result : project({ ...changed, levers }),
			debts,
			years,
			shared: changed,
			levers,
			payrollFreed,
		};
	}

	/**
	 * Where the next extra dollar does the most: every debt and account by the rate it pays or costs (paying a debt
	 * earns its rate for certain), each with what $100 more a month there would do on top of these levers. The $100 is
	 * new money (spent less somewhere): taken from a month already short, it would only be borrowed on a card
	 */
	priorityCard({ scenario, shared, levers, years }) {
		const EXTRA = 100;
		const freed = { ...levers.cuts, 'Extra money': EXTRA };
		const debts = this.start.debts.map(debt => {
			// No interest: paying it sooner saves nothing, whatever it still owes
			if (Number(debt.rate) === 0 && debt.rate !== '' && debt.rate !== undefined)
				return { name: debt.name, rate: 0, kind: 'debt', text: 'no interest: paying it early saves nothing' };

			if (debt.missing?.length || !(debt.balance > 0))
				return {
					name: debt.name,
					rate: -1,
					kind: 'debt',
					text: `needs its ${debt.missing?.join(' and ') ?? 'balance'} to rank`,
				};

			const more = project({ ...shared, levers: { ...levers, cuts: freed, extraDebt: { [debt.name]: EXTRA } } });
			const sooner = shiftLabel(more.debtFree[debt.name], scenario.debtFree[debt.name]);

			return {
				name: debt.name,
				rate: debt.rate,
				kind: 'debt',
				balance: debt.balance,
				text: `${money(scenario.interestPaid - more.interestPaid)} less interest${sooner ? `, paid off ${sooner}` : ''}`,
			};
		});
		const accounts = this.start.accounts
			.filter(account => account.kind !== 'home' && account.rate > 0)
			.map(account => {
				const more = project({
					...shared,
					levers: { ...levers, cuts: freed, extraAccount: { ...levers.extraAccount, [account.name]: EXTRA } },
				});

				return {
					name: account.name,
					rate: account.rate,
					kind: 'account',
					balance: account.balance,
					text: `${money(more.growth - scenario.growth)} more growth`,
				};
			});
		const ranked = [...debts, ...accounts].sort((a, b) => b.rate - a.rate);
		const [best] = ranked;

		return section(
			'Where extra money does the most',
			`Paying a debt earns its rate for certain; an account's rate is what it's expected to earn. What $${EXTRA} more a month in each would do over ${years} year${years === 1 ? '' : 's'}`,
			best && best.rate > 0
				? new Component({
						tag: 'p',
						addClass: ['compare'],
						innerHTML: `Put extra toward <b>${escape(best.name)}</b> first: every dollar there earns ${best.rate}% a year`,
					})
				: null,
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: ranked.map((entry, index) => ({
					innerHTML: `
						<span class="when">${entry.rate >= 0 ? `${index + 1}. ${entry.rate}%` : '?'}</span>
						<span>${escape(entry.name)}<small>${entry.kind}${entry.balance !== undefined ? ` · ${money(entry.balance)}` : ''}</small></span>
						<b>${escape(entry.text)}</b>`,
				})),
			}),
		);
	}

	/** What a month spends on fixed debt payments (the mortgage, loans, card interest): inflation doesn't move them */
	fixedSpending(state = this.state) {
		const debtNames = this.start.debts.map(debt => debt.name.toLowerCase());
		const fixed = line =>
			/interest|mortgage|loan/i.test(line.name) ||
			debtNames.some(name => name.includes(line.name.toLowerCase()) || line.name.toLowerCase().includes(name));

		return this.start.lines
			.filter(fixed)
			.reduce((total, line) => total + ((state.from === 'actual' ? line.actual : line.planned) || 0), 0);
	}

	/**
	 * The few-months grid as the projection's events: a line set below what it runs lately frees the difference that
	 * month; extra take-home carries on from the month it's typed until changed (and on past the grid); one-time money
	 * lands in its month. All of it goes at the chosen debt. The month under way folds into the first projected one
	 */
	aheadEvents(ahead = {}) {
		const { cells = {}, target = '' } = ahead;
		const months = this.aheadMonths();
		const first = monthLabelKey(1);
		const debt = target || undefined;
		const events = [];
		const lines = new Map(this.linesToTrim().map(line => [line.name, line.actual]));
		const at = month => (month < first ? first : month);

		for (const [row, values] of Object.entries(cells)) {
			if (row === 'income') {
				let carried = 0;

				for (const month of months) {
					if (values[month] !== undefined && values[month] !== '') carried = Number(values[month]) || 0;

					if (carried) events.push({ month: at(month), cost: -carried, debt });
				}

				if (carried) events.push({ month: monthLabelKey(months.length), monthly: -carried, debt });

				continue;
			}

			for (const [month, value] of Object.entries(values)) {
				if (value === '' || value === undefined) continue;

				const freed = row === 'once' ? Number(value) || 0 : (lines.get(row) ?? 0) - (Number(value) || 0);

				if (freed) events.push({ month: at(month), cost: -freed, debt });
			}
		}

		return events;
	}

	/** This month and the five after it, as `YYYY-MM` */
	aheadMonths() {
		return Array.from({ length: 6 }, (_, index) => monthLabelKey(index));
	}

	/** Spending that can be trimmed (not the mortgage, loan payments or card interest), the most first */
	linesToTrim() {
		const debtNames = this.start.debts.map(debt => debt.name.toLowerCase());

		return this.start.lines
			.filter(
				line =>
					line.actual >= 20 &&
					!/interest|mortgage|loan/i.test(line.name) &&
					!debtNames.some(name => name.includes(line.name.toLowerCase()) || line.name.toLowerCase().includes(name)),
			)
			.sort((a, b) => b.actual - a.actual);
	}

	/**
	 * Where you're at and the next few months as a grid: type what a line will be in a month, or extra take-home, or
	 * one-time money, and see what it frees and where each debt lands, against the same plan without it
	 */
	aheadCard({ scenario }) {
		const { state, start } = this;
		const ahead = state.ahead ?? {};
		const cells = ahead.cells ?? {};
		const without = this.projections({ ahead: {} }).scenario;
		const months = this.aheadMonths();
		const owing = start.debts.filter(debt => debt.balance > 0 && !debt.missing?.length);
		const cards = owing.filter(debt => !Number(debt.escrow)).sort((a, b) => b.rate - a.rate);
		const target = ahead.target ?? cards[0]?.name ?? '';
		const lines = this.linesToTrim().slice(0, 4);
		const rows = [
			...lines.map(line => ({ key: line.name, name: line.name, hint: `${money(line.actual)} lately`, base: line.actual })),
			{ key: 'income', name: 'Extra take-home', hint: 'a raise: carries on', base: 0 },
			{ key: 'once', name: 'One-time money', hint: 'a bonus, a sale', base: 0 },
		];
		const changed = Object.values(cells).some(values => Object.values(values).some(value => value !== '' && value !== undefined));
		// The projection's first month is next month; this month's figure is where you stand now
		const balanceAt = (result, month, name) => {
			const found = result.months.find(each => each.month === month) ?? result.months[0];

			return Math.max(0, found.debts[name] ?? 0);
		};
		// What each month's own changes free (the projection folds this month's into the next, but the column is its own)
		const freedIn = month =>
			rows.reduce((total, row) => {
				if (row.key === 'income') return total + (Number(income(month)) || 0);

				const typed = cells[row.key]?.[month];

				if (typed === undefined || typed === '') return total;

				return total + (row.key === 'once' ? Number(typed) || 0 : row.base - (Number(typed) || 0));
			}, 0);
		const income = month => {
			let carried = '';

			for (const each of months) {
				if (cells.income?.[each] !== undefined && cells.income[each] !== '') carried = cells.income[each];

				if (each === month) return carried;
			}

			return carried;
		};
		const input = (row, month) => {
			const typed = cells[row.key]?.[month];
			const placeholders = { income: income(month) || '0', once: '0' };
			const placeholder = placeholders[row.key] ?? Math.round(row.base);
			const field = new Input({
				type: 'number',
				min: 0,
				step: 25,
				value: typed ?? '',
				placeholder: String(placeholder),
				'aria-label': `${row.name} in ${monthLabel(month)}`,
				onChange: () => {
					const value = String(field.options.value ?? '');
					const next = { ...cells, [row.key]: { ...cells[row.key], [month]: value } };

					if (value === '') delete next[row.key][month];

					this.set({ ahead: { ...ahead, target, cells: next } });
				},
			});

			return field;
		};
		const shifted = (name) => shiftLabel(scenario.debtFree[name] ?? NEVER, without.debtFree[name] ?? NEVER);
		const paidWords = name => {
			const date = scenario.debtFree[name];

			return date && date !== 'already' ? monthLabel(date) : 'not in this span';
		};
		const free = this.freeOf(scenario);
		const totalShift = shiftLabel(free ?? NEVER, this.freeOf(without) ?? NEVER);
		// What a computed row shows in a month: what that month frees, or where a debt stands
		const computedCell = (entry, month) => {
			if (entry.freed) return freedIn(month) ? money(freedIn(month), { signed: true }) : '—';

			const now = balanceAt(scenario, month, entry.debt.name);
			const gap = now - balanceAt(without, month, entry.debt.name);

			return `${money(now)}${Math.abs(gap) >= 1 ? `<small class="${gap < 0 ? 'less' : 'more'}">${money(gap, { signed: true })}</small>` : ''}`;
		};
		// The lines you type into, then what they free, then each debt
		const entries = [
			...rows.map(row => ({ row, label: `${escape(row.name)}<small>${escape(row.hint)}</small>` })),
			{ freed: true, label: `Freed toward ${escape(target || 'the debts')}` },
			...owing.map(debt => ({ debt, label: `${escape(debt.name)}<small>${debt.rate}%</small>` })),
		];
		const grid = new Component({
			addClass: ['tableScroll'],
			append: new Table({
				addClass: ['ahead'],
				data: entries,
				columns: [
					{
						key: 'label',
						content: '',
						dataColumn: ({ rowData }) => ({ innerHTML: rowData.label, addClass: rowData.row ? [] : ['computed'] }),
					},
					...months.map((month, index) => ({
						key: month,
						content: new Component({
							tag: 'span',
							innerHTML: `${index ? monthLabel(month).slice(0, 3) : 'This month'}<small>${monthLabel(month).slice(-4)}</small>`,
						}),
						dataColumn: ({ rowData }) =>
							rowData.row
								? { append: input(rowData.row, month) }
								: { innerHTML: computedCell(rowData, month), addClass: ['computed'] },
					})),
				],
			}),
		});

		const targetPicker = new Select({
			'aria-label': 'Where the freed money goes',
			options: [
				...owing.map(debt => ({ label: `Freed money goes to ${debt.name}`, value: debt.name })),
				{ label: 'Freed money goes to whatever ends the debts soonest', value: '' },
			],
			value: target,
			onChange: event => this.set({ ahead: { ...ahead, target: event.target.value, cells } }),
		});
		const reset = changed
			? new Button({
					textContent: 'Clear the grid',
					size: 'small',
					onPointerPress: () => this.set({ ahead: { target } }),
				})
			: null;

		return section(
			'A few months ahead',
			'Type what a line will be in a month (groceries down to $500 in December, say), extra take-home from when a raise lands, or one-time money. Press Enter or click away to see it play out below',
			new Component({ addClass: ['aheadControls'], append: [targetPicker, reset].filter(Boolean) }),
			new Component({
				tag: 'p',
				addClass: ['aheadResult'],
				innerHTML: changed
					? `${cards.map(debt => `<b>${escape(debt.name)}</b> paid off ${paidWords(debt.name)}${shifted(debt.name) ? ` <em class="${isWorse(shifted(debt.name)) ? 'more' : 'less'}">${shifted(debt.name)}</em>` : ''}`).join(' · ')} · <b>debt-free</b> ${free ? whenLabel(free) : 'later'}${totalShift ? ` <em class="${isWorse(totalShift) ? 'more' : 'less'}">${totalShift}</em>` : ''}`
					: `Now: ${[
							...cards.map(debt =>
								scenario.moved?.[debt.name]
									? `<b>${escape(debt.name)}</b> ${money(debt.balance)}, paid by ${escape(scenario.moved[debt.name].into)} ${monthLabel(scenario.moved[debt.name].month)}`
									: `<b>${escape(debt.name)}</b> ${money(debt.balance)}, paid off ${paidWords(debt.name)}`,
							),
							...(scenario.added ?? []).map(loan => `<b>${escape(loan.name)}</b> paid off ${paidWords(loan.name)}`),
						].join(' · ')}. This month leaves ${money(start.leftover, { signed: true })}.`,
			}),
			grid,
		);
	}

	/** How a debt's payoff compares with carrying on as you are, in a few words */
	againstAsIs(paid, before) {
		if (paid && !before) return ', and carrying on as you are it never is';

		if (!paid || !before || paid === before) return '';

		return `, ${shiftLabel(paid, before)} than as you are`;
	}

	/** Each debt's own way down with these steps, on its own scale; the caption says how it compares with carrying on */
	payoffCharts(asIs, scenario, sampled) {
		const owing = this.start.debts.filter(debt => debt.balance > 0 && !debt.missing?.length);
		const until = scenario.months.length;
		const cards = owing.map((debt, index) => {
			const color = debtColors[index % debtColors.length];
			const paid = scenario.debtFree[debt.name];
			const card = section(
				debt.name,
				`${debt.rate}% · ${paid && paid !== 'already' ? `paid off ${monthLabel(paid)}` : 'not paid off in this span'}${this.againstAsIs(paid, asIs.debtFree[debt.name])}`,
				new LineChart({
					events: this.chartEvents(),
					label: `${debt.name} over time, with these steps`,
					series: [
						{
							name: 'With these steps',
							color,
							endMarker: true,
							points: sampled(scenario).map(m => ({ month: m.month, value: Math.max(0, m.debts[debt.name] ?? 0) })),
						},
					],
				}),
			);

			return card;
		});

		return new Component({ addClass: ['grid', 'payoffs'], append: cards.slice(0, until) }).elem;
	}

	/** Contributions changed since the latest paystub, in a few words, and the take-home they free */
	payrollChangeWords() {
		const changes = this.start.payrollChanges ?? [];
		const loans = this.start.debtChanges ?? [];
		const parts = [];

		if (changes.length)
			parts.push(
				`since your last paystub, ${changes
					.map(change => `${change.name} ${money(change.from)} → ${money(change.to)} a month`)
					.join(' and ')} (${money(changes.reduce((total, change) => total + change.takeHome, 0), { signed: true })} take-home, counted until a paystub shows it)`,
			);

		if (loans.length)
			parts.push(
				`${loans
					.map(loan => `${loan.name} ${money(loan.from)} → ${money(loan.to)} a month`)
					.join(' and ')} (${money(loans.reduce((total, loan) => total + loan.freed, 0), { signed: true })} a month, counted until the bank history catches up)`,
			);

		return parts.length ? `. Changes not yet in your history: ${parts.join('; ')}` : '';
	}

	/** The events still to come, soonest first */
	eventsAhead() {
		const now = new Date().toISOString().slice(0, 7);

		return (this.summary.plan.events ?? [])
			// Upkeep that comes back stays ahead after its first time
			.filter(event => !event.done)
			.filter(event => event.date?.slice(0, 7) > now || (Number(event.every) > 0 && Number(event.cost) > 0))
			.sort((a, b) => a.date.localeCompare(b.date));
	}

	/** The debts a projection can pay off: those with a balance and what they need to project */
	payable(houseToo = true) {
		return this.start.debts
			.filter(debt => debt.balance > 0 && !debt.missing?.length && (houseToo || !Number(debt.escrow)))
			.map(debt => debt.name);
	}

	/** When every debt, house and all, is paid with these levers, or null past the span */
	freeOf(result) {
		return debtFreeDate(result, this.payable());
	}

	/** When every debt but the house is paid */
	cardsFreeOf(result) {
		return debtFreeDate(result, this.payable(false));
	}

	/**
	 * The way out of debt, as steps in the order money advice has long settled on: a cushion, any match, a month that
	 * doesn't come up short, then every spare dollar at the costliest debt. Each toggles a lever and says what it buys
	 */
	stepList() {
		const { state, start } = this;
		const cash = start.accounts.filter(account => account.kind === 'cash').reduce((total, a) => total + a.balance, 0);
		const plans = start.accounts.filter(account => account.paystub);
		const work = workMatch(start.accounts);
		const debtNames = start.debts.map(debt => debt.name.toLowerCase());
		const paidByDebt = line =>
			/interest/i.test(line.name) ||
			debtNames.some(name => name.includes(line.name.toLowerCase()) || line.name.toLowerCase().includes(name));
		const over = start.lines
			// A target of nothing is a target too: money that has to stop
			.filter(line => line.planned >= 0 && line.actual - line.planned >= 50 && !paidByDebt(line))
			.sort((a, b) => b.actual - b.planned - (a.actual - a.planned))
			.slice(0, 4);
		const costliest = start.debts
			.filter(debt => !Number(debt.escrow) && debt.balance > 0 && Number(debt.rate) > 0)
			.sort((a, b) => b.rate - a.rate);
		const shift = payrollShift(plans, Object.fromEntries(plans.map(plan => [plan.name, 0])), state.bracket);
		const freedBy = name => shift.find(plan => plan.name === name)?.takeHome ?? 0;
		const without = (object, key) => Object.fromEntries(Object.entries(object ?? {}).filter(([name]) => name !== key));

		return [
			{
				info: true,
				done: cash >= 2000,
				title: cash >= 2000 ? `A starter cushion: ${money(cash)} in the bank` : 'Build a $2,000 cushion first',
				detail:
					cash >= 2000
						? 'Enough that a surprise bill lands in savings, not on a card'
						: `${money(cash)} now: a surprise bill otherwise lands on a card and undoes the rest`,
			},
			{
				info: true,
				done: work.answer !== 'unknown',
				...{
					match: {
						title: `Keep the ${work.name} match`,
						detail: `Put in at least enough to get all of work's ${money(work.match)} a month: it's an instant return`,
					},
					none: {
						title: 'No match to lose',
						detail: `Work doesn't match the ${work.name}, so pausing it costs no free money`,
					},
					unknown: {
						title: `Find out if work matches the ${work.name}`,
						detail: "Nothing here says. If it does, put what it adds each month on the account, on Budget: it's an instant return",
					},
					'no plan': { title: 'No match to lose', detail: 'No retirement plan through work here' },
				}[work.answer],
			},
			...(() => {
				const invested = start.accounts.filter(account => account.kind === 'investment' && account.balance > 0);
				const value = invested.reduce((total, account) => total + account.balance, 0);
				const top = costliest[0];

				if (!invested.length || !top || Number(top.rate) <= state.growth) return [];

				return [
					{
						title: `Sell the ${invested.map(account => account.name).join(' and ')} shares toward ${top.name}`,
						detail: `${money(value)} expected to earn ~${state.growth}% pays off debt costing ${top.rate}% for certain. Gains on shares held under a year are taxed as income; over a year, less`,
						on: Boolean(state.sellInvestments),
						turnOn: { sellInvestments: true },
						turnOff: { sellInvestments: false },
					},
				];
			})(),
			{
				spare: true,
				title: 'Every spare dollar at the debts, in the order that ends them soonest',
				detail: this.orderWords(costliest),
				on: Boolean(state.spareToDebt),
				turnOn: { spareToDebt: true, rollover: true, order: 'fastest' },
				turnOff: { spareToDebt: false },
			},
			...(this.cushionAccount()
				? [
						{
							title: `Then grow the cushion to ${money(state.cushionAmount || this.cushionTarget())}${state.cushionAmount ? '' : ', a month of spending'}${state.cushionNow ? ', starting now' : ''}`,
							detail: `Once the cards and loans are gone, the extra money fills ${this.cushionAccount()} to a month of what the house spends before it goes at the mortgage. From then a short month, a breakdown or a good deal draws on it (down to $3,000) instead of a card, and it refills the same way`,
							on: Boolean(state.growCushion),
							turnOn: { growCushion: true },
							turnOff: { growCushion: false },
						},
					]
				: []),
			...over.map(line => {
				const cut = Math.max(50, Math.round((line.actual - line.planned) / 50) * 50);

				return {
					title: line.planned
						? `Bring ${line.name.toLowerCase()} down to its ${money(line.planned)} target`
						: `Stop ${line.name.toLowerCase()}`,
					detail: `${money(line.actual)} lately, against a plan of ${money(line.planned)}. Frees ${money(cut)} a month`,
					on: state.cuts?.[line.name] > 0,
					turnOn: { cuts: { ...state.cuts, [line.name]: cut } },
					turnOff: { cuts: without(state.cuts, line.name) },
				};
			}),
			...plans.map(plan => {
				const hsa = /hsa/i.test(plan.name);
				const freed = freedBy(plan.name);

				return {
					title: `Pause the ${plan.name} until the cards are paid`,
					detail: hsa
						? `Frees ${money(freed)} a month (its tax break comes once; the cards' rate comes every year). Keep in what medical bills will need. Work's ${money(plan.match)} keeps coming`
						: `Frees ${money(freed)} a month of take-home. It goes back to ${money(plan.contribution)} once they're gone, and you can put in more then to catch up`,
					on: state.payroll?.[plan.name] === 0,
					turnOn: { payroll: { ...state.payroll, [plan.name]: 0 } },
					turnOff: { payroll: without(state.payroll, plan.name) },
				};
			}),
		];
	}

	/** The order the spare money takes, and why when it isn't simply highest rate first */
	orderWords(byRate) {
		const order = this.lastOrder ?? byRate.map(debt => debt.name);
		const rateOrder = this.start.debts
			.filter(debt => order.includes(debt.name))
			.sort((a, b) => b.rate - a.rate)
			.map(debt => debt.name);
		const differs = order.some((name, index) => name !== rateOrder[index]);

		const result = this.lastScenario;
		const moved = Object.entries(result?.moved ?? {});
		// A loan planned on Events changes the line-up: what it pays off leaves, and the loan takes its place by rate
		const after = moved.length
			? [
					...this.start.debts
						.filter(debt => !result.moved[debt.name] && debt.balance > 0 && !debt.missing?.length)
						.map(debt => ({ name: debt.name, rate: Number(debt.rate) || 0 })),
					...result.added,
				]
					.sort((a, b) => b.rate - a.rate)
					.map(debt => debt.name)
			: [];
		const loanWords = moved.length
			? ` From ${monthLabel(moved[0][1].month)}, ${result.added.map(loan => loan.name).join(' and ')} pays off ${moved.map(([name]) => name).join(' and ')}; then: ${after.join(', then ')}.`
			: '';

		return `Right now: ${order.join(', then ')}. ${
			differs
				? 'Not simply highest rate first: clearing a smaller debt early frees its payment for the rest sooner.'
				: 'Here that happens to be highest rate first.'
		}${loanWords} As each goes, its payment rolls onto the next`;
	}

	wayOutCard({ asIs, scenario, payrollFreed, spare }) {
		const free = this.freeOf(scenario);
		const before = this.freeOf(asIs);
		const cardsFree = this.cardsFreeOf(scenario);
		const steps = this.stepList();
		const cut = Object.values(this.state.cuts ?? {}).reduce((total, each) => total + (each || 0), 0);
		const dateWords = date => {
			if (date === 'already') return 'now';

			return date ? monthLabel(date) : `not in ${this.state.years} years`;
		};

		// What flipping one step does, with everything else as it is
		const effect = step => {
			const flipped = this.projections(step.on ? step.turnOff : step.turnOn).scenario;
			const [withIt, withoutIt] = step.on ? [free, this.freeOf(flipped)] : [this.freeOf(flipped), free];
			const shift = shiftLabel(withIt ?? NEVER, withoutIt ?? NEVER);

			if (!withIt && !withoutIt) return 'not enough alone';

			if (!shift && step.spare) return 'nothing spare yet';

			return shift || 'no change';
		};

		const list = new Component({ addClass: ['steps'] });
		// A step you can take is ticked on or off; one that's only so is marked done or not
		const markOf = step => {
			if (step.info) return step.done ? '✓' : '!';

			return new Input({
				type: 'checkbox',
				value: !!step.on,
				'aria-label': step.title,
				onChange: () => this.set(step.on ? step.turnOff : step.turnOn, { rebuild: true }),
			});
		};

		steps.forEach((step, index) => {
			list.elem.append(
				new Component({
					tag: 'label',
					addClass: ['step', ...(step.info ? ['info'] : []), ...(step.on || step.done ? ['on'] : [])],
					append: [
						new Component({ tag: 'span', addClass: ['mark'], append: markOf(step) }),
						new Component({
							tag: 'span',
							innerHTML: `<b>${index + 1}. ${escape(step.title)}</b><small>${escape(step.detail)}</small>`,
						}),
						new Component({ tag: 'em', textContent: step.info ? '' : effect(step) }),
					],
				}).elem,
			);
		});

		const ahead = this.eventsAhead();
		const life = new Component({ addClass: ['steps'] });

		for (const event of ahead) {
			const on = this.state.lifeEvents?.[event.id] ?? event.likely !== 'maybe';
			const flipped = { lifeEvents: { ...this.state.lifeEvents, [event.id]: !on } };
			const other = this.freeOf(this.projections(flipped).scenario);
			const [withIt, withoutIt] = on ? [free, other] : [other, free];
			const moved = shiftLabel(withIt ?? NEVER, withoutIt ?? NEVER);
			life.elem.append(
				new Component({
					tag: 'label',
					addClass: ['step', ...(on ? ['on', 'cost'] : [])],
					append: [
						new Component({
							tag: 'span',
							addClass: ['mark'],
							append: new Input({
								type: 'checkbox',
								value: on,
								'aria-label': `Count ${event.name}`,
								onChange: () => this.set(flipped, { rebuild: true }),
							}),
						}),
						new Component({
							tag: 'span',
							innerHTML: `<b>${escape(event.name)}</b> <small>${monthLabel(event.date.slice(0, 7))}${event.likely === 'maybe' ? ' · maybe' : ''} · ${escape(impactWords(event) || 'no cost given')}</small>`,
						}),
						new Component({ tag: 'em', textContent: moved ? `debt-free ${moved}` : 'no change' }),
					],
				}).elem,
			);
		}

		return section(
			'Your way out',
			`Every debt paid, the house too, step by step: each one says what it buys toward that date with the others as they are. Income grows ${this.state.raise}% a year and prices ${this.state.inflation}% (change it under Fine-tune)${this.payrollChangeWords()}`,
			new Component({
				addClass: ['headline'],
				innerHTML: `
					<div class="stat"><span>Debt-free</span><b>${dateWords(free)}</b></div>
					<div class="stat"><span>Cards and loans gone</span><b>${dateWords(cardsFree)}</b></div>
					<div class="stat"><span>As you are</span><b>${dateWords(before)}</b></div>
					<div class="stat"><span>Toward the debts</span><b>${money(Math.max(0, payrollFreed) + spare)}<em>/mo</em></b></div>
					<div class="stat"><span>Interest saved</span><b>${money(asIs.interestPaid - scenario.interestPaid)}</b></div>`,
			}),
			list,
			ahead.length ? new SectionLabel({ textContent: 'Life ahead, counted in these dates' }) : null,
			ahead.length ? life : null,
			cut + payrollFreed < 1 && !this.state.spareToDebt
				? null
				: new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `Over ${this.state.years} years: ${money(scenario.netWorth - asIs.netWorth, { signed: true })} net worth against carrying on as you are.`,
					}),
		);
	}

	/** For each plan the paycheck pays into: is a dollar better there, or on the costliest debt? */
	workOrDebtCard() {
		const { state } = this;
		const plans = this.start.accounts.filter(account => account.paystub);
		const top = this.start.debts
			.filter(debt => debt.balance > 0 && !debt.missing?.length && Number(debt.rate) > 0)
			.sort((a, b) => b.rate - a.rate)[0];

		if (!plans.length || !top) return null;

		const rows = plans.map(plan => {
			const verdict = throughWorkOrDebt({
				name: plan.name,
				match: plan.match && !/hsa/i.test(plan.name) ? plan.match : 0,
				debtRate: Number(top.rate),
				growth: plan.rate || state.growth,
				bracket: state.bracket,
			});
			const cents = Math.round(verdict.cost * 100);
			const words = {
				match: () =>
					`the match is money you only get by putting yours in: keep at least enough to get all of it`,
				rate: () =>
					`$1 less here is ${cents}¢ more take-home. The tax break only waits: with room under the yearly limit, you can put more in once ${escape(top.name)} is gone. Meanwhile ${top.rate}% for certain beats ~${plan.rate || state.growth}% expected`,
				headStart: () =>
					verdict.better === 'work'
						? `$1 in costs ${cents}¢ of take-home (income and payroll tax both skipped), and it grows faster than ${escape(top.name)} costs`
						: `$1 in costs ${cents}¢ of take-home (income and payroll tax both skipped): a ${Math.round(verdict.headStart)}% head start, but it comes once and ${top.rate}% comes every year. Spent on medical within ${verdict.breakEven.toFixed(1)} years, the HSA wins; left to sit at ${plan.rate}%, the debt does`,
			}[verdict.why]();

			return {
				innerHTML: `<span class="when">${{ work: 'Keep it', debt: 'The debt', spend: 'Depends' }[verdict.better]}</span><span>${escape(plan.name)}<small>${words}</small></span><b>${money(plan.contribution)}/mo</b>`,
			};
		});

		const comparison = this.payoffComparison(plans);

		return section(
			'Through work, or the debt?',
			`Each plan your paycheck pays into, against ${top.name} at ${top.rate}%, in the ${state.bracket}% bracket`,
			new List({ noStyle: true, addClass: ['upcoming'], items: rows }),
			comparison,
			new Component({
				tag: 'p',
				addClass: ['note'],
				textContent:
					"Try it under Saving through work: the take-home it frees goes to the debts, and the charts show what it does. Work's HSA money is counted as coming in either way: check it doesn't depend on yours.",
			}),
		);
	}

	/**
	 * The bottom line for each choice: when the debts other than the house are gone, what interest that costs, and what
	 * it leaves after the years shown, with everything else on the levers as it is
	 */
	payoffComparison(plans) {
		const { state } = this;
		const others = this.start.debts.filter(debt => !Number(debt.escrow) && debt.balance > 0 && !debt.missing?.length);

		if (!others.length) return null;

		const work = workMatch(this.start.accounts);
		const matchNow = {
			match: `${money(work.match)} a month on the ${escape(work.name ?? '')} now`,
			none: `none on the ${escape(work.name ?? '')} now`,
			unknown: 'nothing here says whether it does',
			'no plan': 'no retirement plan through work here',
		}[work.answer];
		const paused = names => ({
			payroll: { ...state.payroll, ...Object.fromEntries(names.map(name => [name, 0])) },
		});
		const kept = Object.fromEntries(plans.map(plan => [plan.name, plan.contribution]));
		const retirement = plans.filter(plan => !/hsa/i.test(plan.name)).map(plan => plan.name);
		const hsa = plans.filter(plan => /hsa/i.test(plan.name)).map(plan => plan.name);
		const choices = [
			{ name: 'As your paystub has it', overrides: { payroll: kept } },
			retirement.length && { name: `Pause the ${retirement.join(' and ')}`, overrides: paused(retirement) },
			hsa.length && { name: `Pause the ${hsa.join(' and ')}`, overrides: paused(hsa) },
			retirement.length && hsa.length && { name: 'Pause both', overrides: paused([...retirement, ...hsa]) },
		].filter(Boolean);
		const results = choices.map(choice => {
			const { scenario, payrollFreed } = this.projections(choice.overrides);
			const dates = others.map(debt => scenario.debtFree[debt.name]);
			const done = dates.every(Boolean) ? dates.filter(date => date !== 'already').sort().at(-1) : null;

			return { ...choice, done, interest: scenario.interestPaid, netWorth: scenario.netWorth, freed: payrollFreed };
		});
		const base = results[0];
		const fastest = [...results].sort((a, b) => (a.done ?? '9999').localeCompare(b.done ?? '9999'))[0];

		return new Component({
			append: [
				new SectionLabel({
					textContent: `When ${others.map(debt => debt.name).join(' and ')} ${others.length > 1 ? 'are' : 'is'} gone`,
				}),
				new List({
					noStyle: true,
					addClass: ['upcoming', 'choices'],
					items: results.map(result => ({
						innerHTML: `<span class="when">${result.done ? monthLabel(result.done) : `not in ${state.years} yr`}</span><span>${escape(result.name)}${result === fastest && result !== base ? ' <em class="flag">soonest</em>' : ''}<small>${result.freed >= 1 ? `+${money(result.freed)}/mo take-home to the debts · ` : ''}${money(result.interest)} interest · ${money(result.netWorth)} net worth in ${state.years} yr${result === base ? '' : ` (${money(result.netWorth - base.netWorth, { signed: true })})`}</small></span><b>${result === base || !result.done || !base.done ? '' : shiftLabel(result.done, base.done)}</b>`,
					})),
				}),
				new Component({
					tag: 'p',
					addClass: ['note'],
					innerHTML: `<b>The order that follows:</b> 1. take any match work offers (${matchNow}) · 2. put into the HSA what you'll spend on medical in the next year or two, since that's where its tax break pays; past that, while the debt is with you, it does more there · 3. pay ${escape([...others].sort((a, b) => b.rate - a.rate)[0].name)} back from the HSA for any medical bills you paid out of pocket since it opened (that's tax-free, any time) · 4. ${work.answer === 'match' ? 'cut the 401k to what still gets the whole match' : 'pause the 401k'} and send that take-home to the costliest debt, then the next · 5. once they're gone, turn the 401k back up past where it was to catch up, while there's room under the limit. How long to pause is yours to weigh: the net worth column is what it costs or gains.`,
				}),
			],
		});
	}

	milestones(result, debts) {
		const cash = this.start.accounts.filter(account => account.kind === 'cash').map(account => account.name);
		const cushion = this.start.spending * 3;
		const cards = debts.filter(debt => debt.revolving).map(debt => debt.name);
		const cashIn = month => cash.reduce((total, name) => total + (month.accounts[name] ?? 0), 0);

		return [
			...debts.map(debt => [`${debt.name} paid off`, result.debtFree[debt.name]]),
			cards.length > 1 && [
				'Every card paid off',
				cards.some(name => !result.debtFree[name])
					? null
					: cards
							.map(name => result.debtFree[name])
							.sort()
							.at(-1),
			],
			cash.length && [
				`Three months of spending in cash (${money(cushion)})`,
				firstMonth(result.months, month => cashIn(month) >= cushion),
			],
			result.months[0].netWorth < 0 && [
				'Own more than you owe',
				firstMonth(result.months, month => month.netWorth >= 0),
			],
		].filter(Boolean);
	}

	update() {
		const projected = this.projections();
		const { asIs, scenario, debts, years, payrollFreed } = projected;
		const moved =
			Math.abs(payrollFreed) >= 1 ||
			Object.values(this.state.cuts ?? {}).some(Boolean) ||
			this.state.debtExtra > 0 ||
			Object.values(this.state.extraAccount ?? {}).some(Boolean) ||
			(this.state.rollover && debts.length > 1);
		const freed = Object.values(this.state.cuts ?? {}).reduce((total, cut) => total + (cut || 0), 0) + payrollFreed;
		const leftover = this.start.leftover + freed;
		const putAside =
			(Number(this.state.debtExtra) || 0) +
			Math.max(0, payrollFreed) +
			projected.spare +
			Object.values(this.state.extraAccount ?? {}).reduce((total, amount) => total + (amount || 0), 0);
		const borrowed = putAside - Math.max(0, leftover);
		const diff = scenario.netWorth - asIs.netWorth;
		// The charts end two years past the later debt-free date (as you are, or with these levers), not at the far end
		// of the span, where the lines only run flat
		const lastFree = [this.freeOf(projected.scenario), this.freeOf(projected.asIs)].filter(date => date && date !== 'already').sort().at(-1);
		const chartEnd = lastFree ? `${Number(lastFree.slice(0, 4)) + 2}${lastFree.slice(4)}` : '9999-12';
		const sampled = result => {
			const months = result.months.filter(month => month.month <= chartEnd);

			return months.filter((_, index) => index % 3 === 0 || index === months.length - 1);
		};

		this.results.empty();
		this.hero.empty();
		this.lastOrder = projected.order;
		this.lastScenario = projected.scenario;
		this.hero.elem.append(this.wayOutCard(projected).elem, this.aheadCard(projected).elem);

		const headline = section(
			`In ${years} year${years === 1 ? '' : 's'}`,
			null,
			new Component({
				innerHTML: `
					<div class="headline">
						<div class="stat"><span>Each month</span><b>${money(leftover, { signed: true })}</b></div>
						<div class="stat"><span>Net worth</span><b>${money(scenario.netWorth)}</b></div>
						${debts.length ? `<div class="stat"><span>Interest paid</span><b>${money(scenario.interestPaid)}</b></div>` : ''}
						<div class="stat"><span>Growth earned</span><b>${money(scenario.growth)}</b></div>
					</div>
					<div class="compare">${
						moved
							? `<b>${money(diff, { signed: true })}</b> net worth and <b>${money(asIs.interestPaid - scenario.interestPaid)}</b> less interest than carrying on as you are`
							: 'This is carrying on as you are: move a lever to compare'
					}</div>
					${
						putAside && borrowed > 0
							? `<p class="note">The levers put ${money(putAside)} a month toward debts and accounts, but the month only leaves ${money(Math.max(0, leftover))}: the other ${money(borrowed)} is borrowed on a card each month. Spend less to cover it.</p>`
							: ''
					}`,
			}),
		);

		const asIsWhen = Object.fromEntries(this.milestones(asIs, debts));
		const milestones = section(
			'Milestones',
			'When each happens with these levers, against carrying on as you are',
			new List({
				noStyle: true,
				items: this.milestones(scenario, debts).map(([name, month]) => {
					const { text, tone } = milestoneNote(month, asIsWhen[name]);

					return {
						addClass: ['milestone'],
						innerHTML: `
							<span>${escape(name)}<small class="${tone}">${escape(text)}</small></span>
							<b>${whenLabel(month)}</b>`,
					};
				}),
			}),
		);

		const netWorthChart = section(
			'Net worth',
			'What you have minus what you owe',
			new LineChart({
				events: this.chartEvents(),
				label: 'Net worth over time, with these levers against carrying on as you are',
				series: [
					{
						name: 'As you are',
						color: '#8f8f8f',
						dashed: true,
						points: sampled(asIs).map(m => ({ month: m.month, value: m.netWorth })),
					},
					{
						name: 'With these levers',
						color: '#3987e5',
						endMarker: true,
						points: sampled(scenario).map(m => ({ month: m.month, value: m.netWorth })),
					},
				],
			}),
			this.legend([
				['#3987e5', 'With these levers'],
				['#8f8f8f', 'As you are (dashed)'],
			]),
		);

		const debtChart = debts.length
			? section(
					'What you owe',
					'Every debt together',
					new LineChart({
				events: this.chartEvents(),
						label: 'Total debt over time, with these levers against carrying on as you are',
						series: [
							{
								name: 'As you are',
								color: '#8f8f8f',
								dashed: true,
								points: sampled(asIs).map(m => ({ month: m.month, value: m.debt })),
							},
							{
								name: 'With these levers',
								color: moneyOut,
								endMarker: true,
								points: sampled(scenario).map(m => ({ month: m.month, value: m.debt })),
							},
						],
					}),
					this.legend([
						[moneyOut, 'With these levers'],
						['#8f8f8f', 'As you are (dashed)'],
					]),
				)
			: null;

		const accountNames = Object.keys(scenario.months[0].accounts).slice(0, accountColors.length);
		const accountsChart = section(
			'Where the money sits',
			'Each account with these levers',
			new LineChart({
				events: this.chartEvents(),
				label: 'Each account balance with these levers',
				series: accountNames.map((name, index) => ({
					name,
					color: accountColors[index],
					points: sampled(scenario).map(m => ({ month: m.month, value: m.accounts[name] })),
				})),
			}),
			this.legend(accountNames.map((name, index) => [accountColors[index], name])),
		);

		if (debtChart) this.hero.elem.append(debtChart.elem, this.payoffCharts(asIs, scenario, sampled));

		this.results.elem.append(
			...[
				headline,
				this.workOrDebtCard(),
				this.dealCard(projected),
				this.cushionCard(projected),
				this.cardTacticsCard(projected),
				this.priorityCard(projected),
				milestones,
				netWorthChart,
				accountsChart,
			]
				.filter(Boolean)
				.map(card => card.elem),
		);
	}

	/**
	 * How big a cushion, and when to grow it: the plan run with each, its debt-free date, what it pays in interest and
	 * what its short months put on a card. The plan only sees the costs it knows about; the cushion's other job is the
	 * ones it doesn't
	 */
	cushionCard() {
		if (!this.cushionAccount()) return null;

		const month = this.cushionTarget();
		const options = [
			{ name: 'Just the $3,000 starter', overrides: { growCushion: false } },
			{ name: `${money(6000)} once the cards are paid`, overrides: { growCushion: true, cushionAmount: 6000, cushionNow: false } },
			{ name: `${money(month)} (a month) once the cards are paid`, overrides: { growCushion: true, cushionAmount: 0, cushionNow: false } },
			{ name: `${money(month * 2)} (two months) once the cards are paid`, overrides: { growCushion: true, cushionAmount: month * 2, cushionNow: false } },
			{ name: `${money(6000)} starting now`, overrides: { growCushion: true, cushionAmount: 6000, cushionNow: true } },
			{ name: `${money(month)} starting now`, overrides: { growCushion: true, cushionAmount: 0, cushionNow: true } },
		].map(option => ({ ...option, result: this.projections(option.overrides).scenario }));
		// What each costs: interest paid less what the savings earned meanwhile
		const cost = option => option.result.interestPaid - option.result.growth;
		const cheapest = options.reduce((best, option) => (cost(option) < cost(best) - 1 ? option : best), options[0]);
		const current = options.find(option =>
			Object.entries(option.overrides).every(([key, value]) => (key === 'cushionAmount' ? (this.state.cushionAmount || 0) === value : Boolean(this.state[key]) === Boolean(value))),
		);
		const dateWords = date => (date && date !== 'already' ? monthLabel(date) : `not in ${this.state.years} years`);

		return section(
			'How big a cushion, and when',
			`The plan run with each. What each costs is the interest paid less what savings earn, against the cheapest; on cards is what short months borrow because the cushion couldn't cover them. The plan only sees the costs it knows about: a breakdown it doesn't know is the cushion's other job, so the cheapest isn't always the safest`,
			new List({
				noStyle: true,
				addClass: ['upcoming', 'picks'],
				items: options.map(option => {
					const extra = cost(option) - cost(cheapest);

					return {
						pressable: option !== current,
						title: option === current ? 'What the plan uses now' : 'Pick to use this one',
						onPointerPress: () => option !== current && this.set(option.overrides),
						innerHTML: `<span class="when">${option === current ? '✓ using' : ''}${option === cheapest ? `${option === current ? ' · ' : ''}cheapest` : ''}</span><span>${escape(option.name)}<small>Debt-free ${dateWords(this.freeOf(option.result))} · ${option.result.borrowed >= 1 ? `${money(option.result.borrowed)} goes on cards` : 'nothing goes on a card'}</small></span><b>${option === cheapest ? '' : `<span class="more">${money(extra)}</span><small>costs more</small>`}</b>`,
					};
				}),
			}),
		);
	}

	/** The savings account the cushion grows in: one named savings, else the first cash account */
	cushionAccount() {
		const cash = this.start.accounts.filter(account => account.kind === 'cash');

		return (cash.find(account => /money market|savings/i.test(account.name)) ?? cash[0])?.name;
	}

	/** One month of what the household spends, rounded to a hundred: what an emergency fund starts at */
	cushionTarget() {
		return Math.round(this.start.spending / 100) * 100;
	}

	/**
	 * A deal that turns up (a cheap trailer): what it saves against what the plan set aside for it, the interest of buying
	 * now with what the cushion can't cover, and what it does to the debt-free date
	 */
	dealCard({ scenario }) {
		const deal = (this.deal ??= { name: '', price: '', replaces: '', quick: '', slow: '' });
		const planned = this.eventsAhead().filter(event => Number(event.cost) > 0 && !(Number(event.every) > 0) && !event.loan && !event.from);
		const answer = new Component({ addClass: ['dealAnswer'] });
		const cash = this.start.accounts.filter(account => account.kind === 'cash').reduce((total, account) => total + account.balance, 0);
		// What stays in the bank: the starter $3,000 until the grown cushion is in place
		const cushion = 3000;
		const today = new Date();
		const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
		const shift = (from, to) => {
			const [a, b] = [from, to].map(iso => (iso ? iso.split('-').map(Number) : null));

			return a && b ? (b[0] - a[0]) * 12 + b[1] - a[1] : 0;
		};
		const later = (from, months) => {
			const [year, mon] = from.split('-').map(Number);
			const date = new Date(year, mon - 1 + months, 1);

			return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
		};
		// Selling the one it replaces: quick (next month) or slow (in four), each judged on its own
		const sales = () =>
			[
				{ label: 'Sold quick', amount: Number(deal.quick) || 0, months: 1 },
				{ label: 'Sold slow', amount: Number(deal.slow) || 0, months: 4 },
			].filter(sale => sale.amount > 0);
		const weigh = (price, replaced, sale) => {
			const withIt = this.projections({
				extraEvents: [{ month, cost: price }, ...(sale ? [{ month: later(month, sale.months), cost: -sale.amount }] : [])],
				...(replaced && { lifeEvents: { ...this.state.lifeEvents, [replaced.id]: false } }),
			}).scenario;
			const extraInterest = withIt.interestPaid - scenario.interestPaid;
			const result = judgeDeal({
				price,
				planned: replaced ? Number(replaced.cost) : 0,
				cash,
				cushion,
				interestChange: extraInterest,
				monthsLater: shift(this.freeOf(scenario), this.freeOf(withIt)),
				sale: sale?.amount ?? 0,
			});
			const headline = {
				buy: `Worth it: ${money(result.saving)} ahead, paid from the bank`,
				'buy, borrowing a little': `Worth it: ${money(result.net)} ahead even after the interest on ${money(result.onCard)} borrowed${sale ? ' until it sells' : ''}`,
				pass: sale
					? `Not worth it: it costs ${money(-result.net)} more than ${sale.label.toLowerCase()} brings back`
					: `Not worth it: the interest of buying early (${money(Math.max(0, extraInterest))}) is more than it saves`,
				wait: "It isn't on the plan: wait 48 hours, and if it's still worth it, add it on Events first",
			}[result.verdict];
			const shifted = result.monthsLater;
			let planWords = sale ? '' : 'Not on the plan: all of it is new spending';

			if (replaced) planWords = `The plan sets aside ${money(Number(replaced.cost))} for ${escape(replaced.name)} (${monthLabel(replaced.date.slice(0, 7))})`;

			return `
				${sale ? `<p class="dealSale">${sale.label}: ${money(sale.amount)} back in ${sale.months === 1 ? 'a month' : `${sale.months} months`}</p>` : ''}
				<p class="dealVerdict ${result.verdict === 'pass' || result.verdict === 'wait' ? 'more' : 'less'}"><b>${escape(headline)}</b></p>
				<p class="note">${[
					planWords,
					`${money(result.fromCash)} from the bank leaves ${money(result.cushionLeft)} (keeping ${money(cushion)} for emergencies)`,
					result.onCard ? `${money(result.onCard)} would go on the cheapest card until it's paid back` : 'nothing goes on a card',
					shifted ? `debt-free ${Math.abs(shifted)} month${Math.abs(shifted) === 1 ? '' : 's'} ${shifted > 0 ? 'later' : 'sooner'}` : 'debt-free date unchanged',
				]
					.filter(Boolean)
					.join(' · ')}</p>`;
		};
		const judge = () => {
			const price = Number(deal.price) || 0;

			if (!price) {
				answer.elem.innerHTML = '<p class="note">Type what it costs, all in (pickup, repairs, title), and what it would replace. Trading up? Add what the old one sells for, quick and slow.</p>';

				return;
			}

			const replaced = planned.find(event => event.id === deal.replaces);
			const options = sales();

			answer.elem.innerHTML = options.length ? options.map(sale => weigh(price, replaced, sale)).join('') : weigh(price, replaced);
		};

		judge();

		return section(
			'A deal came up: buy it now?',
			"Weigh a deal before jumping the plan's line: what it saves against what the plan set aside, what borrowing for it costs, and what it does to the dates",
			new Component({
				addClass: ['dealInputs'],
				append: [
					new Input({ value: deal.name, placeholder: 'What (a used stock trailer)', 'aria-label': 'What it is', onInput: event => (deal.name = event.target.value) }),
					this.numberInput({ value: deal.price, label: 'Price, all in', placeholder: 'Price, all in', step: 50, onInput: value => ((deal.price = value), judge()) }),
					new Select({
						'aria-label': 'What it replaces',
						value: deal.replaces,
						options: [
							{ label: 'Replaces nothing planned', value: '' },
							...planned.map(event => ({ label: `Replaces ${event.name} (${money(Number(event.cost))}, ${monthLabel(event.date.slice(0, 7))})`, value: event.id })),
						],
						onChange: event => ((deal.replaces = event.target.value), judge()),
					}),
					this.numberInput({ value: deal.quick, label: 'Old one sells for, quick', placeholder: 'Old one sells for, quick', step: 100, onInput: value => ((deal.quick = value), judge()) }),
					this.numberInput({ value: deal.slow, label: 'Or slow (4 months)', placeholder: 'Or slow, in 4 months', step: 100, onInput: value => ((deal.slow = value), judge()) }),
				],
			}),
			answer,
		);
	}

	/**
	 * Three ways to pay the cards, side by side: as planned, moved into a fixed home equity loan, or the costliest card
	 * moved to a 0% balance-transfer card that turns to a usual card rate when the promotion ends
	 */
	cardTacticsCard({ scenario }) {
		const cards = this.start.debts.filter(debt => debt.revolving && debt.balance > 0).sort((a, b) => b.rate - a.rate);

		if (!cards.length) return null;

		const today = new Date();
		const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
		const month = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
		const owed = cards.reduce((total, card) => total + card.balance, 0);
		// A home equity loan already planned on Events is compared as it's planned; the others start from the plan without it
		const planned = this.eventsAhead().find(event => event.from && (this.state.lifeEvents?.[event.id] ?? event.likely !== 'maybe'));
		const without = planned ? { lifeEvents: { ...this.state.lifeEvents, [planned.id]: false } } : {};
		const rate = planned ? Number(planned.rate) || 8.5 : 8.5;
		const years = planned ? Number(planned.term) || 5 : 5;
		const loanPayment = (owed * (rate / 100 / 12)) / (1 - (1 + rate / 100 / 12) ** -(years * 12));
		const ways = [
			{
				name: planned ? 'Without the loan' : 'As planned',
				detail: `Extra money at the cards, costliest first (${cards.map(card => `${card.name} ${card.rate}%`).join(', ')})`,
				result: planned ? this.projections(without).scenario : scenario,
				fee: 0,
			},
			{
				name: planned ? `${planned.name} (planned)` : 'Home equity loan',
				detail: `Both cards paid off with a fixed loan against the house: ${money(owed)} at ${rate}% over ${years} years, about ${money(loanPayment)} a month. The mortgage stays as it is`,
				result: planned
					? scenario
					: this.projections({ extraEvents: [{ month, consolidate: { from: cards.map(card => card.name), name: 'Home equity loan', rate, term: years } }] }).scenario,
				fee: 0,
			},
			{
				name: '0% balance transfer',
				detail: `${cards[0].name}'s ${money(cards[0].balance)} moved to a 0% card for 18 months with a 4% fee (${money(cards[0].balance * 0.04)}), 24% on what's left after`,
				result: this.projections({
					...without,
					extraEvents: [{ month, consolidate: { from: [cards[0].name], name: 'Balance-transfer card', revolving: true, rate: 0, fee: 4, promoMonths: 18, rateAfter: 24 } }],
				}).scenario,
				fee: cards[0].balance * 0.04,
			},
		];
		const base = ways[0].result.interestPaid;
		const dateWords = date => (date ? monthLabel(date) : `not in ${this.state.years} years`);

		return section(
			'Paying off the cards: three ways',
			`Each with everything else on this page as it is, starting ${monthLabel(month)}. Moving card debt onto the house makes it secured: falling behind puts the house at risk, and it only pays off if the cards stay paid. Rates and fees are typical guesses`,
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: ways.map(way => {
					const cost = way.result.interestPaid + way.fee - base;

					return {
						innerHTML: `<span class="when">${escape(way.name)}</span><span>Cards gone ${dateWords(this.cardsFreeOf(way.result))} · debt-free ${dateWords(this.freeOf(way.result))}<small>${escape(way.detail)}</small></span><b>${way === ways[0] ? '' : `<span class="${cost < 0 ? 'less' : 'more'}">${cost < 0 ? `${money(-cost)} less` : `${money(cost)} more`}</span><small>interest and fees</small>`}</b>`,
					};
				}),
			}),
		);
	}

	/**
	 * The events worth a pin on a chart: what happened, and what's ahead that moves the plan (a cost of $1,000 or more,
	 * $100 a month or more either way, a loan changing); the small cancellations and upkeep stay on Events
	 */
	chartEvents() {
		const now = new Date().toISOString().slice(0, 7);

		return (this.summary.plan.events ?? []).filter(
			event =>
				event.date.slice(0, 7) <= now ||
				event.loan ||
				event.from ||
				Math.abs(Number(event.cost) || 0) >= 1000 ||
				Math.abs(Number(event.monthly) || 0) >= 100,
		);
	}

	legend(entries) {
		return new Component({
			tag: 'p',
			addClass: ['legend'],
			innerHTML: entries
				.map(([color, name]) => `<span><i style="background: ${color}"></i>${escape(name)}</span>`)
				.join(''),
		});
	}
}
