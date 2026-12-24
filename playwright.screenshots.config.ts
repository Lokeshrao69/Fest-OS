import base from './playwright.config';
export default { ...base, testDir: 'tests/screenshots', workers: 1, timeout: 120_000 };
