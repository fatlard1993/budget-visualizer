import { Component } from '@vanilla-bean/components';

import { escape, money } from '../format';

import { eventMarks } from './eventMarks';
import { hideTooltip, showTooltip } from './tooltip';

const HEIGHT = 240;
const PAD = { top: 16, right: 24, bottom: 28, left: 76 };

const toMonths = iso => {
	const [year, month] = iso.split('-').map(Number);

	return year * 12 + month - 1;
};

const steps = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000];

/** A series' value at a month, read between its points; past its last point it holds there */
export const valueAt = (points, month) => {
	if (month >= points.at(-1).at) return points.at(-1).value;

	const after = points.findIndex(point => point.at >= month);

	if (after <= 0) return points[0].value;

	const [from, to] = [points[after - 1], points[after]];

	return from.value + ((month - from.at) / (to.at - from.at)) * (to.value - from.value);
};

/**
 * @param {{ name: string, color: string, dashed?: boolean, points: { month: string, value: number }[] }[]} series
 * @param {number} width
 */
export const lineScales = (series, width) => {
	const all = series.flatMap(line => line.points);
	const start = Math.min(...all.map(point => point.at));
	const end = Math.max(...all.map(point => point.at), start + 11);
	const high = Math.max(0, ...all.map(point => point.value));
	const low = Math.min(0, ...all.map(point => point.value));
	const step = steps.find(size => (high - low) / size <= 5) ?? 10000000;
	const top = Math.ceil(high / step) * step || step;
	const bottom = Math.floor(low / step) * step;
	const plotWidth = width - PAD.left - PAD.right;

	return {
		start,
		end,
		x: month => PAD.left + ((month - start) / (end - start)) * plotWidth,
		y: value => PAD.top + ((top - value) / (top - bottom)) * (HEIGHT - PAD.top - PAD.bottom),
		monthAt: x => Math.round(start + ((x - PAD.left) / plotWidth) * (end - start)),
		ticks: Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => bottom + index * step),
	};
};

export const lineChartSvg = (series, width = 720, label = 'Balances over time', events = []) => {
	const { start, end, x, y, ticks } = lineScales(series, width);
	const span = end - start;
	// A short span labels its months (January by its year); a long one labels every year or few
	const labels = [];

	if (span <= 36) {
		const every = Math.ceil((span + 1) / Math.max(2, Math.floor((width - PAD.left - PAD.right) / 34)));

		for (let month = start; month <= end; month += every)
			labels.push({
				at: month,
				text:
					month % 12 === 0
						? String(month / 12)
						: new Date(Math.floor(month / 12), month % 12, 1).toLocaleString('en-US', { month: 'narrow' }),
			});
	} else {
		const yearGap = Math.max(1, Math.ceil(span / 12 / 6));

		for (let year = Math.ceil(start / 12); year * 12 <= end; year += yearGap)
			labels.push({ at: year * 12, text: String(year) });
	}

	const marks = eventMarks(events, event => x(toMonths(event.date.slice(0, 7))), {
				top: PAD.top,
				bottom: HEIGHT - PAD.bottom,
				left: PAD.left,
				right: width - PAD.right,
			});

	return `
		<svg viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="${escape(label)}">
			${ticks
				.map(
					tick => `
						<line class="${tick === 0 ? 'zero' : 'grid'}" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(tick)}" y2="${y(tick)}" />
						<text class="tick" x="${PAD.left - 8}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${money(tick)}</text>`,
				)
				.join('')}
			${labels.map(label => `<text class="tick" x="${x(label.at)}" y="${HEIGHT - 8}" text-anchor="middle">${label.text}</text>`).join('')}
			${series
				.map(
					line => `
						<polyline class="seriesLine${line.dashed ? ' dashed' : ''}" style="stroke: ${line.color}" points="${line.points.map(point => `${x(point.at)},${y(point.value)}`).join(' ')}" />
						${line.endMarker ? `<circle class="marker" style="fill: ${line.color}" cx="${x(line.points.at(-1).at)}" cy="${y(line.points.at(-1).value)}" r="5" />` : ''}`,
				)
				.join('')}
			<line class="crosshair" y1="${PAD.top}" y2="${HEIGHT - PAD.bottom}" />
			<rect class="hitArea" x="${PAD.left}" y="0" width="${width - PAD.left - PAD.right}" height="${HEIGHT}" />
			${marks.svg}
		</svg>${marks.legend}`;
};

/** Lines over months, redrawn at the width shown so its text stays the page's size, with a crosshair reading every line */
export default class LineChart extends Component {
	constructor({ series, label, events, ...options }) {
		super({ addClass: ['flowChart', 'lineChart'], ...options });

		this.events = events;

		this.series = series.map(line => ({
			...line,
			points: line.points.map(point => ({ ...point, at: toMonths(point.month) })),
		}));
		this.label = label;
		this.draw(720);

		new ResizeObserver(([entry]) => {
			const width = Math.round(entry.contentRect.width);

			if (width && width !== this.width) this.draw(width);
		}).observe(this.elem);
	}

	draw(width) {
		const { series } = this;

		this.width = width;
		this.elem.innerHTML = lineChartSvg(series, width, this.label, this.events);

		const { x, monthAt, start, end } = lineScales(series, width);
		const svg = this.elem.querySelector('svg');
		const crosshair = svg.querySelector('.crosshair');
		const hitArea = svg.querySelector('.hitArea');

		const track = event => {
			const point = svg.createSVGPoint();

			point.x = event.clientX;
			point.y = event.clientY;

			const month = Math.min(end, Math.max(start, monthAt(point.matrixTransform(svg.getScreenCTM().inverse()).x)));
			const heading = new Date(Math.floor(month / 12), month % 12, 1).toLocaleString('en-US', {
				month: 'short',
				year: 'numeric',
			});
			const rows = series
				.map(line => `<li><span>${escape(line.name)}</span><b>${money(valueAt(line.points, month))}</b></li>`)
				.join('');

			crosshair.setAttribute('x1', x(month));
			crosshair.setAttribute('x2', x(month));
			svg.classList.add('hovering');
			showTooltip(`<b>${heading}</b><ul>${rows}</ul>`, event);
		};

		hitArea.addEventListener('pointermove', track);
		hitArea.addEventListener('pointerdown', track);
		hitArea.addEventListener('pointerleave', () => {
			svg.classList.remove('hovering');
			hideTooltip();
		});
	}
}
