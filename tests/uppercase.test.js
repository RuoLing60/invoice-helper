import test from 'node:test';
import assert from 'node:assert/strict';
import { uppercaseCells, uppercaseText } from '../src/core/uppercase.js';

test('一萬元的大寫格子', () => {
  assert.deepEqual(uppercaseCells(10000), ['', '', '', '', '壹', '零', '零', '零', '零']);
});

test('零元全部空白', () => {
  assert.deepEqual(uppercaseCells(0), Array(9).fill(''));
});

test('九位數字', () => {
  assert.deepEqual(uppercaseCells(123456789), ['壹', '貳', '參', '肆', '伍', '陸', '柒', '捌', '玖']);
});

test('超過上限回傳 null', () => {
  assert.equal(uppercaseCells(1000000000), null);
});

test('文字版本包含單位', () => {
  assert.equal(uppercaseText(10000), '壹萬零仟零佰零拾零元');
});
