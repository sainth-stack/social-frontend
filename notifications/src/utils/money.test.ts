import assert from 'node:assert/strict';
import { categoryColor, CATEGORY_COLORS, fileSizeLabel, formatMoney, formatMoneyCompact, groupIndian, MONEY_CATEGORIES, percentChange } from './money';

assert.equal(groupIndian(0), '0');
assert.equal(groupIndian(999), '999');
assert.equal(groupIndian(1000), '1,000');
assert.equal(groupIndian(123456), '1,23,456');
assert.equal(groupIndian(12345678), '1,23,45,678');
assert.equal(groupIndian(1234567.5, 2), '12,34,567.50');

assert.equal(formatMoney(1234567), '₹12,34,567');
assert.equal(formatMoney(-2500), '−₹2,500');
assert.equal(formatMoney(2500, { signed: true }), '+₹2,500');
assert.equal(formatMoney(0, { signed: true }), '₹0');
assert.equal(formatMoney(199.5, { decimals: true }), '₹199.50');
assert.equal(formatMoney(199, { decimals: true }), '₹199');
assert.equal(formatMoney(199.5), '₹200');

assert.equal(formatMoneyCompact(950), '₹950');
assert.equal(formatMoneyCompact(12400), '₹12.4K');
assert.equal(formatMoneyCompact(12000), '₹12K');
assert.equal(formatMoneyCompact(320000), '₹3.2L');
assert.equal(formatMoneyCompact(11000000), '₹1.1Cr');
assert.equal(formatMoneyCompact(-4500), '−₹4.5K');

assert.equal(percentChange(120, 100), 20);
assert.equal(percentChange(50, 100), -50);
assert.equal(percentChange(50, 0), null);

assert.equal(fileSizeLabel(null), '');
assert.equal(fileSizeLabel(300), '1 KB');
assert.equal(fileSizeLabel(2.5 * 1024 * 1024), '2.5 MB');

for (const category of MONEY_CATEGORIES) assert.ok(CATEGORY_COLORS[category], `${category} has a color`);
assert.equal(categoryColor('Not a category'), CATEGORY_COLORS.Other);
assert.equal(categoryColor(null), CATEGORY_COLORS.Other);

console.log('money formatting tests passed');
