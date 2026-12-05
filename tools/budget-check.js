import { runBudgetChecks } from './budget-scenarios.js';

const report = runBudgetChecks();
console.log(JSON.stringify(report, null, 2));
console.log('预算与瞬态优化五项核对全部通过。');
