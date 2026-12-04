import { notFound } from "next/navigation";
import { sectionAtPath } from "../../src/copy";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!sectionAtPath("/" + section)) notFound();
  return null;
}
