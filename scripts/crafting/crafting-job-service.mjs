import { MODULE_ID } from "../constants.mjs";
import { cappedCraftingSuccesses, craftingProgressSummary } from "./crafting-rules.mjs";
import {completedBatchFlags} from './marked-recipe-service.mjs';

const FLAG_KEY = "craftingJobs";

export class CraftingJobService {
  constructor() {
    this.cache = new Map();
  }

  #key(recipeId) {
    return String(recipeId);
  }

  #legacyKey(recipeId, inventoryActorUuid) {
    return `${String(recipeId)}::${String(inventoryActorUuid ?? "none")}`;
  }

  #cacheKey(crafterUuid, recipeId) {
    return `${String(crafterUuid)}::${this.#key(recipeId)}`;
  }

  #jobs(actor) {
    if (!actor) return {};
    return foundry.utils.deepClone(
      actor.flags?.[MODULE_ID]?.[FLAG_KEY] ?? {}
    );
  }

  #cacheJob(crafter, job) {
    if (!crafter || !job) return;
    this.cache.set(
      this.#cacheKey(crafter.uuid, job.recipeId),
      foundry.utils.deepClone(job)
    );
  }

  #uncacheJob(recipeId, crafter) {
    if (!crafter) return;
    this.cache.delete(
      this.#cacheKey(crafter.uuid, recipeId)
    );
  }

  #findPersistedJob(jobs, recipeId, inventoryActorUuid) {
    const key = this.#key(recipeId);

    if (jobs[key]) {
      return {
        key,
        job: jobs[key],
        legacy: false
      };
    }

    const preferredLegacyKey = this.#legacyKey(
      recipeId,
      inventoryActorUuid
    );

    if (jobs[preferredLegacyKey]) {
      return {
        key: preferredLegacyKey,
        job: jobs[preferredLegacyKey],
        legacy: true
      };
    }

    const prefix = `${String(recipeId)}::`;
    const legacyKey = Object.keys(jobs)
      .find(candidate => candidate.startsWith(prefix));

    if (!legacyKey) return null;

    return {
      key: legacyKey,
      job: jobs[legacyKey],
      legacy: true
    };
  }

  get(recipeId, crafter, inventoryActorUuid = null) {
    if (!recipeId || !crafter) return null;

    const cacheKey = this.#cacheKey(
      crafter.uuid,
      recipeId
    );

    const cached = this.cache.get(cacheKey);
    if (cached) return foundry.utils.deepClone(cached);

    const jobs = crafter.flags?.[MODULE_ID]?.[FLAG_KEY] ?? {};
    const found = this.#findPersistedJob(
      jobs,
      recipeId,
      inventoryActorUuid
    );

    if (!found?.job) return null;

    const normalized = {
      recipeId: String(recipeId),
      inventoryActorUuid: found.job.inventoryActorUuid ?? inventoryActorUuid ?? null,
      hoursRequired: found.job.hoursRequired ?? null,
      successes: Math.max(0, Number(found.job.successes ?? 0)),
      attempts: Math.max(0, Number(found.job.attempts ?? 0)),
      ledgerTimeSpentHours: Math.max(0, Number(found.job.ledgerTimeSpentHours ?? 0)),
      history: Array.isArray(found.job.history) ? foundry.utils.deepClone(found.job.history) : [],
      materialsConsumed: found.job.materialsConsumed === true,
      consumedMaterials: Array.isArray(found.job.consumedMaterials)
        ? foundry.utils.deepClone(found.job.consumedMaterials)
        : [],
      materialPlanSummary: found.job.materialPlanSummary ?? null,
      outputAwarded: found.job.outputAwarded === true,
      completedAt: found.job.completedAt ?? null,
      completedWithoutCheck: found.job.completedWithoutCheck === true,
      startedAt: found.job.startedAt ?? null,
      updatedAt: found.job.updatedAt ?? null
    };

    this.#cacheJob(crafter, normalized);
    return foundry.utils.deepClone(normalized);
  }

  getProgress(recipeId, crafter, inventoryActorUuid = null) {
    const job = this.get(
      recipeId,
      crafter,
      inventoryActorUuid
    );

    if (!job) return null;

    const summary = craftingProgressSummary({
      hoursRequired: job.hoursRequired,
      successes: job.successes,
      attempts: job.attempts
    });
    const currentTimeSpentHours = job.completedWithoutCheck
      ? Math.max(0, Number(job.hoursRequired ?? 0))
      : summary.timeSpentHours;
    const ledgerTimeSpentHours = Math.max(0, Number(job.ledgerTimeSpentHours ?? 0));

    return {
      ...summary,
      ...(job.completedWithoutCheck ? { complete: true, requiredSuccesses: 0, progressHours: Number(job.hoursRequired ?? 0) } : {}),
      currentTimeSpentHours,
      ledgerTimeSpentHours,
      timeSpentHours: job.outputAwarded ? ledgerTimeSpentHours : ledgerTimeSpentHours + currentTimeSpentHours,
      recipeId: job.recipeId,
      crafterUuid: crafter.uuid,
      inventoryActorUuid: job.inventoryActorUuid ?? null,
      materialsConsumed: job.materialsConsumed,
      consumedMaterials: foundry.utils.deepClone(job.consumedMaterials ?? []),
      materialPlanSummary: job.materialPlanSummary ?? null,
      outputAwarded: job.outputAwarded,
      history: foundry.utils.deepClone(job.history ?? []),
      completedAt: job.completedAt,
      startedAt: job.startedAt,
      updatedAt: job.updatedAt
    };
  }

  list(crafter, { activeOnly = false } = {}) {
    if (!crafter) return [];

    const persisted = crafter.flags?.[MODULE_ID]?.[FLAG_KEY] ?? {};
    const recipeIds = new Set();

    for (const [key, value] of Object.entries(persisted)) {
      const recipeId = value?.recipeId
        ?? String(key).split("::")[0];

      if (recipeId) recipeIds.add(String(recipeId));
    }

    return Array.from(recipeIds)
      .map(recipeId => this.get(recipeId, crafter))
      .filter(Boolean)
      .filter(job =>
        !activeOnly
        || (
          job.materialsConsumed
          && !job.outputAwarded
        )
      )
      .sort((a, b) =>
        Number(a.startedAt ?? 0) - Number(b.startedAt ?? 0)
      );
  }

  async start({
    recipeId,
    crafter,
    inventoryActorUuid,
    hoursRequired,
    consumedMaterials,
    materialPlanSummary
  }) {
    if (!recipeId) throw new Error("Crafting job requires a recipe id.");
    if (!crafter) throw new Error("Crafting job requires a crafter Actor.");

    const jobs = this.#jobs(crafter);
    const key = this.#key(recipeId);
    const now = Date.now();
    const previous = jobs[key];

    const job = {
      recipeId: String(recipeId),
      inventoryActorUuid: String(inventoryActorUuid ?? ""),
      hoursRequired: Number(hoursRequired),
      successes: 0,
      attempts: 0,
      ledgerTimeSpentHours: Math.max(0, Number(previous?.ledgerTimeSpentHours ?? 0)),
      history: Array.isArray(previous?.history) ? foundry.utils.deepClone(previous.history) : [],
      materialsConsumed: true,
      consumedMaterials: foundry.utils.deepClone(consumedMaterials ?? []),
      materialPlanSummary: materialPlanSummary ?? null,
      outputAwarded: false,
      completedAt: null,
      startedAt: now,
      updatedAt: now
    };

    jobs[key] = job;
    this.#removeLegacyKeys(jobs, recipeId);
    this.#cacheJob(crafter, job);

    await crafter.setFlag(
      MODULE_ID,
      FLAG_KEY,
      jobs
    );

    return foundry.utils.deepClone(job);
  }

  async recordAttempt(
    recipeId,
    crafter,
    inventoryActorUuid,
    { success, progressDelta = null }
  ) {
    const jobs = this.#jobs(crafter);
    const key = this.#key(recipeId);
    const existing = this.get(
      recipeId,
      crafter,
      inventoryActorUuid
    );

    if (!existing) {
      throw new Error("Crafting job not found.");
    }

    if (existing.outputAwarded) {
      throw new Error("This crafting job is already complete.");
    }

    const added = existing.successes + (progressDelta ?? (success ? 1 : 0));
    const job = {
      ...existing,
      attempts: existing.attempts + 1,
      successes: cappedCraftingSuccesses(added, existing.hoursRequired),
      updatedAt: Date.now()
    };

    jobs[key] = job;
    this.#removeLegacyKeys(jobs, recipeId);
    this.#cacheJob(crafter, job);

    await crafter.setFlag(
      MODULE_ID,
      FLAG_KEY,
      jobs
    );

    return this.getProgress(
      recipeId,
      crafter,
      inventoryActorUuid
    );
  }

  async completeWithoutCheck(
    recipeId,
    crafter,
    inventoryActorUuid = null,
    hoursRequired = null
  ) {
    const jobs = this.#jobs(crafter);
    const key = this.#key(recipeId);
    const existing = this.get(
      recipeId,
      crafter,
      inventoryActorUuid
    );

    if (!existing) {
      throw new Error("Crafting job not found.");
    }

    if (existing.outputAwarded) {
      throw new Error("This crafting job is already complete.");
    }

    const job = {
      ...existing,
      successes: 1,
      attempts: 0,
      completedWithoutCheck: true,
      hoursRequired: hoursRequired ?? existing.hoursRequired,
      updatedAt: Date.now()
    };

    jobs[key] = job;
    this.#removeLegacyKeys(jobs, recipeId);
    this.#cacheJob(crafter, job);

    await crafter.setFlag(
      MODULE_ID,
      FLAG_KEY,
      jobs
    );

    const progress = this.getProgress(
      recipeId,
      crafter,
      inventoryActorUuid
    );

    return {
      ...progress,
      requiredSuccesses: 1,
      successes: 1,
      progressHours: Math.max(0, Number(job.hoursRequired ?? 0)),
      timeSpentHours: Math.max(0, Number(job.hoursRequired ?? 0)),
      complete: true
    };
  }

  async markOutputAwarded(
    recipeId,
    crafter,
    inventoryActorUuid = null
  ) {
    const jobs = this.#jobs(crafter);
    const key = this.#key(recipeId);
    const existing = this.get(
      recipeId,
      crafter,
      inventoryActorUuid
    );

    if (!existing) {
      throw new Error("Crafting job not found.");
    }

    if (existing.outputAwarded) return this.getProgress(recipeId, crafter, inventoryActorUuid);

    const now = Date.now();
    const summary = craftingProgressSummary({
      hoursRequired: existing.hoursRequired,
      successes: existing.successes,
      attempts: existing.attempts
    });
    const spent = existing.completedWithoutCheck
      ? Math.max(0, Number(existing.hoursRequired ?? 0))
      : summary.timeSpentHours;
    const history = [
      ...(existing.history ?? []),
      {
        successes: summary.successes,
        requiredSuccesses: summary.requiredSuccesses,
        progressHours: existing.completedWithoutCheck
          ? Math.max(0, Number(existing.hoursRequired ?? 0))
          : summary.progressHours,
        timeSpentHours: spent,
        attempts: existing.attempts,
        completedAt: now
      }
    ];
    const job = {
      ...existing,
      successes: 0,
      attempts: 0,
      ledgerTimeSpentHours: Math.max(0, Number(existing.ledgerTimeSpentHours ?? 0)) + spent,
      history,
      outputAwarded: true,
      completedAt: now,
      updatedAt: now
    };

    jobs[key] = job;
    this.#removeLegacyKeys(jobs, recipeId);

    await crafter.update({[`flags.${MODULE_ID}.${FLAG_KEY}`]: jobs, ...completedBatchFlags(crafter, String(recipeId))});
    this.#cacheJob(crafter, job);

    return this.getProgress(
      recipeId,
      crafter,
      inventoryActorUuid
    );
  }

  async clear(recipeId, crafter) {
    if (!crafter) return false;

    const jobs = this.#jobs(crafter);
    const key = this.#key(recipeId);
    const legacyPrefix = `${String(recipeId)}::`;
    let changed = false;

    if (key in jobs) {
      delete jobs[key];
      changed = true;
    }

    for (const candidate of Object.keys(jobs)) {
      if (candidate.startsWith(legacyPrefix)) {
        delete jobs[candidate];
        changed = true;
      }
    }

    if (!changed) return false;

    this.#uncacheJob(
      recipeId,
      crafter
    );

    await crafter.setFlag(
      MODULE_ID,
      FLAG_KEY,
      jobs
    );

    return true;
  }

  #removeLegacyKeys(jobs, recipeId) {
    const prefix = `${String(recipeId)}::`;

    for (const candidate of Object.keys(jobs)) {
      if (candidate.startsWith(prefix)) {
        delete jobs[candidate];
      }
    }
  }
}
