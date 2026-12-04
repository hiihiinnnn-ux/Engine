import { db, type Tx } from "../../../packages/database/src/index";
export async function audit(
  client: Tx | typeof db,
  requestId: string,
  actorId: string | null,
  action: string,
  target: string | null = null,
  result = "SUCCESS",
) {
  await client.auditLog.create({
    data: { requestId, actorId, action, target, result },
  });
}
