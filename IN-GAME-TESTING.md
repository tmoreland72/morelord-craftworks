# In-game regression testing


## GM character recipe knowledge — December 10, 2026

In verified Dev1 as GM, import `characterKnowledgeCheck` from `scripts/testing/character-knowledge.mjs` and pass it to Core's `runInGameTests({checks:[characterKnowledgeCheck]})`. It creates an eligible owned fixture character and hidden recipe, verifies that private character research shows Known to the GM, checks Known and Unknown filters, then removes private knowledge and verifies Unknown despite GM inspection access. Global visibility and existing research records remain unchanged. The fixture Actor/recipe and temporary hidden ID are removed.

Core's `tools/verify-shopping-research.mjs` runs this together with the owning Downtime research checks. Evidence is in Core's `test/in-game-reports/2026-12-10-shopping-research.json`. The Craftworks automated suite passed 204 tests with one existing skip. The new domain-level checks cover character knowledge, Configure Sources, one award per Project, retries, repeated discoveries, disabled research, and GM authority. Shared Core actor/disabled/footer components are reused; website GM/player guides include the corrected knowledge behavior and the new integration API.
