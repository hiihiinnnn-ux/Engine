import { notFound } from "next/navigation";
import { Console } from "../../src/console";
import { sections, type Section } from "../../src/copy";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!sections.includes(section as Section)) notFound();
  return <Console section={section as Section} />;
}
