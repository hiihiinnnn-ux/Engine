import { email, password } from "../packages/contracts/src/index";
import { db, transaction } from "../packages/database/src/index";
import { passwordHash } from "../packages/security/src/index";

async function main() {
  const login = email.parse(process.env.BOOTSTRAP_ADMIN_EMAIL);
  const secret = password.parse(process.env.BOOTSTRAP_ADMIN_PASSWORD);
  const digest = await passwordHash(secret);
  await transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(653114903)`;
    if (await tx.account.count({ where: { role: "ADMIN" } }))
      throw new Error("Administrator already exists");
    await tx.account.create({
      data: {
        email: login,
        passwordHash: digest,
        role: "ADMIN",
        mustChangePassword: true,
      },
    });
  });
  console.log(
    "Initial administrator created. First login requires a password change.",
  );
}
void main()
  .catch(() => {
    console.error(
      "Administrator bootstrap failed. Check environment and existing accounts.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
