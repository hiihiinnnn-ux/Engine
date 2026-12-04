import { PrismaClient, type Prisma } from "@prisma/client";

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export const transaction = <T>(fn: (tx: Tx) => Promise<T>) =>
  db.$transaction(fn, { maxWait: 8_000, timeout: 20_000 });
