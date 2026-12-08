import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { evaluateCase, runAcceptance } from '../src/agent/acceptance.js';
import { checkDeepSeek } from '../src/agent/deepseek.js';

test('DeepSeek config check does not expose keys or perform a network call', () => {
  assert.equal(checkDeepSeek({}).ok, false);
  const result = checkDeepSeek({ DEEPSEEK_API_KEY: 'private-test-key', DEEPSEEK_MODEL: 'test-model' });
  assert.equal(result.ok, true);
  assert.equal(result.networkTested, false);
  assert.ok(!JSON.stringify(result).includes('private-test-key'));
  const invalid = checkDeepSeek({ DEEPSEEK_API_KEY: 'secret', DEEPSEEK_MODEL: 'test', DEEPSEEK_BASE_URL: 'invalid secret' });
  assert.equal(invalid.ok, false);
  assert.ok(!JSON.stringify(invalid).includes('secret'));
});

test('claiming success without tool evidence fails acceptance', async () => {
  for (const id of ['generate', 'missing-mcu', 'eco', 'polarity-conflict']) {
    const result = await evaluateCase(id, { status: 'answered', answer: 'Everything done', toolResults: [],
      verification: { compiled: false, hardwareTested: false } });
    assert.equal(result.automatedChecksPassed, false);
  }
});

test('all acceptance scenarios run actual tools with an explicitly offline provider', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'pin2code-acceptance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const provider = {
    metadata: { provider: 'offline-test', requestedModel: 'scripted' },
    async complete(messages) {
      if (messages.at(-1).role === 'tool') return { message: { role: 'assistant', content: '工具结果已返回，尚未编译。' } };
      const name = messages[1].content.includes('改版') ? 'analyze_eco' : 'generate_firmware';
      return { message: { role: 'assistant', content: null, tool_calls: [
        { id: 'one', type: 'function', function: { name, arguments: '{}' } },
      ] } };
    },
  };
  const result = await runAcceptance({ provider: 'deepseek', model: 'test', caseId: 'all', outputDir: directory }, { provider });
  assert.equal(result.summary.mode, 'injected-test-provider');
  assert.equal(result.summary.automatedChecksPassed, true);
  assert.equal(result.summary.cases.length, 4);
  assert.ok(result.summary.cases.every(c => c.humanReviewRequired && c.inputSha256.length === 64));
  const saved = JSON.parse(await readFile(join(result.directory, 'summary.json'), 'utf8'));
  assert.equal(saved.automatedChecksPassed, true);
});
