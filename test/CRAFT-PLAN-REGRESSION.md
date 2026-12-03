# Craft plan, wishlist, and Gathering regressions

Use a GM client in Dev1 with Craftworks and Marketplace enabled. Reload every GM client after updating. The tests create and remove disposable characters, Groups, a Scene, recipe entries, and Gathering summary cards; campaign inventories are not used as award recipients.

```js
if (game.world.id !== 'dev1') throw Error('Dev1 required');
const {runCraftPlanTests} = await import('/modules/morelord-craftworks/scripts/testing/craft-plan.mjs');
await runCraftPlanTests();
```

The shared Core runner verifies combined personal/party stock, exclusion of unrelated groups, competing recipe demand, successful-check time, collapsed-by-default Craft Plan, actual batch increment controls, live generated wishlist quantities, preserved manual wishes, Core-styled normal/compact layouts in both themes, and Transfer-standard Marketplace action buttons through its owning regression helper. Gathering checks native roll suppression, held awards, racing attempts, one combined result, and repeat-safe finalization. The optional `onRendered(app, label)` callback supports screenshots.

Offline tests additionally cover active reservations, OR paths, single-plan inventory allocation, batch completion counting, retries after award failure, and optional-source filtering. Run all recursive Node tests under `test` in Craftworks and Marketplace, then Core's `npm run check:design-system`.

Documentation source includes `docs/craft-plan.md` and links from the main, GM, and player guides. Public guide sections identify this as development behavior until a module release is published.

December 3, 2026: six shared-runner checks passed in Dev1 on Foundry 14.371 / D&D5e 6.1.2. Evidence: `in-game-reports/2026-12-03-craft-plan.json` and matching UI captures. Across Craftworks, Marketplace, Journeys, and the affected Downtime consumer, 585 automated tests passed and one existing Craftworks fixture test was skipped. Core design-system checks passed for seven modules. Separate real-player/multi-GM sessions were not exercised.

Harvest follow-up: `runHarvestQuantityTests()` passed five shared-runner checks in Dev1, including doubled required quantities for two queued batches and unchanged personal/party counts. Evidence: `in-game-reports/2026-12-03-harvest-batches.json`. The final Craftworks browser report also records one native Foundry notification lifecycle exception; no feature check failed.

Website deployment run 47050998370 succeeded. All seven relevant public GM/player pages returned HTTP 200 with feature text, current version metadata, and explicit unreleased-feature notices. Evidence: `in-game-reports/2026-12-03-feature-documentation.json`. No module release was published.
