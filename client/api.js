import { GET, crudResource } from '@vanilla-bean/components';

/** The budget, summarized by the server on every request; every write to the plan refreshes it */
export const getBudget = options => GET('/api/budget', { apiId: 'budget', ...options });

/** Every imported transaction, newest first */
export const getTransactions = () => GET('/api/transactions');

const collection = path => {
	const resource = crudResource(path, { invalidates: ['budget'] });

	return {
		list: options => resource.list(options),
		create: body => resource.create({ body, invalidates: ['budget'] }),
		update: (id, body) => resource.update(id, { body, invalidates: ['budget'] }),
		delete: id => resource.delete(id, { invalidates: ['budget'] }),
	};
};

/** The plan's collections, each written through its REST routes */
export const plan = Object.fromEntries(
	['income', 'lines', 'accounts', 'debts', 'rules', 'reviewed', 'people', 'labels', 'power', 'tenants', 'slices', 'events', 'categories', 'places', 'receiptItems', 'loads', 'animals', 'budgetVersions', 'needs', 'products', 'recipes', 'regimens', 'pantry', 'tools'].map(name => [
		name,
		collection(`/api/${name}`),
	]),
);
