const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

const withCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** $3,405; with `signed`, +$3,405 and −$3,019; with `cents`, an amount under $100 keeps its cents ($0.90) */
export const money = (amount, { signed, cents } = {}) => {
	const exact = cents && Math.abs(amount) < 100;
	const text = exact ? withCents.format(Math.abs(amount)) : dollars.format(Math.abs(Math.round(amount)));

	if (exact) {
		if (amount < 0) return `−${text}`;

		return signed && amount > 0 ? `+${text}` : text;
	}

	if (Math.round(amount) < 0) return `−${text}`;

	return signed && Math.round(amount) > 0 ? `+${text}` : text;
};

export const percent = share => `${Math.round(share * 100)}%`;

export const ordinal = day => {
	const tens = day % 100;
	const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th');

	return `${day}${suffix}`;
};

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** An ISO day (2026-11-11) as Nov 11, read in local time */
export const dateLabel = iso => shortDate.format(new Date(`${iso}T00:00`));

export const daysAwayLabel = days => {
	if (days === 0) return 'today';

	return days === 1 ? 'tomorrow' : `in ${days} days`;
};

export const escape = text =>
	String(text).replace(
		/[&<>"']/g,
		char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
	);

const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });

/** A month (2049-03) as Mar 2049 */
export const monthLabel = iso => monthYear.format(new Date(`${iso}-01T00:00`));

/** A count of months as 22 yrs 4 mo */
export const spanLabel = months => {
	const years = Math.floor(months / 12);
	const rest = months % 12;

	return [years && `${years} yr${years === 1 ? '' : 's'}`, rest && `${rest} mo`].filter(Boolean).join(' ') || '0 mo';
};

/**
 * A name as it reads on its house's own page, the house going without saying: "New stove for the little house" is
 * "New stove", "Redo the little house porch" is "Redo the porch", "Sweep the little house" is "Sweep it"
 */
export const withoutHouse = (name, house) => {
	const words = house.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const result = String(name)
		.replace(new RegExp(`,\\s*(the\\s+)?${words}\\b`, 'i'), '')
		.replace(new RegExp(`\\s+(for|in|on|at|of|to) the ${words}\\b`, 'i'), '')
		.replace(new RegExp(`\\bthe ${words}'s\\s+`, 'i'), 'its ')
		.replace(new RegExp(`\\bthe ${words}\\s+(?=\\w)`, 'i'), 'the ')
		.replace(new RegExp(`\\bthe ${words}\\b`, 'i'), 'it')
		.trim();

	return result ? result[0].toUpperCase() + result.slice(1) : name;
};
