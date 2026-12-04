import { db, transaction } from "../../../packages/database/src/index";
import type { Provider } from "../../../packages/ai-provider/src/index";

export async function materialize(id: string, now = new Date()) {
  return transaction(async (tx) => {
    const candidate = await tx.usageJob.findUniqueOrThrow({ where: { id } });
    // Same lock ordering as admission, so the budget and usage stay consistent.
    await tx.$queryRaw`SELECT "start" FROM "BudgetPeriod" WHERE "start" = ${candidate.periodStart.toISOString().slice(0, 10)}::date FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "UsageJob" WHERE id = ${id}::uuid FOR UPDATE`;
    const job = await tx.usageJob.findUniqueOrThrow({ where: { id } });
    if (job.state === "SETTLED" || job.nextAttempt > now) return;
    const cost = job.state === "RESERVED" ? 0n : job.cost;
    const outcome = job.outcome ?? "ENGINE_INTERRUPTED";
    const record = {
      cost,
      outcome,
      firstTokenMs: job.firstTokenMs,
      gatewayMs: job.gatewayMs,
      latencyMs: job.latencyMs,
      inputTokens: job.inputTokens,
      outputTokens: job.outputTokens,
    };
    await tx.usageRecord.upsert({
      where: { requestId: id },
      create: {
        requestId: id,
        appId: job.appId,
        userId: job.userId,
        createdAt: job.createdAt,
        ...record,
      },
      update: record,
    });
    const delay = Math.min(3_600_000, 5_000 * 2 ** Math.min(job.attempts, 10));
    await tx.usageJob.update({
      where: { id },
      data: {
        state: cost === null ? "PENDING" : "SETTLED",
        nextAttempt: new Date(+now + delay),
        attempts: { increment: 1 },
      },
    });
    if (cost !== null) {
      await tx.budgetPeriod.update({
        where: { start: job.periodStart },
        data: {
          spent: { increment: cost },
          reserved: { decrement: job.estimate },
        },
      });
    }
  });
}

export async function settleBatch(provider: Provider, now = new Date()) {
  const jobs = await db.usageJob.findMany({
    where: { state: { not: "SETTLED" }, nextAttempt: { lte: now } },
    orderBy: [{ nextAttempt: "asc" }, { id: "asc" }],
    take: 20,
    select: {
      id: true,
      state: true,
      generation: true,
      cost: true,
      nextAttempt: true,
    },
  });
  await Promise.all(
    jobs.map(async (job) => {
      if (job.state === "PENDING" && job.cost === null && job.generation) {
        const recovered = await provider
          .reconcile(job.generation, AbortSignal.timeout(4_000))
          .catch(() => null);
        if (recovered)
          await db.usageJob.updateMany({
            where: { id: job.id, state: "PENDING", cost: null },
            data: recovered,
          });
      }
      await materialize(job.id, now);
    }),
  );
  return jobs.length;
}
