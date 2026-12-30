import { Button, Component, Dialog, List, failureReason, styled } from '@vanilla-bean/components';

import { getTransactions, plan } from './api';
import { categoryCounts, editTransaction } from './editTransaction';
import { editEvent, impactWords } from './Events';
import { dateLabel, escape, money, monthLabel } from './format';
import { section, viewStyles } from './viewStyles';

// Picking an event's pin on any chart, or its name in the key under it, tells its story: when, what it cost, the
// charges it turned out to be, and its note

// The dialog lives on the page's body, outside any view, so it carries the views' look itself
const StoryBody = styled(
	Component,
	theme => `
		${viewStyles(theme)}

		.story li { cursor: pointer; border-radius: 4px; }

		.story li:hover { background: ${theme.colors.raised}; }

		.storyActions { display: flex; gap: 6px; margin-top: 8px; }
	`,
);

const listOf = response => (Array.isArray(response.body) ? response.body : Object.values(response.body ?? {}));

const open = async ids => {
	const [events, transactions] = await Promise.all([plan.events.list(), getTransactions()]);

	if (failureReason(events)) return;

	const wanted = listOf(events).filter(event => ids.includes(event.id));

	if (!wanted.length) return;

	const all = failureReason(transactions) ? [] : transactions.body;
	const categories = categoryCounts(all);
	// The dialog is made after its body, whose button closes it
	const shown = {};
	const body = new StoryBody({
		append: wanted.map(event => {
			const charged = new Set((event.done ?? '').split(',').filter(Boolean));
			const charges = all.filter(transaction => charged.has(transaction.splitOf ?? transaction.id));
			const total = -charges.reduce((sum, transaction) => sum + transaction.amount, 0);

			return section(
				event.name,
				[event.date.length > 7 ? dateLabel(event.date) : monthLabel(event.date), event.kind, impactWords(event)].filter(Boolean).join(' · '),
				event.note ? new Component({ tag: 'p', addClass: ['note'], textContent: event.note }) : null,
				charges.length
					? new Component({
							append: [
								new Component({ tag: 'p', addClass: ['note'], textContent: `What it came to: ${money(total)} in ${charges.length} ${charges.length === 1 ? 'charge' : 'charges'}. Pick one to relabel it` }),
								new List({
									noStyle: true,
									addClass: ['upcoming', 'story'],
									items: charges.map(transaction => ({
										pressable: true,
										onPointerPress: () => editTransaction(transaction, { categories }),
										innerHTML: `<span class="when">${dateLabel(transaction.date)}</span><span>${escape(transaction.payee)}<small>${escape([transaction.category, transaction.note].filter(Boolean).join(' · '))}</small></span><b>${money(-transaction.amount)}</b>`,
									})),
								}),
							],
						})
					: null,
				new Component({
					addClass: ['storyActions'],
					append: [
						new Button({
							textContent: 'Edit the event',
							size: 'small',
							onPointerPress: () => {
								shown.dialog?.close();
								editEvent({ event, onSaved: () => window.dispatchEvent(new CustomEvent('budget:labels')) });
							},
						}),
					],
				}),
			);
		}),
	});

	shown.dialog = new Dialog({ header: wanted.length > 1 ? `${wanted.length} events` : wanted[0].name, size: 'large', body });
};

document.addEventListener('click', event => {
	const target = event.target.closest?.('[data-events]');
	const ids = target?.dataset.events?.split(',').filter(Boolean);

	if (ids?.length) {
		event.stopPropagation();
		open(ids);
	}
}, true);
