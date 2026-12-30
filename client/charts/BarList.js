import { Component } from '@vanilla-bean/components';

import { escape, money } from '../format';

import { hoverTooltip } from './tooltip';

/** One bar's row: its name, its bar against the longest, and its amount */
const rowHtml = (row, longest) => `
	<span class="name">${escape(row.name)}</span>
	<span class="track"><span class="fill" style="width: max(3px, ${(row.amount / longest) * 100}%); background: ${row.color}"></span></span>
	<span class="value">${money(row.amount)}</span>`;

/**
 * Labeled bars, longest first, each worth its amount against the longest; a bar too short to see still shows a sliver.
 * Given `onPick`, each bar is pressed (by pointer or keyboard) to narrow to it
 * @param {{ rows: { name: string, amount: number, color: string, detail?: string }[] }} options
 */
export default class BarList extends Component {
	constructor({ rows, keepOrder, onPick, ...options }) {
		const sorted = keepOrder ? rows : [...rows].sort((a, b) => b.amount - a.amount);
		const longest = Math.max(...sorted.map(row => row.amount), 1);

		super({
			addClass: ['barList', ...(onPick ? ['pickable'] : [])],
			append: sorted.map(
				(row, index) =>
					new Component({
						addClass: ['row'],
						'data-index': index,
						innerHTML: rowHtml(row, longest),
						// A row marked `fixed` (a fold of the rest) has nothing single to narrow to
						...(onPick && !row.fixed ? { pressable: true, onPointerPress: () => onPick(row) } : {}),
					}),
			),
			...options,
		});

		hoverTooltip(this.elem, event => {
			const row = sorted[event.target.closest('.row')?.dataset.index];

			return row?.detail;
		});
	}
}
