import { moneyOut } from '../colors';

const OVER = moneyOut;
const UNDER = '#3987e5';

/**
 * A row's months as tiny columns, with its plan as a dashed line across them when it has one; a month over the plan
 * shows in the warmer color
 * @param {number[]} values
 * @param {number} [planned]
 */
export const miniColumns = (values, planned = 0) => {
	const high = Math.max(...values, planned, 1);
	const slot = 100 / values.length;
	const columns = values
		.map((value, index) => {
			const height = (value / high) * 28;

			return `<rect data-index="${index}" x="${index * slot + slot * 0.1}" y="${30 - height}" width="${slot * 0.8}" height="${Math.max(height, value ? 0.8 : 0)}" fill="${planned && value > planned ? OVER : UNDER}" />`;
		})
		.join('');
	const plan = planned
		? `<line x1="0" x2="100" y1="${30 - (planned / high) * 28}" y2="${30 - (planned / high) * 28}" class="plan" />`
		: '';

	return `<svg class="miniColumns" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${columns}${plan}</svg>`;
};
