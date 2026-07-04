import { redirect } from "next/navigation";

export default async function MeetingCodeRedirect({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  redirect(`/meet/${code}`);
}
