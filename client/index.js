import { Page, Router } from '@vanilla-bean/components';

import Accounts from './Accounts';
import Budget from './Budget';
import Categorize from './Categorize';
import Events from './Events';
import Farm from './Farm';
import Home from './Home';
import Homemade from './Homemade';
import LittleHouse from './LittleHouse';
import Months from './Months';
import Paycheck from './Paycheck';
import People from './People';
import Recurring from './Recurring';
import Plan from './Plan';
import Review from './Review';
import Slices from './Slices';
import Transactions from './Transactions';
import Year from './Year';

import { PATHS } from './routes';

import '@vanilla-bean/components/app/reloadOnBuild';
import './dialogClose';
import './eventStory';

const router = new Router({
	views: {
		[PATHS.months]: Months,
		[PATHS.year]: Year,
		[PATHS.slices]: Slices,
		[PATHS.events]: Events,
		[PATHS['plan-edit']]: Budget,
		[PATHS.transactions]: Transactions,
		[PATHS.categorize]: Categorize,
		[PATHS.review]: Review,
		[PATHS.recurring]: Recurring,
		[PATHS.people]: People,
		[PATHS.pay]: Paycheck,
		[PATHS.home]: Home,
		[PATHS.little]: LittleHouse,
		[PATHS.farm]: Farm,
		[PATHS.homemade]: Homemade,
		// Where Home's parts used to live, so an old link still lands
		'/power': Home,
		'/rental': LittleHouse,
		[PATHS.accounts]: Accounts,
		[PATHS.plan]: Plan,
	},
});

new Page({ appendTo: document.body, append: router });
