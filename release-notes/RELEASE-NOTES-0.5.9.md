# Morelord Craftworks 0.5.9

## What Changed

### Improvements

- Add a collapsed-by-default Craft Plan showing combined character and party materials, set-aside stock, shortages, and estimated successful crafting time.
- Let crafters choose 1 to 999 recipe batches; include them in demand and time, and decrement the remaining queue when each batch is delivered.
- Automatically include purchasable shortages in Marketplace wishlists while preserving manual wishes.
- Prefer needed materials among eligible Gathering, Encounter Loot, and Treasure Hoard results without changing reward eligibility, quantities, or tiers.
- Hold Gathering rolls and awards until Finalize Gathering, then post one combined retry-safe result summary.
- Show batch-aware requirements in the existing Harvest highlighting.
- Use Core inventory, messaging, numeric controls, scroll behavior, and confirmations.
- Exclude raw screenshots from packages while retaining guide images, reducing the tested archive to approximately 12 MiB.

## Verification

- Verified in Dev1 on Foundry 14.371 with D&D5e 6.1.2; supported minimum and maximum bounds are preserved.
- Automated regression and shared design-system checks pass. Separate real-player multiplayer coverage remains outside this release verification.
