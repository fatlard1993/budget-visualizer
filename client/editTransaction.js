import { FormDialog, Input, Notify, Select, failureReason } from '@vanilla-bean/components';

import { parseSplit, splitText } from '../shared/categories';

import { getBudget, plan } from './api';
import { money } from './format';

const KINDS = [
	{ label: 'As the bank has it (a category makes it a purchase)', value: '' },
	{ label: 'A purchase (bought something)', value: 'purchase' },
	{ label: 'Money to or from a person', value: 'person' },
];

/** Every category in use, most used first, with how many transactions carry it */
export const categoryCounts = transactions => {
	const counts = new Map();

	for (const transaction of transactions)
		if (transaction.category) counts.set(transaction.category, (counts.get(transaction.category) ?? 0) + 1);

	return [...counts]
		.map(([name, count]) => ({ name, count }))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/** A text box offering the categories as you type, each with how many transactions use it */
const categoryInput = categories =>
	class CategoryInput extends Input {
		constructor(options) {
			super({ ...options, suggestions: categories.map(category => category.name ?? category) });

			this._suggestions?.querySelectorAll('option').forEach((option, index) => {
				const count = categories[index]?.count;

				if (count) option.label = `${count} ${count === 1 ? 'use' : 'uses'}`;
			});
		}
	};

/** Tell every page its transactions changed, so the next look at them is fresh */
export const labelsChanged = () => window.dispatchEvent(new CustomEvent('budget:labels'));

/** Run `refresh` whenever a label changes, for as long as `view` is on the page */
export const onLabelsChanged = (view, refresh) => {
	const listener = () => {
		if (view.elem.isConnected) refresh();
		else window.removeEventListener('budget:labels', listener);
	};

	window.addEventListener('budget:labels', listener);
};

/**
 * Your own word on one transaction: a name, a note, a category, the budget line it counts toward, and what kind of
 * thing it was. Saved apart from the bank's lines, so an import never undoes it; clearing every field undoes it
 * @param {object} shown the transaction as listed (a split's part stands for its charge)
 * @param {{ onSaved?: Function, categories?: { name: string, count: number }[] }} [options] from categoryCounts
 */
export const editTransaction = async (shown, { onSaved, categories = [] } = {}) => {
	// A part of a split charge stands for the whole charge: its label is the charge's
	const transaction = shown.splitOf ? { ...shown, id: shown.splitOf, amount: shown.amount / (shown.share || 1) } : shown;
	const budget = await getBudget();
	const budgetUnread = failureReason(budget);

	// Without the budget lines, the label's line couldn't be shown, and a save would clear it
	if (budgetUnread) {
		new Notify({ intent: 'danger', content: `Could not read the budget: ${budgetUnread}` });

		return;
	}

	const { lines } = budget.body.plan;
	const labels = await plan.labels.list();
	const unread = failureReason(labels);

	// Without the labels, a save would add a second label beside the one already there
	if (unread) {
		new Notify({ intent: 'danger', content: `Could not read your labels: ${unread}` });

		return;
	}

	const existing = (Array.isArray(labels.body) ? labels.body : Object.values(labels.body ?? {})).find(
		label => label.transaction === transaction.id,
	);
	const bank = transaction.bank ?? { payee: transaction.payee, category: transaction.category };

	new FormDialog({
		header: `${money(transaction.amount, { signed: true, cents: true })} on ${transaction.date}`,
		inputs: [
			{ key: 'payee', label: 'Name', placeholder: bank.payee },
			{ key: 'note', label: 'Note', placeholder: transaction.venmo?.note || 'What it was for' },
			{ key: 'kind', label: 'What it was', InputComponent: Select, options: KINDS },
			{
				key: 'once',
				label: 'How often',
				InputComponent: Select,
				options: [
					{ label: 'Part of everyday spending', value: '' },
					{ label: 'A one-time project (left out of what a month costs)', value: 'yes' },
				],
			},
			{
				key: 'category',
				label: 'Category (type to search; most used first)',
				placeholder: bank.category || 'Uncategorized',
				InputComponent: categoryInput(categories),
			},
			{
				key: 'line',
				label: 'Budget line',
				InputComponent: Select,
				options: [
					{ label: 'Whichever line matches it', value: '' },
					...lines.map(line => ({ label: line.name, value: line.id })),
				],
			},
			{
				key: 'split',
				label: 'Or split it across categories (Groceries 70, Home 30)',
				placeholder: 'One category for all of it',
				validate: value => {
					const split = String(value ?? '').trim();

					return !split || parseSplit(split).length
						? null
						: 'Write a split as two or more categories with shares: Groceries 70, Home 30';
				},
			},
		],
		data: {
			payee: existing?.payee ?? '',
			note: existing?.note ?? '',
			kind: existing?.kind ?? '',
			once: existing?.once ?? '',
			category: existing?.category ?? '',
			line: existing?.line ?? '',
			split: existing?.split ?? '',
		},
		onSave: async body => {
			const fields = Object.fromEntries(
				['payee', 'note', 'kind', 'once', 'category', 'line', 'split'].map(key => [key, String(body[key] ?? '').trim()]),
			);

			if (fields.split) fields.split = splitText(parseSplit(fields.split));

			const empty = Object.values(fields).every(value => !value);
			let saved;

			if (empty && existing) saved = await plan.labels.delete(existing.id);
			else if (existing) saved = await plan.labels.update(existing.id, fields);
			else if (!empty) saved = await plan.labels.create({ transaction: transaction.id, ...fields });

			// A refused save shows on the dialog's failure line
			if (saved && failureReason(saved)) return saved;

			labelsChanged();
			onSaved?.();

			return saved;
		},
	});
};
