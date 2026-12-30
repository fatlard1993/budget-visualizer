import { Button, Component, FormDialog, List, failureReason } from '@vanilla-bean/components';

import { monthRange } from '../shared/months';

import { plan } from './api';
import LeaseChart from './charts/LeaseChart';
import { escape, money, monthLabel, withoutHouse } from './format';
import { openLineDetail } from './LineDetail';
import { section } from './viewStyles';

const stat = (label, value) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`;

/** Year by year: months lived in and empty, rent owed and in, its power, and what the house netted */
const yearTable = rental => {
	const years = [...new Set(rental.timeline.map(month => month.month.slice(0, 4)))];
	const rows = years.map(year => {
		const months = rental.timeline.filter(month => month.month.startsWith(year));
		const sum = key => months.reduce((total, month) => total + (month[key] ?? 0), 0);
		const net = sum('received') - sum('power') - sum('shared') - sum('costs');

		return `<tr><th>${year}</th><td>${months.filter(month => month.tenants.length).length} of ${months.length}</td><td>${money(sum('owed'))}</td><td>${money(sum('received'))}</td><td>${months.some(month => month.power != null) ? money(sum('power')) : '<span title="No readings for its meter yet">—</span>'}</td><td>${money(sum('shared'))}</td><td>${money(sum('costs'))}</td><td class="${net < 0 ? 'short' : 'ahead'}">${money(net, { signed: true })}</td></tr>`;
	});

	return new Component({
		addClass: ['yearTable'],
		innerHTML: `<table><thead><tr><th>Year</th><th>Lived in</th><th>Rent owed</th><th>Rent in</th><th>Its power</th><th>Shared bills</th><th>Upkeep</th><th>Net</th></tr></thead><tbody>${rows.join('')}</tbody></table>`,
	});
};

/** The rent payments behind a number, over the months it covers */
const showRent = (title, payments, months, actions = []) => {
	const wanted = new Map(payments.map(payment => [payment.id, payment]));

	openLineDetail({
		title,
		sign: 1,
		months,
		actions,
		pick: all => all.filter(transaction => wanted.has(transaction.id)),
		// A shared bill counts only the house's share of it
		counted: transaction => (wanted.get(transaction.id)?.share == null ? transaction.amount : -wanted.get(transaction.id).share),
	});
};

/**
 * One month of the house: the rent that came in, the charges that were its own, and the shared bills it carried part
 * of, with what its power and its shares came to (they aren't whole transactions)
 */
const showMonth = (rental, month, payments) => {
	const inMonth = list => list.filter(transaction => transaction.date.startsWith(month.month));
	const shared = inMonth(rental.sharedCharges ?? []);
	const net = month.received - (month.power ?? 0) - month.shared - month.costs;
	const charges = month.received - month.shared - month.costs;
	const words = [
		`Rent in ${money(month.received)}${month.owed ? ` of ${money(month.owed)} owed` : ''}`,
		...shared.map(charge => `${withoutHouse(charge.line, rental.house)} ${money(charge.share)} of ${money(-charge.amount)}`),
		month.costs > 0 && `upkeep ${money(month.costs)}`,
		month.power == null
			? `it nets ${money(net, { signed: true })}`
			: `these come to ${money(charges, { signed: true })}; less its power, ${money(month.power)} from its meter, it nets ${money(net, { signed: true })}`,
	].filter(Boolean);

	showRent(
		`${monthLabel(month.month)}: ${month.tenants.length ? month.tenants.join(', ') : 'empty'}`,
		[...inMonth(payments), ...inMonth(rental.costs ?? []), ...shared],
		[month.month],
		[new Component({ tag: 'p', addClass: ['note'], textContent: words.join(' · ') })],
	);
};

const spanWords = stay =>
	`${monthLabel(stay.from.slice(0, 7))} to ${stay.to ? monthLabel(stay.to.slice(0, 7)) : 'now'} · ${stay.months} months`;

/** Add or change one stay: who, the names their payments come under, when, and the rent */
export const editStay = ({ stay, house, onSaved }) =>
	new FormDialog({
		header: stay ? stay.name : 'Add a tenant',
		inputs: [
			{ key: 'name', label: 'Name', placeholder: 'Kim & Jo' },
			{ key: 'people', label: 'Paid as (names, comma between)', placeholder: 'Kim Doe, Jo Doe' },
			{ key: 'from', label: 'Moved in (YYYY-MM)' },
			{ key: 'to', label: 'Moved out (YYYY-MM, empty while there)' },
			{ key: 'rent', label: 'Rent a month', type: 'number' },
			{ key: 'note', label: 'Note' },
		],
		data: stay
			? { ...stay, people: (stay.people ?? []).join(', '), rent: stay.rent ?? '' }
			: { name: '', people: '', from: '', to: '', rent: '', note: '' },
		onSave: async body => {
			const fields = {
				name: String(body.name ?? '').trim(),
				people: String(body.people ?? '')
					.split(',')
					.map(name => name.trim())
					.filter(Boolean),
				house,
				from: String(body.from ?? '').trim(),
				to: String(body.to ?? '').trim(),
				note: String(body.note ?? '').trim(),
				...(body.rent === '' || body.rent == null ? {} : { rent: Number(body.rent) }),
			};
			const saved = stay ? await plan.tenants.update(stay.id, fields) : await plan.tenants.create(fields);
			// A refused save shows on the dialog's failure line
			if (!failureReason(saved)) onSaved();

			return saved;
		},
	});

/**
 * The rental sections: rent in against the house's own power month by month, and who lived there
 * @param {{ elem: HTMLElement, reload: Function }} host
 */
export const rentalSections = (host, rental) => {
		const { lastYear } = rental;
		const net = lastYear.received - lastYear.power - (lastYear.shared ?? 0) - (lastYear.costs ?? 0);
		const noRent = rental.stays.filter(stay => !stay.rent);
		const thisMonth = new Date().toISOString().slice(0, 7);
		const lastYearMonths = rental.timeline.map(month => month.month).filter(month => month < thisMonth).slice(-12);
		const allPayments = rental.stays.flatMap(stay => stay.payments);

		host.elem.append(
			section(
				'Rent and what it costs',
				`${rental.powerMonths ? 'Rent in against its power' : 'Rent in'}, the last ${lastYear.months} months`,
				new Component({
					addClass: ['headline', 'rentTotals'],
					title: 'Pick to see the rent payments',
					pressable: true,
					onPointerPress: () =>
						showRent(`Rent in, ${rental.house}`, allPayments.filter(payment => lastYearMonths.includes(payment.date.slice(0, 7))), lastYearMonths),
					innerHTML: [
						stat('Rent in', money(lastYear.received)),
						lastYear.owed > 0 && stat('Rent owed', money(lastYear.owed)),
						rental.powerMonths > 0 && stat('Its power', money(lastYear.power)),
						lastYear.shared > 0 && stat('Shared bills', money(lastYear.shared)),
						lastYear.costs > 0 && stat('Upkeep', money(lastYear.costs)),
						stat('Nets', `${money(net, { signed: true })} <em>${money(net / Math.max(lastYear.months, 1), { signed: true })} a month</em>`),
					]
						.filter(Boolean)
						.join(''),
				}),
				new LeaseChart({
					timeline: rental.timeline,
					stays: rental.stays,
					onPick: month => showMonth(rental, month, allPayments),
				}),
				yearTable(rental),
				new Component({
					tag: 'p',
					addClass: ['note'],
					textContent:
						`${rental.powerMonths ? `Power is the house's meter at the bill's price per kWh, plus its share of the fixed charge${rental.sharedLoads?.length ? ` and ${rental.sharedLoads.map(load => `${load.share}% of the ${load.name.toLowerCase()}`).join(', ')} on the big house's meter` : ''}. ` : ''}${rental.sharedLines?.length ? `Shared bills are its part of ${rental.sharedLines.map(line => `${withoutHouse(line.name, rental.house)} (${line.share}%)`).join(', ')}; change a part on the line in Budget. ` : ''}Rent is what came from a tenant's names marked with a house (🏠) or the word rent, or unmarked and at least half the rent; money back for gas, groceries or a shared bill doesn't count. A check or cash deposit counts once it's relabeled on Transactions as money from that person. Upkeep is any charge whose note names the house (relabel one and name the house in its note). Empty months count from when you bought the place (its event on Events). Pick a month or the totals to see the payments.`,
				}),
			).elem,
		);

		const stays = rental.stays.slice().reverse();
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'stays'],
			items: stays.map(stay => ({
				pressable: true,
				onPointerPress: () =>
					stay.payments.length
						? showRent(`${stay.name}: rent`, stay.payments, monthRange(stay.from.slice(0, 7), (stay.to || new Date().toISOString()).slice(0, 7)), [
								new Button({ textContent: 'Edit the stay', size: 'small', onPointerPress: () => editStay({ stay, house: rental.house, onSaved: host.reload }) }),
							])
						: editStay({ stay, house: rental.house, onSaved: host.reload }),
				innerHTML: `<span class="when">${stay.rent ? `${money(stay.rent)}/mo` : 'rent?'}</span><span><b>${escape(stay.name)}</b><br><small>${spanWords(stay)}${stay.note ? ` · ${escape(stay.note)}` : ''}</small></span><b>${money(stay.received)}${stay.owed ? `<br><small class="${stay.short ? 'short' : ''}">${stay.short ? `${money(stay.short)} short of ${money(stay.owed)}` : 'all paid'}</small>` : ''}</b>`,
			})),
		});

		host.elem.append(
			section(
				'Who lived there',
				noRent.length
					? `Pick a stay to see its rent payments, or to fill in its rent and dates: ${noRent.map(stay => stay.name).join(', ')} ${noRent.length > 1 ? 'have' : 'has'} no rent yet`
					: 'Pick a stay to see its rent payments and change it',
				new Button({
					textContent: 'Add a tenant',
					addClass: ['chip'],
					onPointerPress: () => editStay({ house: rental.house, onSaved: host.reload }),
				}),
				list,
			).elem,
		);
};
