import test from 'node:test';
import assert from 'node:assert/strict';
import {researchRequirements, researchInventory} from '../scripts/recipes/material-research-rules.mjs';
import {RecipeEvaluator} from '../scripts/recipes/recipe-evaluator.mjs';
const herb = {materialId: 'herb', name: 'Herb', purchasable: true, acquired: true};
const vial = {materialId: 'vial', name: 'Vial', purchasable: true};
const ore = {materialId: 'ore', name: 'Ore', acquired: true};
const req = (materialId, quantity = 1) => ({type: 'match', quantity, match: {materialId}});
const recipe = requirements => ({requirementGroups: [{requirements}]});
const context = {materials: [herb, vial, ore], matches: (choice, material) => choice.match.materialId === material.materialId, acquired: material => Boolean(material.acquired)};
const inventory = (...rows) => ({items: rows.map(([id, quantity]) => ({uuid: id + quantity, system: {quantity}, flags: {'morelord-craftworks': {materialId: id}}}))});
const evaluator = new RecipeEvaluator({materialRegistry: {get: id => context.materials.find(material => material.materialId === id)}});
const ready = (source, stock) => evaluator.evaluate(researchRequirements(source, context), stock).ready;

test('research requires acquired quantities, waives purchased supplies, and never spends stock', () => {
  const source = recipe([req('herb', 2), req('vial')]), stock = inventory(['herb', 1], ['herb', 1]);
  const before = structuredClone(stock);
  assert.equal(ready(source, stock), true);
  assert.equal(ready(source, inventory(['herb', 1])), false);
  assert.equal(ready(source, inventory(['vial', 99])), false);
  assert.deepEqual(stock, before);
});
test('research never unlocks empty or purchased-only recipes, including alternatives', () => {
  assert.equal(ready(recipe([]), inventory()), false);
  assert.equal(ready(recipe([req('vial')]), inventory()), false);
  assert.equal(ready(recipe([{type: 'alternatives', alternatives: [req('herb'), req('vial')]}]), inventory()), false);
});
test('research respects repeated requirements and alternative ingredient paths', () => {
  assert.equal(ready(recipe([req('herb', 2), req('herb', 2)]), inventory(['herb', 3])), false);
  const source = recipe([{type: 'alternatives', alternatives: [req('herb', 2), req('ore', 2)]}, req('vial')]);
  assert.equal(ready(source, inventory(['ore', 2])), true);
  assert.equal(ready(source, inventory(['ore', 1])), false);
});
test('unclassified ingredients remain required', () => {
  const source = recipe([req('herb'), req('unknown')]);
  assert.equal(ready(source, inventory(['herb', 1])), false);
  assert.equal(ready(source, inventory(['herb', 1], ['unknown', 1])), true);
});
test('catalog containers remain purchased supplies even when incidental loot tables include them', () => {
  const glass = {materialId: 'glass-vial', name: 'Glass Vial', purchasable: true, acquired: true};
  const source = researchRequirements(recipe([req('herb'), req('glass-vial')]), {...context, materials: [...context.materials, glass]});
  assert.equal(evaluator.evaluate(source, inventory(['herb', 1])).ready, true);
});
test('same-material requirements count identical materials split between inventory stacks', () => {
  const stock = inventory(['herb', 1], ['herb', 1]), before = structuredClone(stock);
  const source = researchRequirements(recipe([{...req('herb', 2), sameMaterial: true}]), context);
  assert.equal(evaluator.evaluate(source, {items: researchInventory(stock.items)}).ready, true);
  assert.deepEqual(stock, before);
});
