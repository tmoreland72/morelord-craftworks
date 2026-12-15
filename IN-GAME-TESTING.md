# In-game regression testing

## Harvest, Gather, and search management — December 14, 2026

Run `node tools/verify-acquisition-workflows.mjs` in verified Dev1 with Chuck available. The owning `acquisitionWorkflowsCheck` uses Core's runner and disposable Actors, tokens, Scene, private search messages and local session data. It covers below-DC Drakkenheim failure; DC +9 versus +10 quantities; a natural 20 without the margin; racing one-creature claims; the all-creatures override; no skipped-check bonus; Gather's extra unit; saved, mutually disabled override controls; four-character compact Gather rows; shared Craftworks/Game Master Delerium progress and authoritative cancellation. Actor/Scene/message fixtures are removed, world settings are restored, and the loaded campaign scene is not changed. Evidence: `test/in-game-reports/2026-12-14-acquisition-workflows.json` passed on Dev1 / Foundry 14.371 / dnd5e 6.1.2. Adjacent Gather/search captures cover dark/light at 800px and 460px; the normal dark and narrow light Gather views were inspected. Core's existing footer, disabled-reason, and page-layout assets are reused; the progress-row styling and cancellation watcher are now shared Core components.


## GM character recipe knowledge — December 10, 2026

In verified Dev1 as GM, import `characterKnowledgeCheck` from `scripts/testing/character-knowledge.mjs` and pass it to Core's `runInGameTests({checks:[characterKnowledgeCheck]})`. It creates an eligible owned fixture character and hidden recipe, verifies that private character research shows Known to the GM, checks Known and Unknown filters, then removes private knowledge and verifies Unknown despite GM inspection access. Global visibility and existing research records remain unchanged. The fixture Actor/recipe and temporary hidden ID are removed.

Core's `tools/verify-shopping-research.mjs` runs this together with the owning Downtime research checks. Evidence is in Core's `test/in-game-reports/2026-12-10-shopping-research.json`. The Craftworks automated suite passed 204 tests with one existing skip. The new domain-level checks cover character knowledge, Configure Sources, one award per Project, retries, repeated discoveries, disabled research, and GM authority. Shared Core actor/disabled/footer components are reused; website GM/player guides include the corrected knowledge behavior and the new integration API.
