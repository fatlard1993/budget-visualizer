// Chart colors, validated together on the page's dark ground (#1a1a1a): identity follows the group, never its rank
// No red or green: those mean money lost and gained
export const groupColors = ['#3987e5', '#c98500', '#9085e9', '#d55181'];

// Money lost and money gained, the same red and green in every chart (validated as a pair, colorblind included)
export const moneyOut = '#e0483e';

export const moneyIn = '#1aa384';

export const leftOverColor = moneyIn;

export const incomeColor = leftOverColor;

export const lineColor = '#3987e5';

export const colorForGroup = index => groupColors[index % groupColors.length];

// Debt lines cross, so every pair must read apart: these three pass all-pairs; a fourth debt leans on its label
export const debtColors = ['#3987e5', '#c98500', '#d55181'];

export const paymentColors = { interest: moneyOut, principal: moneyIn, escrow: '#9085e9' };

// Account lines cross too: the first three pass all-pairs, past that the legend and tooltip carry identity
export const accountColors = ['#3987e5', '#c98500', '#9085e9', '#d55181', '#8f8f8f'];
