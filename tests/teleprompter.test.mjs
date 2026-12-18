import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const html = readFileSync(new URL('../apps/teleprompter/index.html', import.meta.url), 'utf8');
test('REQ-V3-487: TXT teleprompter defaults and controls', () => {
  assert.match(html, /accept="\.txt,text\/plain"/);
  assert.match(html, /id="wpm"[^>]*value="155"/);
  assert.match(html, /id="size"[^>]*value="30"/);
  assert.match(html, /#080808/);
  assert.match(html, /color:#fff/);
  assert.match(html, /selected\.text\(\)/);
  const source = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(source);
  assert.doesNotThrow(() => new Script(source));
});
