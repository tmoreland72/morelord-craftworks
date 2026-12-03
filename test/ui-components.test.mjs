import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const templates = readdirSync(new URL('templates/', root), { recursive: true }).filter(name => name.endsWith('.hbs'));

test('every Craftworks section uses the Core title/subtitle header structure', () => {
  for (const file of templates) {
    const source = readFileSync(new URL(`templates/${file.replaceAll('\\', '/')}`, root), 'utf8');
    for (const match of source.matchAll(/<([\w-]+)\b[^>]*class="[^"]*\bml-section-heading\b[^"]*"[^>]*>/g)) {
      assert.equal(match[1], 'div', `${file}: a heading class belongs on its container`);
      assert.match(source.slice(match.index + match[0].length), /^\s*<div>\s*<h2>[\s\S]*?<\/h2>\s*<p\b[^>]*>[\s\S]*?<\/p>\s*<\/div>/, `${file}: title and description must precede the divider`);
    }
    for (const match of source.matchAll(/class="([^"]*\bml-surface\b[^"]*)"([^>]*)>/g)) {
      assert.match(match[1], /\bml-stack\b/, `${file}: surfaces use Core spacing`);
      assert.match(match[2], /data-gap="3"/, `${file}: surfaces use the standard gap`);
    }
  }
});

test('every standalone Craftworks page uses the shared hero and documentation action', () => {
  for (const file of templates.filter(name => !name.includes('partials'))) {
    const source = readFileSync(new URL(`templates/${file}`, root), 'utf8');
    assert.match(source, /<header class="ml-hero">[\s\S]*?ml-hero__icon[\s\S]*?ml-hero__body[\s\S]*?<h1>/, file);
    assert.match(source, /data-action="open-(?:module-)?documentation"/, file);
    assert.doesNotMatch(source, /<h[23] class="ml-section-heading/, file);
  }
});

test('the player dashboard does not include a Player Resources section', () => {
  const source = readFileSync(new URL('templates/craftworks-dashboard.hbs', root), 'utf8');
  assert.equal(source.includes('Player Resources'), false);
  assert.equal(source.includes('Acquisition sessions are started by the GM'), false);
  assert.match(source, /<h2>Acquire<\/h2>/);
  assert.match(source, /<h2>Craft<\/h2>/);
  assert.match(source, /<h2>Tools<\/h2>/);
  assert.match(source, /data-action="materials"/);
  assert.match(source, /data-action="recipes"/);
  assert.match(source, /data-action="craft"/);
});

test('page actions use the right-justified form footer', () => {
  const css = readFileSync(new URL('styles/features/craftworks-foundation.css', root), 'utf8');
  assert.doesNotMatch(css, /\.ml-confirm-dialog[^{]*ml-form-footer/);
  for (const file of templates.filter(name => !name.includes('partials'))) {
    const source = readFileSync(new URL(`templates/${file.replaceAll('\\', '/')}`, root), 'utf8');
    for (const match of source.matchAll(/class="([^"]*\bml-page-footer\b[^"]*)"/g)) {
      assert.match(match[1], /\bml-form-footer\b/, `${file}: page actions use ml-form-footer`);
    }
  }
  const confirm = readFileSync(new URL('scripts/ui/confirm-choice.mjs', root), 'utf8');
  assert.doesNotMatch(confirm, /ml-form-footer/);
  assert.match(confirm, /ui\?\.confirm/);
});

test('Craftworks consumes Core theme and typography tokens', () => {
  for (const file of readdirSync(new URL('styles/features/', root)).filter(name => name.endsWith('.css'))) {
    const source = readFileSync(new URL(`styles/features/${file}`, root), 'utf8');
    assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b|rgba?\(\s*\d/i, `${file}: theme colors belong in Core`);
    assert.doesNotMatch(source, /font-size:\s*[\d.]+(?:px|rem|em)\b/, `${file}: use the shared type scale`);
    assert.doesNotMatch(source, /var\(--color-/, `${file}: use Core semantic tokens`);
  }
});


test('generator controls expose the markup required by Core initialization', () => {
  for (const name of ['potion-generator.hbs', 'spellbook-generator.hbs', 'spell-scroll-generator.hbs']) {
    const source = readFileSync(new URL(`templates/${name}`, root), 'utf8');
    assert.match(source, /class="ml-stepper"/);
    assert.match(source, /data-ml-number-step="-1"/);
    assert.match(source, /data-ml-number-step="1"/);
    assert.doesNotMatch(source, /ml-craftworks-generator-stepper|data-count-adjust/);
  }
});
