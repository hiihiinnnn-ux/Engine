import { notFound } from "next/navigation";
import { sections, type Section } from "../../src/copy";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!sections.includes(section as Section)) notFound();
  return null;
}
