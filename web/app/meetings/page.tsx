import { redirect } from "next/navigation";

/** /meetings is a common guess — the surface lives at /meet. */
export default function MeetingsRedirect() {
  redirect("/meet");
}
