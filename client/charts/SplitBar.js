import { Component, List } from '@vanilla-bean/components';

import { escape, money, percent } from '../format';

import { hoverTooltip } from './tooltip';

/**
 * One bar that is a month's income, split into what each group takes and what is left over
 * @param {{ income: number, parts: { name: string, amount: number, color: string }[] }} options
 */
export const splitBarHtml = ({ income, parts }) => {
	const whole = Math.max(
		income,
		parts.reduce((total, part) => total + part.amount, 0),
	);
	const segments = parts
		.filter(part => part.amount > 0)
		.map(
			(part, index) => `
				<div class="segment" data-index="${index}" style="flex: ${part.amount}; background: ${part.color}">
					${part.amount / whole > 0.12 ? `<span>${percent(part.amount / whole)}</span>` : ''}
				</div>`,
		)
		.join('');

	return `<div class="bar">${segments}</div>`;
};

/** A legend entry: the color's swatch, then the words, so identity never rests on color alone */
export const legendItem = (color, html) => ({ innerHTML: `<i style="background: ${color}"></i>${html}` });

export default class SplitBar extends Component {
	constructor({ income, parts, ...options }) {
		super({ addClass: ['splitBar'], innerHTML: splitBarHtml({ income, parts }), ...options });

		new List({
			appendTo: this.elem,
			noStyle: true,
			addClass: ['legend'],
			items: parts.map(part =>
				legendItem(
					part.color,
					`${escape(part.name)} <b>${money(part.amount)}</b> <em>${percent(part.amount / income)}</em>`,
				),
			),
		});

		const shown = parts.filter(part => part.amount > 0);

		hoverTooltip(this.elem, event => {
			const part = shown[event.target.closest('.segment')?.dataset.index];

			return (
				part &&
				`<b>${escape(part.name)}</b><br>${money(part.amount)} a month · ${percent(part.amount / income)} of income`
			);
		});
	}
}
