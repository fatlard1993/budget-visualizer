/** Every page's path, by the key its nav link is marked with: the router and the nav both build from these */
export const PATHS = {
	months: '/',
	year: '/year',
	slices: '/slices',
	transactions: '/transactions',
	categorize: '/categorize',
	review: '/review',
	recurring: '/recurring',
	people: '/people',
	pay: '/pay',
	accounts: '/accounts',
	home: '/home',
	little: '/little-house',
	farm: '/farm',
	homemade: '/homemade',
	events: '/events',
	'plan-edit': '/budget',
	plan: '/plan',
};

/** A page's link, as the hash router reads it */
export const hrefOf = key => `#${PATHS[key]}`;
