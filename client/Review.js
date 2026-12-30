import {
	Button,
	Component,
	EmptyState,
	List,
	Notify,
	SectionLabel,
	Select,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { assignTransactions, recentMonths } from '../shared/actuals';
import { isTransfer } from '../shared/ledger';
import { KINDS, comparedWithLastYear, findFlags } from '../shared/review';

import { getBudget, getTransactions, plan } from './api';
import BarList from './charts/BarList';
import { dateLabel, escape, money } from './format';
import { onLabelsChanged } from './editTransaction';
import { openLineDetail } from './LineDetail';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const shortDay = iso =>
	new Date(`${iso}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });

const monthName = key => new Date(`${key}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' });

const SEVERITY = { high: 'Check this', medium: 'Worth a look', low: 'Note' };

export default class Review extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.flagRow {
			display: grid;
			grid-template-columns: 6.5em minmax(0, 1fr) auto auto;
			align-items: center;
			gap: ${theme.space.xs} ${theme.space.md};
			padding: ${theme.space.sm} 0;
			border-top: 1px solid ${theme.colors.border};

			&:first-child { border-top: none; }

			line-height: 1.35;

			small {
				display: block;
				color: ${theme.colors.muted};
			}

			.severity { font-size: 0.8em; color: ${theme.colors.muted}; }
			.severity.high { color: ${theme.colors.warning}; }
			.amount { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; }
			.actions { display: flex; gap: ${theme.space.xs}; }

			&.dismissed { opacity: 0.5; }

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) auto;

				.severity { grid-column: 1 / -1; }
				.actions { grid-column: 1 / -1; }
			}
		}

		.controls {
			display: flex;
			flex-wrap: wrap;
			gap: ${theme.space.sm};
			margin-bottom: ${theme.space.md};

			select { width: auto; }
		}

		.pickable .row { cursor: pointer; }
	`,
) {
	build() {
		this.body = pageShell(this, 'review');
		this.months = 6;
		this.showDismissed = false;
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, reviewed, budget] = await Promise.all([getTransactions(), plan.reviewed.list(), getBudget()]);
		const refused = failureReason(transactions) ?? failureReason(reviewed) ?? failureReason(budget);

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

		this.transactions = transactions.body;
		this.lines = budget.body.plan.lines;
		this.reviewed = new Map(
			(Array.isArray(reviewed.body) ? reviewed.body : Object.values(reviewed.body ?? {})).map(entry => [
				entry.flag,
				entry,
			]),
		);
		this.changesCard = new Component({ appendTo: this.content });
		this.flagsCard = new Component({ appendTo: this.content });
		this.showChanges();
		this.showFlags();

		if (budget.body.hsaPayback) this.content.elem.append(this.hsaSection(budget.body.hsaPayback).elem);
	}

	/** Medical bills paid out of pocket since the HSA opened: it can pay them back, tax-free */
	hsaSection(payback) {
		const shown = payback.items.slice(0, 40);

		return section(
			'Pay yourself back from the HSA',
			`Medical bills paid from the bank or a card since the HSA opened (${dateLabel(payback.since)} ${payback.since.slice(0, 4)}). The HSA can pay you back for them tax-free, any time, with the receipts`,
			new Component({
				addClass: ['headline'],
				innerHTML: [
					['Could come back', money(payback.total)],
					['Of it, check receipts', money(payback.toCheck)],
					...(payback.fromReceipts?.length
						? [['On store receipts', money(payback.fromReceipts.reduce((total, item) => total + item.amount, 0))]]
						: []),
					...Object.entries(payback.byYear)
						.sort()
						.map(([year, amount]) => [year, money(amount)]),
				]
					.map(([label, value]) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`)
					.join(''),
			}),
			new Component({
				tag: 'p',
				addClass: ['note'],
				textContent:
					"Pharmacies sell more than prescriptions, so only the medical part of those counts. Insurance premiums and gym fees don't count. Bills the HSA card paid itself are already left out. A bill missing here can be relabeled with a Doctor, Dentist, Pharmacy or Eyecare category.",
			}),
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: shown.map(item => ({
					innerHTML: `<span class="when">${dateLabel(item.date)} ${item.date.slice(2, 4)}</span><span>${escape(item.payee)}<small>${escape(item.category ?? '')} · ${escape(item.account ?? '')}${item.check ? ' · <em class="flag">check the receipt</em>' : ''}</small></span><b>${money(item.amount, { cents: true })}</b>`,
				})),
			}),
			payback.fromReceipts?.length
				? new Component({
						append: [
							new SectionLabel({ textContent: 'On store receipts' }),
							new Component({
								tag: 'p',
								addClass: ['note'],
								textContent:
									'Bought at a store, not a pharmacy: over-the-counter medicine, first aid, sunscreen and the like, marked by the store or known by name. The receipt itself is what the HSA asks for.',
							}),
							new List({
								noStyle: true,
								addClass: ['upcoming'],
								items: payback.fromReceipts.slice(0, 40).map(item => ({
									innerHTML: `<span class="when">${dateLabel(item.date)} ${item.date.slice(2, 4)}</span><span>${escape(item.item)}<small>${escape(item.store)}</small></span><b>${money(item.amount, { cents: true })}</b>`,
								})),
							}),
						],
					})
				: null,
		);
	}

	showChanges() {
		const months = recentMonths(new Date(), 3);
		// By budget line, which keeps its name for years; the bank renames its categories now and then
		const charges = this.transactions.filter(transaction => transaction.amount < 0 && !isTransfer(transaction));
		const lineOf = new Map();

		for (const [id, list] of assignTransactions(charges, this.lines)) {
			const name = this.lines.find(line => line.id === id)?.name;

			for (const transaction of list)
				lineOf.set(transaction.id, name ?? `Not budgeted: ${transaction.category || 'Uncategorized'}`);
		}

		const changes = comparedWithLastYear(charges, months, transaction => lineOf.get(transaction.id))
			.filter(change => Math.abs(change.change) >= 5)
			.slice(0, 14);
		const window = `${monthName(months[0])}–${monthName(months.at(-1))}`;

		this.changesCard.empty();
		this.changesCard.elem.append(
			section(
				'Where the money went',
				`Each budget line's monthly average ${window}, against the same months a year before; pick one to see its transactions`,
				changes.length
					? new BarList({
							keepOrder: true,
							rows: changes.map(change => ({
								name: `${change.change > 0 ? '▲' : '▼'} ${change.category}`,
								amount: Math.abs(change.change),
								color: change.change > 0 ? moneyOut : moneyIn,
								detail: `<b>${escape(change.category)}</b><br>${money(change.then)}/mo a year ago → ${money(change.now)}/mo now<br>${money(change.change, { signed: true })} a month`,
								key: change.category,
							})),
							onPick: row =>
								openLineDetail({
									title: row.key,
									pick: transactions => transactions.filter(transaction => lineOf.get(transaction.id) === row.key),
								}),
						})
					: new EmptyState({
							icon: 'clock-rotate-left',
							title: 'Nothing to compare',
							message: 'There is no spending from a year before these months',
						}),
			).elem,
		);
	}

	async dismiss(flag) {
		const saved = await plan.reviewed.create({ flag: flag.id });
		const refused = failureReason(saved);

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not mark it fine: ${refused}` });

			return;
		}

		this.reviewed.set(flag.id, saved.body);
		this.showFlags();

		new Notify({
			content: `Marked fine: ${flag.transactions[0].payee}`,
			timeout: 6000,
			actions: [{ textContent: 'Undo', onPointerPress: () => this.undo(flag) }],
		});
	}

	async undo(flag) {
		const entry = this.reviewed.get(flag.id);
		const refused = entry && failureReason(await plan.reviewed.delete(entry.id));

		if (refused) {
			new Notify({ intent: 'danger', content: `Could not bring it back: ${refused}` });

			return;
		}

		this.reviewed.delete(flag.id);
		this.showFlags();
	}

	flagRow(flag) {
		const [first] = flag.transactions;
		const dismissed = this.reviewed.has(flag.id);
		const dates = flag.transactions.map(transaction => shortDay(transaction.date)).join(' and ');

		return new Component({
			addClass: ['flagRow', ...(dismissed ? ['dismissed'] : [])],
			append: [
				new Component({ addClass: ['severity', flag.severity], textContent: SEVERITY[flag.severity] }),
				new Component({
					innerHTML: `<b>${escape(KINDS[flag.kind])}</b> · ${escape(first.payee)}<small>${escape(dates)} · ${escape(first.account ?? '')}</small><small>${escape(flag.why)}</small>`,
				}),
				new Component({ addClass: ['amount'], textContent: money(-first.amount, { cents: true }) }),
				new Component({
					addClass: ['actions'],
					append: [
						new Button({
							textContent: 'See history',
							size: 'small',
							onPointerPress: () =>
								openLineDetail({
									title: first.payee,
									pick: transactions =>
										transactions.filter(transaction => transaction.payee === first.payee && transaction.amount < 0),
								}),
						}),
						dismissed
							? new Button({ textContent: 'Undo', size: 'small', onPointerPress: () => this.undo(flag) })
							: new Button({ textContent: 'Mark as fine', size: 'small', onPointerPress: () => this.dismiss(flag) }),
					],
				}),
			],
		});
	}

	showFlags() {
		const flags = findFlags(this.transactions, { months: this.months });
		const open = flags.filter(flag => !this.reviewed.has(flag.id));
		const shown = this.showDismissed ? flags : open;

		this.flagsCard.empty();
		this.flagsCard.elem.append(
			section(
				'Worth a look',
				open.length
					? `${open.length} charge${open.length === 1 ? '' : 's'} in the last ${this.months} months: double charges, charges far bigger than usual, tiny charges from strangers, fees, price rises and first visits`
					: `Nothing left to look at from the last ${this.months} months`,
				new Component({
					addClass: ['controls'],
					append: [
						new Select({
							'aria-label': 'How far back to look',
							options: [3, 6, 12, 24].map(count => ({ label: `Last ${count} months`, value: String(count) })),
							value: String(this.months),
							onChange: event => {
								this.months = Number(event.target.value);
								this.showFlags();
							},
						}),
						new Select({
							'aria-label': 'Charges already called fine',
							options: [
								{ label: `Hide the ones marked fine (${flags.length - open.length})`, value: '' },
								{ label: 'Show the ones marked fine too', value: 'shown' },
							],
							value: this.showDismissed ? 'shown' : '',
							onChange: event => {
								this.showDismissed = event.target.value === 'shown';
								this.showFlags();
							},
						}),
					],
				}),
				shown.length
					? new List({ noStyle: true, items: shown.map(flag => this.flagRow(flag)) })
					: new EmptyState({ icon: 'check', title: 'All clear', message: 'Nothing here looks off' }),
			).elem,
		);
	}
}
