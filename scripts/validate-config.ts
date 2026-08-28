/**
 * `npm run validate:config`
 *
 * Reads the catering config, prints the field-by-field report, and exits
 * non-zero if there are structural errors. Safe to run any time — it reads the
 * file and prints; it does not start a server or contact anything.
 */

import 'dotenv/config';
import { formatStartupReport, loadConfig } from '../server/lib/configLoader';
import { hasApprovedPricing, approvedPackages, cateringMenuItems } from '../shared/config-resolve';

const path = process.argv[2] ?? process.env.CATERING_CONFIG_PATH ?? 'config/catering.config.json';

let loaded;
try {
  loaded = loadConfig(path);
} catch (err) {
  console.error(`\n✗ ${(err as Error).message}\n`);
  process.exit(2);
}

console.log('');
console.log(formatStartupReport(loaded));

const { config, report } = loaded;

console.log('');
console.log('  What the bot can currently do:');
console.log(
  `    · price estimates : ${hasApprovedPricing(config) ? 'YES' : 'NO — the estimate step will be skipped entirely'}`,
);
console.log(`    · packages shown  : ${approvedPackages(config).length}`);
console.log(`    · menu items shown: ${cateringMenuItems(config).length}`);
console.log(`    · escalation phone: ${config.restaurant.phone ?? 'MISSING'}`);
console.log('');

if (report.errors.length > 0) {
  console.error(`✗ ${report.errors.length} error(s). Fix these before starting the server.\n`);
  process.exit(1);
}

if (!report.approved) {
  console.log(
    '⚠ approval.status is still "pending". The server will refuse to start in production\n' +
      '  until a manager reviews the file and sets it to "approved".\n',
  );
}

console.log('✓ Config is structurally valid.\n');
