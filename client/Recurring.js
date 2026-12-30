import { Button, Component, EmptyState, List, Notify, Select, View, failureReason, styled } from '@vanilla-bean/components';

import { assignTransactions } from '../shared/actuals';
import { CONTRACT_GROUPS, findContracts, maybeYearly } from '../shared/contracts';
import { renewalsAhead } from '../shared/renewals';

import { getTransactions, plan } from './api';
import Timeline from './charts/Timeline';
import { hoverTooltip } from './charts/tooltip';
import { dateLabel, escape, money, monthLabel } from './format';
import { onLabelsChanged } from './editTransaction';
import { openLineDetail } from './LineDetail';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const STORAGE_KEY = 'budget-visualizer:recurring';
const IN = moneyIn;
const OUT = moneyOut;

const remembered = () => {
	try {
		return localStorage.getItem(STORAGE_KEY) ?? '3';
	} catch {
		return '3';
	}
};

const remember = value => {
	try {
		localStorage.setItem(STORAGE_KEY, value);
	} catch {
		// A private window keeps no storage: the timeline starts on three years next time
	}
};

const isoDay = date => date.toISOString().slice(0, 10);

const GROUP_ORDER = new Map(CONTRACT_GROUPS.map((group, index) => [group.name, index]));

/** By kind (the order the groups read in), then still going before ended, then the biggest first */
const byGroup = list =>
	[...list].sort(
		(a, b) =>
			GROUP_ORDER.get(a.group) - GROUP_ORDER.get(b.group) ||
			Number(b.active) - Number(a.active) ||
			b.monthly - a.monthly,
	);

/** The contracts with a heading row before each group: its name, and what its still-going contracts come to a month */
const withHeadings = list => {
	const rows = [];

	for (const contract of byGroup(list)) {
		if (rows.at(-1)?.group !== contract.group && !rows.some(row => row.heading === contract.group)) {
			const members = list.filter(each => each.group === contract.group);

			rows.push({
				heading: contract.group,
				group: contract.group,
				monthly: members.filter(each => each.active).reduce((sum, each) => sum + each.monthly, 0),
			});
		}

		rows.push(contract);
	}

	return rows;
};

const yearOf = iso => iso.slice(0, 4);

/** A day, with its year when it isn't this one */
const whenLabel = iso =>
	yearOf(iso) === String(new Date().getFullYear()) ? dateLabel(iso) : `${dateLabel(iso)} ${yearOf(iso)}`;

/** What broke a contract's rhythm, in a few words each */
const badges = contract =>
	[
		contract.active &&
			contract.next < isoDay(new Date(Date.now() - 5 * 864e5)) &&
			`late: due ${whenLabel(contract.next)}`,
		contract.missed.length && `${contract.missed.length} missed`,
		contract.steps.length &&
			(contract.steps.at(-1).to > contract.steps.at(-1).from ? 'price went up' : 'price went down'),
		contract.odd.length && `${contract.odd.length} out of line`,
		contract.doubled.length && `${contract.doubled.length} charged twice`,
		contract.returnedTotal >= 1 && `${money(contract.returnedTotal)} came back`,
		contract.unbudgeted && 'not in the budget',
	].filter(Boolean);

export default class Recurring extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.renewals li { cursor: pointer; border-radius: 4px; }

		.renewals li:hover { background: ${theme.colors.raised}; }

		.renewals .late { color: ${theme.colors.warning}; font-size: 0.85em; }

		.controls {
			display: flex;
			gap: ${theme.space.sm};

			select { width: auto; }
		}

		.timeline svg {
			width: 100%;
			display: block;

			.laneHit { fill: transparent; }
			.lane:hover .laneHit { fill: ${theme.colors.raised}; }
			.headingLabel { fill: ${theme.colors.muted}; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; }
			.headingRule { stroke: ${theme.colors.border}; }
			.headingValue { fill: ${theme.colors.muted}; }
			.laneLabel, .laneValue { fill: ${theme.colors.white}; font-size: 12px; font-variant-numeric: tabular-nums; }
			.laneValue { fill: ${theme.colors.muted}; }
			.ended { opacity: 0.55; }
			.span { stroke-width: 2; opacity: 0.45; }
			.span.due { stroke-dasharray: 3 3; }
			.missed { fill: ${theme.colors.warning}; }
			.step { fill: ${theme.colors.white}; }
			.returned { stroke: ${IN}; stroke-width: 2; }
			.today { stroke: ${theme.colors.white}; stroke-width: 1; stroke-dasharray: 2 3; opacity: 0.6; }
		}

		.pickable .lane { cursor: pointer; }

		.contracts { display: grid; gap: 2px; }

		.contract {
			display: grid;
			grid-template-columns: minmax(9em, 1.4fr) 7.5em 7em 7em 8em;
			align-items: center;
			gap: ${theme.space.sm};
			padding: 5px 4px;
			border-radius: 4px;
			cursor: pointer;
			font-size: 0.9em;
			line-height: 1.3;
			font-variant-numeric: tabular-nums;

			&:hover { background: ${theme.colors.raised}; }

			small { display: block; color: ${theme.colors.muted}; }
			.number { text-align: right; }
			.badge {
				display: inline-block;
				margin: 2px 4px 0 0;
				padding: 0 6px;
				border-radius: 8px;
				font-size: 0.78em;
				background: ${theme.colors.raised};
				color: ${theme.colors.warning};
			}
			.badge.good { color: ${IN}; }

			&.groupHead {
				cursor: default;
				margin-top: ${theme.space.sm};
				padding-bottom: 2px;
				border-bottom: 1px solid ${theme.colors.border};
				font-size: 0.75em;
				text-transform: uppercase;
				letter-spacing: 0.06em;
				color: ${theme.colors.muted};

				&:hover { background: none; }
			}

			&.head {
				cursor: default;
				font-size: 0.75em;
				color: ${theme.colors.muted};

				&:hover { background: none; }
			}

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) 6.5em;

				.cadence, .lastYear, .when { display: none; }
			}
		}

		.detailFacts { margin-bottom: 8px; line-height: 1.5; }
		.detailFacts h3 { font-size: 0.9em; margin: 10px 0 2px; }
	`,
) {
	build() {
		this.body = pageShell(this, 'recurring');
		this.years = remembered();
		this.controls = new Component({ appendTo: this.body, addClass: ['controls'] });
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, people, reviewed, lines, events] = await Promise.all([
			getTransactions(),
			plan.people.list(),
			plan.reviewed.list(),
			plan.lines.list(),
			plan.events.list(),
		]);
		const refused =
			failureReason(transactions) ?? failureReason(people) ?? failureReason(reviewed) ?? failureReason(lines);
		const listOf = response => (Array.isArray(response.body) ? response.body : Object.values(response.body ?? {}));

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

		this.people = listOf(people);
		this.events = failureReason(events) ? [] : listOf(events);
		this.hidden = new Map(
			listOf(reviewed)
				.filter(entry => entry.flag.startsWith('contract:'))
				.map(entry => [entry.flag.slice(9), entry]),
		);
		this.all = findContracts(transactions.body, { people: this.people }).map(contract => {
			if (contract.direction !== 'out' || !contract.active) return contract;

			// Still charging, and its latest charges count toward no budget line
			const latest = contract.transactions.slice(-3);
			const loose = assignTransactions(latest, listOf(lines)).get(null).length === latest.length;

			return loose ? { ...contract, unbudgeted: true } : contract;
		});
		this.yearly = maybeYearly(transactions.body, this.all);
		this.renewals = renewalsAhead(listOf(lines), transactions.body);
		this.show();
	}

	/** The yearly and twice-yearly bills due in the next few months, from when each last charged */
	renewalsCard() {
		if (!this.renewals.length) return null;

		const total = this.renewals.reduce((sum, renewal) => sum + renewal.amount, 0);
		const everyWords = months => {
			if (Number(months) === 12) return 'yearly';

			return Number(months) % 12 === 0 ? `every ${Number(months) / 12} years` : `every ${months} months`;
		};

		return section(
			'Big bills coming',
			`The yearly and twice-yearly charges due in the next 4 months: ${money(total)} in all. Pick one to see its charges`,
			new List({
				noStyle: true,
				addClass: ['upcoming', 'renewals'],
				items: this.renewals.map(renewal => ({
					pressable: true,
					onPointerPress: () =>
						openLineDetail({
							title: renewal.line.name,
							pick: all => assignTransactions(all.filter(transaction => transaction.amount < 0), [renewal.line]).get(renewal.line.id) ?? [],
						}),
					innerHTML: `<span class="when">${dateLabel(renewal.next)}</span><span>${escape(renewal.line.name)}${renewal.late ? ' <em class="late">due, not seen yet</em>' : ''}<small>${everyWords(renewal.line.chargeEvery)} · last charged ${dateLabel(renewal.last.date)}${Math.abs(renewal.amount + renewal.last.amount) >= 1 ? ` · it was ${money(-renewal.last.amount)}` : ''}</small></span><b>${money(renewal.amount)}</b>`,
				})),
			}),
		).elem;
	}

	showControls() {
		this.controls.empty();
		this.controls.elem.append(
			new Select({
				'aria-label': 'How far back the timeline reaches',
				options: [
					{ label: 'Last 2 years', value: '2' },
					{ label: 'Last 3 years', value: '3' },
					{ label: 'Last 5 years', value: '5' },
					{ label: 'Last 10 years', value: '10' },
				],
				value: this.years,
				onChange: event => {
					this.years = event.target.value;
					remember(this.years);
					this.show();
				},
			}).elem,
		);
	}

	show() {
		this.showControls();
		this.content.empty();

		const today = new Date();
		const from = isoDay(new Date(today.getFullYear() - Number(this.years), today.getMonth(), today.getDate()));
		const to = isoDay(new Date(today.getFullYear(), today.getMonth() + 2, today.getDate()));
		const contracts = this.all.filter(contract => !this.hidden.has(contract.key) && contract.last >= from);
		const active = contracts.filter(contract => contract.active);
		const sum = list => list.reduce((total, contract) => total + contract.monthly, 0);
		const comingIn = active.filter(contract => contract.direction === 'in');
		const goingOut = active.filter(contract => contract.direction === 'out');
		const ended = contracts.filter(contract => !contract.active);
		const ordered = withHeadings(contracts);

		this.content.elem.append(
			...[
			section(
				'Recurring',
				'What keeps paying you and what keeps charging you, found from the rhythm of your transactions',
				new Component({
					addClass: ['headline'],
					innerHTML: `
						<div class="stat"><span>Coming in</span><b>${money(sum(comingIn))}/mo</b></div>
						<div class="stat"><span>Going out</span><b>${money(sum(goingOut))}/mo</b></div>
						<div class="stat"><span>Still going</span><b>${active.length}</b></div>
						<div class="stat"><span>Ended</span><b>${ended.length}</b></div>
						<div class="stat"><span>Something off</span><b>${active.filter(contract => badges(contract).some(badge => !/came back/.test(badge))).length}</b></div>`,
				}),
			).elem,
			this.renewalsCard(),
			section(
				'Across time',
				'Each lane from start to stop, dashed to when it is next due; a mark per payment, as tall as its amount. Dots below are missed periods, diamonds price changes, ticks above money that came back',
				new Timeline({ contracts: ordered, from, to, events: this.events, onPick: contract => this.open(contract) }),
				new Component({
					tag: 'p',
					addClass: ['legend'],
					innerHTML: `<span><i style="background: ${IN}"></i>Coming in</span><span><i style="background: ${OUT}"></i>Going out</span>`,
				}),
			).elem,
			this.listCard('Coming in', 'Paychecks, rent and benefits', comingIn).elem,
			this.listCard('Going out', 'The mortgage, bills and subscriptions', goingOut).elem,
			this.yearlyCard()?.elem,
			ended.length ? this.listCard('Ended', 'Stopped since the timeline begins', ended).elem : null,
			this.hidden.size
				? new Component({
						tag: 'p',
						addClass: ['note'],
						append: [
							`${this.hidden.size} hidden as not a contract · `,
							new Button({
								textContent: 'Show them again',
								size: 'small',
								onPointerPress: () => this.showAllAgain(),
							}),
						],
					}).elem
				: null,
			].filter(Boolean),
		);
	}

	/** Subscriptions bought once in the last year: too few charges for a rhythm, but each likely renews a year on */
	yearlyCard() {
		const list = (this.yearly ?? []).filter(entry => !this.hidden.has(entry.key));

		if (!list.length) return null;

		const today = new Date().toISOString().slice(0, 10);

		return section(
			'Maybe yearly',
			`Charged once in the last year by what looks like a subscription: ${money(list.reduce((total, entry) => total + entry.amount, 0))} a year if they all renew. Hide any that aren't`,
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: list.map(entry => ({
					append: [
						new Component({ tag: 'span', addClass: ['when'], textContent: monthLabel(entry.renews.slice(0, 7)).replace(/^(\w{3})\w*/, '$1') }),
						new Component({
							tag: 'span',
							innerHTML: `${escape(entry.name)}<small>${entry.renews <= today ? 'Was due to renew' : 'Renews about'} ${dateLabel(entry.renews)} · bought ${dateLabel(entry.date)}, ${entry.date.slice(0, 4)}${entry.category ? ` · ${escape(entry.category)}` : ''}</small>`,
						}),
						new Component({
							tag: 'b',
							append: [
								`${money(entry.amount)} `,
								new Button({
									textContent: 'Not one',
									size: 'small',
									variant: 'flat',
									onPointerPress: () => this.hide(entry),
								}),
							],
						}),
					],
				})),
			}),
		);
	}

	listCard(title, subtitle, list) {
		const element = new Component({ addClass: ['contracts'] });
		const rows = withHeadings(list);
		const contracts = rows.filter(row => !row.heading);

		element.elem.innerHTML = `
			<div class="contract head"><span></span><span class="cadence">how often</span><span class="number">usually</span><span class="number lastYear">last 12 months</span><span class="number when">${title === 'Ended' ? 'last' : 'next'}</span></div>`;
		// Group heads between them; each contract a row the pointer or the keyboard presses to open it
		element.elem.append(
			...rows.map(contract =>
				contract.heading
					? new Component({
							addClass: ['contract', 'groupHead'],
							innerHTML: `<span>${escape(contract.heading)}</span><span class="cadence"></span><span class="number">${title === 'Ended' ? '' : `${money(contract.monthly)}/mo`}</span><span class="lastYear"></span><span class="when"></span>`,
						}).elem
					: new Component({
							addClass: ['contract'],
							'data-index': contracts.indexOf(contract),
							pressable: true,
							onPointerPress: () => this.open(contract),
							innerHTML: `
								<span>${escape(contract.name)}<small>since ${whenLabel(contract.first)}</small>${badges(contract)
									.map(badge => `<span class="badge${/came back/.test(badge) ? ' good' : ''}">${escape(badge)}</span>`)
									.join('')}</span>
								<span class="cadence">${escape(contract.cadence)}</span>
								<span class="number">${contract.varies ? '~' : ''}${money(contract.typical)}<small>${money(contract.monthly)}/mo</small></span>
								<span class="number lastYear">${money(contract.lastYear)}</span>
								<span class="number when">${whenLabel(title === 'Ended' ? contract.last : contract.next)}</span>`,
						}).elem,
			),
		);
		hoverTooltip(element.elem, event => {
			const contract = contracts[event.target.closest('.contract[data-index]')?.dataset.index];

			return (
				contract &&
				`<b>${escape(contract.name)}</b><br>${money(contract.total)} over ${contract.count} payments<br>pick for its whole history`
			);
		});

		return section(
			title,
			subtitle,
			list.length
				? element
				: new EmptyState({
						icon: 'repeat',
						title: 'None',
						message: 'Nothing here repeats steadily enough yet to count as a contract',
					}),
		);
	}

	/** A contract's whole history, with what broke its rhythm spelled out above it */
	open(contract) {
		const ids = new Set([...contract.transactions, ...contract.returned].map(transaction => transaction.id));
		const facts = [
			`<b>${escape(contract.cadence)}</b>, usually ${money(contract.typical, { cents: true })} · ${money(contract.total)} over ${contract.count} payments since ${whenLabel(contract.first)}${contract.active ? ` · next ${whenLabel(contract.next)}` : ` · ended ${whenLabel(contract.last)}`}`,
			contract.steps.length &&
				`<h3>Price changes</h3>${contract.steps.map(step => `${whenLabel(step.date)}: ${money(step.from, { cents: true })} → ${money(step.to, { cents: true })}`).join('<br>')}`,
			contract.missed.length && `<h3>Missed</h3>${contract.missed.map(monthLabel).join(', ')}`,
			contract.odd.length &&
				`<h3>Out of line</h3>${contract.odd.map(payment => `${whenLabel(payment.date)}: ${money(payment.amount, { cents: true })}`).join('<br>')}`,
			contract.doubled.length && `<h3>Charged twice</h3>${contract.doubled.map(whenLabel).join(', ')}`,
			contract.returned.length &&
				`<h3>${contract.direction === 'out' ? 'Refunds and money back' : 'Paid back to them'}</h3>${contract.returned.map(back => `${whenLabel(back.date)}: ${money(Math.abs(back.amount), { cents: true })}`).join('<br>')}`,
		].filter(Boolean);

		openLineDetail({
			title: contract.name,
			sign: contract.direction === 'in' ? 1 : -1,
			pick: transactions => transactions.filter(transaction => ids.has(transaction.id)),
			actions: [
				new Component({ addClass: ['detailFacts'], innerHTML: facts.join('<br>') }),
				new Button({
					textContent: 'Hide as not a contract',
					size: 'small',
					onPointerPress: () => this.hide(contract),
				}),
			],
		});
	}

	async hide(contract) {
		const saved = await plan.reviewed.create({ flag: `contract:${contract.key}`, note: contract.name });
		const refused = failureReason(saved);

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not hide it: ${refused}` });

			return;
		}

		this.hidden.set(contract.key, saved.body);
		this.show();
		new Notify({
			content: `Hid ${contract.name}`,
			timeout: 6000,
			actions: [{ textContent: 'Undo', onPointerPress: () => this.showAgain(contract.key) }],
		});
	}

	/** Show one hidden contract again; false (and said) when the server refused */
	async showAgain(key) {
		const entry = this.hidden.get(key);

		if (!entry) return true;

		const refused = failureReason(await plan.reviewed.delete(entry.id));

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not bring it back: ${refused}` });

			return false;
		}

		this.hidden.delete(key);
		this.show();

		return true;
	}

	async showAllAgain() {
		for (const key of [...this.hidden.keys()]) if (!(await this.showAgain(key))) return;
	}
}
