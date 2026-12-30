import { escape } from '../format';

const KIND_WORDS = { Farm: 'Farm plans', Pet: 'Animals', Home: 'House', Vehicle: 'Cars', Child: 'The kids', Family: 'Family', Job: 'Work' };

/** What a pin of several events is called: their kind when they share one, led by the biggest, else the biggest */
const headline = events => {
	if (events.length === 1) return events[0].name;

	// A loan changing outweighs any purchase: it's the money the plan turns on
	const weight = event =>
		(event.loan || event.from ? 100000 : 0) + (Number(event.limit) || 0) + Math.abs(Number(event.cost) || 0) + Math.abs(Number(event.monthly) || 0) * 12;
	const biggest = [...events].sort((a, b) => weight(b) - weight(a))[0];
	const kinds = new Set(events.map(event => event.kind));
	const kind = kinds.size === 1 ? KIND_WORDS[[...kinds][0]] : null;

	return `${kind ? `${kind}: ` : ''}${biggest.name} and ${events.length - 1} more`;
};

/**
 * Life's events on a chart, kept off the data: a small numbered pin on the baseline at each (events close together
 * share one, headlined in the key), its line up through the chart only while the pointer is on it, and a key of the
 * pins under the chart.
 * Each pin and key entry carries its events' ids, which eventStory opens when picked
 * @param {{ name: string, date: string }[]} events
 * @param {Function} xOf (event) the x it sits at, or null when it's off this chart
 * @param {{ top: number, bottom: number, left: number, right: number, pins?: 'bottom' | 'top' }} box pins on the
 *   baseline, or along the top where the bottom is full (a timeline's lanes)
 * @returns {{ svg: string, legend: string }}
 */
export const eventMarks = (events = [], xOf, { top, bottom, left, right, pins: place = 'bottom' }) => {
	const shown = events
		.map(event => ({ ...event, x: xOf(event) }))
		.filter(event => event.x != null && event.x >= left && event.x <= right)
		.sort((a, b) => a.x - b.x || a.date.localeCompare(b.date));

	if (!shown.length) return { svg: '', legend: '' };

	// Events nearer than a pin and a bit share one pin and one line in the key
	const pins = [];

	for (const event of shown) {
		const last = pins.at(-1);

		if (last && event.x - last.x < 22) last.events.push(event);
		else pins.push({ x: event.x, events: [event] });
	}

	const y = place === 'top' ? top + 7 : bottom - 9;
	const [lineFrom, lineTo] = place === 'top' ? [y + 7, bottom] : [top, y - 7];
	const svg = pins
		.map((pin, index) => {
			const label = String(index + 1);
			const wide = label.length > 1 ? 9 : 7;

			return `
				<g class="eventMark" data-events="${pin.events.map(event => escape(event.id ?? '')).join(',')}">
					<title>${pin.events.map(event => `${escape(event.name)} · ${escape(event.date)}`).join('\n')}</title>
					<line class="eventLine" x1="${pin.x}" x2="${pin.x}" y1="${lineFrom}" y2="${lineTo}" />
					<rect class="eventPin" x="${pin.x - wide}" y="${y - 7}" width="${wide * 2}" height="14" rx="7" />
					<text class="eventNumber" x="${pin.x}" y="${y}" text-anchor="middle" dominant-baseline="central">${label}</text>
				</g>`;
		})
		.join('');
	const legend = `<p class="eventLegend">${pins
		.map(
			(pin, index) =>
				`<span class="eventKey" data-events="${pin.events.map(event => escape(event.id ?? '')).join(',')}"><b>${index + 1}</b> ${escape(headline(pin.events))}</span>`,
		)
		.join('')}</p>`;

	return { svg, legend };
};
