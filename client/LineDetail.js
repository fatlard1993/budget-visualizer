import { Button, Component, Dialog, EmptyState, List, Notify, failureReason, styled } from '@vanilla-bean/components';

import { monthsEnding } from '../shared/actuals';

import { getTransactions } from './api';
import { categoryCounts, editTransaction } from './editTransaction';
import ColumnChart from './charts/ColumnChart';
import { escape, money } from './format';
import { section, viewStyles } from './viewStyles';
import { accountColors, moneyIn, moneyOut } from './colors';
import { legendItem } from './charts/SplitBar';

const PAGE = 60;

const pad = number => String(number).padStart(2, '0');

const monthName = key => new Date(`${key}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' });

const shortDay = iso =>
	new Date(`${iso}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });

// The dialog lives on the page's body, outside any view, so it carries the views' look itself
const DetailBody = styled(
	Component,
	theme => `
		${viewStyles(theme)}

		.detailActions { display: flex; gap: 6px; margin-bottom: 12px; }
		.editable li { cursor: pointer; border-radius: 4px; }
		.editable li:hover { background: ${theme.colors.raised}; }
		.labeled { color: ${theme.colors.muted}; font-style: normal; font-size: 0.85em; }
		.pickable .columnHit { cursor: pointer; }
		.columnChart svg .columnHit { fill: transparent; }
		.columnChart svg .column.hover { filter: brightness(1.25); }
		.pickLegend li { cursor: pointer; border-radius: 4px; padding: 0 4px; }
		.pickLegend li:hover { background: ${theme.colors.raised}; }
	`,
);

/**
 * One line, income line or category looked at over two years: what it came to each month (pick a month to see only
 * it), its averages and biggest month, and every transaction behind it
 * @param {object} options
 * @param {string} options.title
 * @param {number} [options.planned] the plan's monthly amount, when it has one
 * @param {Function} options.pick (transactions) → the ones that are this line's
 * @param {1|-1} [options.sign] -1 for money out, so spending counts up
 * @param {object[]} [options.actions] buttons to offer above everything else
 * @param {string[]} [options.months] the months to show, for a span other than the last two years (a year in review)
 * @param {Function} [options.counted] (transaction) → the part of it that counts here (a share of a shared bill); all of it
 *   when left out
 */
export const openLineDetail = async ({ title, planned, pick, sign = -1, actions = [], months: span, counted = transaction => transaction.amount }) => {
	const response = await getTransactions();
	const refused = failureReason(response);

	if (refused) {
		new Notify({ intent: 'danger', content: `Could not read the transactions: ${refused}` });

		return;
	}

	const body = new DetailBody();
	let shownMonth;

	const build = all => {
		const mine = pick(all).sort((a, b) => b.date.localeCompare(a.date));
		const categories = categoryCounts(all);
		const today = new Date();
		const current = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
		const months = span ?? monthsEnding(current, 24);
		const totals = Object.fromEntries(months.map(month => [month, 0]));

		for (const transaction of mine)
			if (transaction.date.slice(0, 7) in totals) totals[transaction.date.slice(0, 7)] += sign * counted(transaction);

		// The month underway isn't whole yet; a span picked to look at is shown as it is
		const whole = span ? months : months.slice(0, -1);
		const average = list => list.reduce((sum, month) => sum + totals[month], 0) / list.length;
		const biggest = whole.reduce((best, month) => (totals[month] > totals[best] ? month : best), whole[0]);
		const listArea = new Component();
		// A line taking several categories shows each apart: the four biggest by name, the rest as Other
		const inSpan = mine.filter(transaction => transaction.date.slice(0, 7) in totals);
		const categoryTotals = new Map();

		for (const transaction of inSpan)
			categoryTotals.set(transaction.category || 'Uncategorized', (categoryTotals.get(transaction.category || 'Uncategorized') ?? 0) + sign * counted(transaction));

		const ranked = [...categoryTotals].sort((a, b) => b[1] - a[1]);
		const named = ranked.length > 5 ? ranked.slice(0, 4).map(([name]) => name) : ranked.map(([name]) => name);
		const groupOf = transaction => (named.includes(transaction.category || 'Uncategorized') ? transaction.category || 'Uncategorized' : 'Other');
		const groups = ranked.length > 1 ? [...named, ...(ranked.length > named.length ? ['Other'] : [])] : [];
		const colorOf = group => (group === 'Other' ? accountColors[4] : accountColors[named.indexOf(group) % 4]);
		const partsOf = month =>
			groups.map(group => ({
				value: inSpan.filter(transaction => transaction.date.startsWith(month) && groupOf(transaction) === group).reduce((sum, transaction) => sum + sign * counted(transaction), 0),
				color: colorOf(group),
			}));

		const showList = (month, group) => {
			const shown = mine.filter(transaction => (!month || transaction.date.startsWith(month)) && (!group || groupOf(transaction) === group));
			let count = PAGE;

			shownMonth = month;

			const draw = () => {
				const list = new List({
					noStyle: true,
					addClass: ['upcoming', 'editable'],
					items: shown.slice(0, count).map(transaction => ({
						title: 'Pick to relabel it',
						pressable: true,
						onPointerPress: () => editTransaction(transaction, { categories }),
						innerHTML: `<span class="when">${shortDay(transaction.date)}</span><span>${escape(transaction.payee)}${transaction.label ? ' <em class="labeled">✎</em>' : ''}<small>${escape(
							[transaction.note ?? transaction.venmo?.note ?? transaction.receipt?.items?.slice(0, 2).join(', '), transaction.category, transaction.account]
								.filter(Boolean)
								.join(' · '),
						)}</small></span><b>${money(counted(transaction), { signed: true })}${counted(transaction) === transaction.amount ? '' : `<small>of ${money(transaction.amount, { signed: true })}</small>`}</b>`,
					})),
				});

				listArea.empty();
				listArea.elem.append(
					section(
						[group, month ? monthName(month) : !group && 'Every transaction'].filter(Boolean).join(', '),
						`${shown.length.toLocaleString('en-US')} · ${money(shown.reduce((sum, transaction) => sum + sign * counted(transaction), 0))} · pick one to relabel it`,
						month || group
							? new Button({ textContent: group ? 'Show everything' : 'Show every month', size: 'small', onPointerPress: () => showList() })
							: null,
						list,
						shown.length > count
							? new Button({
									textContent: `Show ${Math.min(PAGE, shown.length - count)} more`,
									onPointerPress: () => {
										count += PAGE;
										draw();
									},
								})
							: null,
					).elem,
				);
			};

			draw();
		};

		body.empty();

		if (actions.length) body.elem.append(new Component({ addClass: ['detailActions'], append: actions }).elem);

		if (!mine.length) {
			body.elem.append(
				new EmptyState({ icon: 'receipt', title: 'Nothing found', message: 'No transactions match this line yet' })
					.elem,
			);

			return;
		}

		body.elem.append(
			section(
				span ? `${monthName(months[0])} to ${monthName(months.at(-1))}` : 'The last two years',
				'Pick a month to see only it',
				new Component({
					addClass: ['headline'],
					style: { marginBottom: '12px' },
					innerHTML: [
						planned !== undefined && ['Planned', money(planned)],
						...(span
							? [
									['In all', money(whole.reduce((sum, month) => sum + totals[month], 0))],
									['A month', `${money(average(whole))}/mo`],
								]
							: [
									['Last 12 months', `${money(average(whole.slice(-12)))}/mo`],
									['Last 24 months', `${money(average(whole))}/mo`],
								]),
						['Biggest month', `${money(totals[biggest])} · ${monthName(biggest)}`],
					]
						.filter(Boolean)
						.map(([label, value]) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`)
						.join(''),
				}),
				new ColumnChart({
					color: sign < 0 ? moneyOut : moneyIn,
					reference: planned ? { value: planned, label: `plan ${money(planned)}` } : null,
					bars: months.map(month => ({
						month,
						key: month,
						label: monthName(month),
						short: month.endsWith('-01')
							? month.slice(0, 4)
							: new Date(`${month}-01T00:00`).toLocaleString('en-US', { month: 'narrow' }),
						value: totals[month],
						...(groups.length && { parts: partsOf(month) }),
						detail: `<b>${monthName(month)}</b><br>${money(totals[month])}${groups.length ? partsOf(month).map((part, index) => (Math.abs(part.value) >= 1 ? `<br>${escape(groups[index])}: ${money(part.value)}` : '')).join('') : ''}${planned !== undefined ? ` · planned ${money(planned)}` : ''}${month === current ? '<br>so far this month' : ''}`,
					})),
					onPick: bar => showList(bar.key),
				}),
				groups.length
					? new List({
							noStyle: true,
							addClass: ['legend', 'pickLegend'],
							items: groups.map(group => {
								const total = group === 'Other' ? ranked.filter(([name]) => !named.includes(name)).reduce((sum, [, amount]) => sum + amount, 0) : categoryTotals.get(group);

								return {
									...legendItem(colorOf(group), `${escape(group)} <b>${money(total)}</b> <em>${money(total / whole.length)}/mo</em>`),
									title: `Show only ${group}`,
									pressable: true,
									onPointerPress: () => showList(undefined, group),
								};
							}),
						})
					: null,
			).elem,
			listArea.elem,
		);
		showList(shownMonth);
	};

	build(response.body);

	// A relabel moves transactions in and out of what's shown here: read them again while the dialog is open
	const refresh = async () => {
		if (!body.elem.isConnected) {
			window.removeEventListener('budget:labels', refresh);

			return;
		}

		const fresh = await getTransactions();

		if (!failureReason(fresh)) build(fresh.body);
	};

	window.addEventListener('budget:labels', refresh);

	new Dialog({ header: title, size: 'large', body });
};
