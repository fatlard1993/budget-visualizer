import {
	Button,
	Component,
	Dialog,
	EmptyState,
	FormDialog,
	List,
	Select,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { isTransfer } from '../shared/ledger';

import { getTransactions, plan } from './api';
import { labelsChanged } from './editTransaction';
import { dateLabel, escape, money, monthLabel } from './format';
import { pageShell, section, viewStyles } from './viewStyles';

export const EVENT_KINDS = ['Child', 'Pet', 'Move', 'Job', 'Health', 'Vehicle', 'Home', 'Farm', 'Family', 'Other'];

// The dialog lives on the page's body, outside any view, so it carries the views' look itself
const DialogBody = styled(
	Component,
	theme => `
		${viewStyles(theme)}

		.events li { cursor: pointer; border-radius: 4px; }

		.events li:hover { background: ${theme.colors.raised}; }
	`,
);

const listOf = response => (Array.isArray(response.body) ? response.body : Object.values(response.body ?? {}));

const thisMonth = () => new Date().toISOString().slice(0, 7);

const shiftMonth = (month, by) => {
	const [year, number] = month.split('-').map(Number);
	const date = new Date(year, number - 1 + by, 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** A one-time cost whose month has come and that isn't tied to its charge yet */
const awaitsCharge = event => Number(event.cost) > 0 && !event.done && !(Number(event.every) > 0) && event.date.slice(0, 7) <= thisMonth();

/** Beside an event: tied to its charge, or waiting for it */
const chargeState = event => {
	if (event.done) {
		const count = event.done.split(',').length;

		return `<small class="done">✓ ${count === 1 ? 'charge found' : `${count} charges found`}</small>`;
	}

	return awaitsCharge(event) ? '<small class="due">pick its charge</small>' : '';
};

/**
 * The charges an event might have turned out to be: money out from a month before its date to two after, within half
 * its cost either way, the closest in amount first
 */
const candidatesFor = (event, transactions) => {
	const month = event.date.slice(0, 7);
	const cost = Number(event.cost);

	return transactions
		.filter(
			transaction =>
				transaction.amount < 0 &&
				!isTransfer(transaction) &&
				transaction.date.slice(0, 7) >= shiftMonth(month, -1) &&
				transaction.date.slice(0, 7) <= shiftMonth(month, 2) &&
				Math.abs(-transaction.amount - cost) <= cost * 0.5,
		)
		.sort((a, b) => Math.abs(-a.amount - cost) - Math.abs(-b.amount - cost))
		.slice(0, 12);
};

const everyWords = every => {
	const months = Number(every);

	if (!(months > 0)) return 'once';

	if (months === 12) return 'every year';

	return months % 12 ? `every ${months} months` : `every ${months / 12} years`;
};

/** What an event costs, in a few words */
export const impactWords = event => {
	const cost = Number(event.cost) || 0;
	const monthly = Number(event.monthly) || 0;
	const span = Number(event.months) ? `for ${event.months} months` : 'from then on';

	return [
		event.from &&
			`${Number(event.limit) ? `${money(Number(event.limit))} toward` : 'pays off'} ${event.from.split(',').map(name => name.trim()).join(' then ')} at ${event.rate}% over ${event.term} years`,
		event.loan && !event.from && `${event.loan} at ${event.rate}% over ${event.term} years`,
		cost && event.rolled === 'yes' && `${money(cost)} rolled into the loan`,
		cost &&
			event.rolled !== 'yes' &&
			(cost > 0
				? `${money(cost)} ${everyWords(event.every)}`
				: `${money(-cost)} comes in ${Number(event.every) > 0 ? everyWords(event.every) : 'once'}`),
		monthly && (monthly > 0 ? `+${money(monthly)} a month ${span}` : `${money(-monthly)} a month less ${span}`),
	]
		.filter(Boolean)
		.join(' · ');
};

/** Add or change one event */
export const editEvent = ({ event, onSaved }) =>
	new FormDialog({
		header: event ? event.name : 'Add an event',
		inputs: [
			{
				key: 'name',
				label: 'What',
				placeholder: 'A new puppy',
				validate: value => (String(value ?? '').trim() ? null : 'Give it a name'),
			},
			{
				key: 'date',
				label: 'When (YYYY-MM, or a day)',
				placeholder: thisMonth(),
				validate: value => (/^\d{4}-\d{2}/.test(String(value ?? '').trim()) ? null : 'Give it a month, as YYYY-MM'),
			},
			{
				key: 'kind',
				label: 'Kind',
				InputComponent: Select,
				options: EVENT_KINDS.map(kind => ({ label: kind, value: kind })),
			},
			{
				key: 'likely',
				label: 'How sure',
				InputComponent: Select,
				options: [
					{ label: 'Expected (happened, or will)', value: 'expected' },
					{ label: 'Maybe', value: 'maybe' },
				],
			},
			{ key: 'cost', label: 'One-time cost ($, negative if money comes in)', type: 'number' },
			{ key: 'every', label: 'Comes back every so many months (12 a year; empty: once)', type: 'number' },
			{ key: 'monthly', label: 'Monthly change ($, negative if it saves or earns)', type: 'number' },
			{ key: 'months', label: 'For how many months (empty: from then on)', type: 'number' },
			{ key: 'note', label: 'Note' },
		],
		data: event
			? { ...event, cost: event.cost ?? '', every: event.every ?? '', monthly: event.monthly ?? '', months: event.months ?? '' }
			: { name: '', date: thisMonth(), kind: 'Other', likely: 'expected', cost: '', every: '', monthly: '', months: '', note: '' },
		onSave: async body => {
			const number = value => (value === '' || value == null ? undefined : Number(value));
			const fields = {
				name: String(body.name ?? '').trim(),
				date: String(body.date ?? '').trim(),
				kind: body.kind,
				likely: body.likely,
				cost: number(body.cost),
				every: number(body.every),
				monthly: number(body.monthly),
				months: number(body.months),
				note: String(body.note ?? '').trim(),
			};

			const saved = event ? await plan.events.update(event.id, fields) : await plan.events.create(fields);
			// A refused save shows on the dialog's failure line
			if (!failureReason(saved)) onSaved();

			return saved;
		},
	});

/** Life's events, ahead and behind: what they cost, and how sure the ones to come are */
export default class Events extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.events li { cursor: pointer; grid-template-columns: 7.5em minmax(0, 1fr) auto; }

		.events .maybe { color: ${theme.colors.muted}; font-style: italic; }

		.events .done { color: ${theme.colors.muted}; font-weight: normal; }

		.events .due { color: ${theme.colors.warning}; font-weight: normal; }
	`,
) {
	build() {
		this.body = pageShell(this, 'events');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.load();
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const response = await plan.events.list();
		const refused = failureReason(response);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the events',
				message: refused,
				action: { textContent: 'Try again', onPointerPress: () => this.load() },
			});

			return;
		}

		const events = listOf(response).sort((a, b) => b.date.localeCompare(a.date));
		const now = thisMonth();
		const ahead = events.filter(event => event.date.slice(0, 7) > now).reverse();
		const behind = events.filter(event => event.date.slice(0, 7) <= now);
		const add = new Button({ textContent: 'Add an event', onPointerPress: () => editEvent({ onSaved: () => this.load() }) });

		this.content.elem.append(
			section(
				'Ahead',
				ahead.length
					? 'Plan ahead counts the expected ones in your way out (tick the maybes there to see what they would do)'
					: 'Nothing yet: a baby, a pet, a car, a move, a raise. Plan ahead counts what you add here',
				add,
				ahead.length ? this.list(ahead) : null,
			).elem,
			section(
				'Behind',
				'What happened, for the story behind the numbers: each is a quick pick in Slices, the year before against the year after',
				behind.length ? this.list(behind) : null,
			).elem,
		);
	}

	list(events) {
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'events'],
			items: events.map(event => ({
				pressable: true,
				onPointerPress: () => this.open(event),
				innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span><b>${escape(event.name)}</b>${event.likely === 'maybe' ? ' <span class="maybe">maybe</span>' : ''}<small>${escape([event.kind, impactWords(event), event.note].filter(Boolean).join(' · '))}</small></span><b>${chargeState(event)}</b>`,
			})),
		});

		return list;
	}

	open(event) {
		if (awaitsCharge(event)) this.findCharge(event);
		else editEvent({ event, onSaved: () => this.load() });
	}

	/** Tie an event that happened to the charge it was: the charge becomes a one-time project, the event is done */
	async findCharge(event) {
		const response = await getTransactions();
		const candidates = failureReason(response) ? [] : candidatesFor(event, response.body);
		const dialog = new Dialog({
			header: `Which charge was ${event.name}?`,
			size: 'large',
			body: new DialogBody({
				append: [
					new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `It was planned at ${money(Number(event.cost))} for ${monthLabel(event.date.slice(0, 7))}. Picking its charge marks it a one-time project, so it stays out of what a normal month costs, and the plan is done with the event.`,
					}),
					candidates.length
						? new List({
								noStyle: true,
								addClass: ['upcoming', 'events'],
								items: candidates.map(transaction => ({
									pressable: true,
									onPointerPress: () => this.link(event, transaction, dialog),
									innerHTML: `<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape([transaction.category, transaction.account, transaction.note].filter(Boolean).join(' · '))}</small></span><b>${money(-transaction.amount)}</b>`,
								})),
							})
						: new EmptyState({ icon: 'magnifying-glass', title: 'No charge near that amount', message: 'Nothing within half the planned cost around that month' }),
					new Button({
						textContent: 'Edit the event instead',
						size: 'small',
						onPointerPress: () => {
							dialog.close();
							editEvent({ event, onSaved: () => this.load() });
						},
					}),
				],
			}),
		});
	}

	async link(event, transaction, dialog) {
		const id = transaction.splitOf ?? transaction.id;
		const labels = listOf(await plan.labels.list());
		const existing = labels.find(label => label.transaction === id);
		const fields = { once: 'yes', ...(!existing?.note && { note: event.name }) };
		const saved = existing ? await plan.labels.update(existing.id, fields) : await plan.labels.create({ transaction: id, ...fields });
		const done = failureReason(saved)
			? saved
			: await plan.events.update(event.id, { done: [...(event.done ? event.done.split(',') : []), id].join(',') });

		if (failureReason(done)) return;

		dialog.close();
		labelsChanged();
		this.load();
	}
}
