import test from 'node:test';
import assert from 'node:assert/strict';

import { MESSAGES, detectLanguage, t } from '../firmware/src/i18n.mjs';

test('en and zh-CN translation tables have identical key coverage', () => {
  const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
  const enKeys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(enKeys, zhKeys);
  for (const key of zhKeys) {
    assert.ok(MESSAGES['zh-CN'][key].length > 0, `zh-CN missing value for ${key}`);
    assert.ok(MESSAGES.en[key].length > 0, `en missing value for ${key}`);
  }
});

test('detectLanguage honors saved choice first, then browser locale', () => {
  assert.equal(detectLanguage('en', 'zh-CN'), 'en');
  assert.equal(detectLanguage('zh-CN', 'en-US'), 'zh-CN');
  assert.equal(detectLanguage(null, 'zh-Hans-CN'), 'zh-CN');
  assert.equal(detectLanguage(null, 'en-GB'), 'en');
  assert.equal(detectLanguage(null, 'ja-JP'), 'en');
});

test('t interpolates placeholders cleanly in both languages', () => {
  assert.equal(t('elapsed_sec', { n: 12 }, 'zh-CN'), '12 秒');
  assert.equal(t('elapsed_sec', { n: 12 }, 'en'), '12s');
  assert.equal(t('status_setting_title', { label: 'Tokyo' }, 'en'), 'Setting location to Tokyo');
});
