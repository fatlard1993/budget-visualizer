// Whether a deal is worth taking now: what it saves against what the plan set aside for it, what borrowing for it
// costs, the cushion left, and what it does to the debt-free date

/**
 * @param {object} options
 * @param {number} options.price what it costs, all in (pickup, repairs, title)
 * @param {number} [options.planned] what the plan budgets for the purchase it replaces, 0 when it's new spending
 * @param {number} options.cash what's in the bank to spend now
 * @param {number} options.cushion what should stay in the bank for emergencies
 * @param {number} options.interestChange how much more interest the whole plan pays with it (less when negative)
 * @param {number} [options.monthsLater] how much later the debts are done with it (negative is sooner)
 * @param {number} [options.sale] what selling the thing it replaces brings back, later
 */
export const judgeDeal = ({ price, planned = 0, cash, cushion, interestChange, monthsLater = 0, sale = 0 }) => {
	const saving = planned || sale ? planned + sale - price : 0;
	const fromCash = Math.max(0, Math.min(price, cash - cushion));
	const onCard = price - fromCash;
	const net = saving - Math.max(0, interestChange);
	let verdict;

	if (!planned && !sale) verdict = 'wait';
	else if (net > 0 && onCard === 0) verdict = 'buy';
	else if (net > 0) verdict = 'buy, borrowing a little';
	else verdict = 'pass';

	return { saving, fromCash, onCard, net, cushionLeft: cash - fromCash, monthsLater, verdict };
};
